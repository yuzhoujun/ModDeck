import { useMemo, useState } from 'react'
import type {
  CharacterConflictSummary,
  CharacterInfo,
  GameDef,
  GameSnapshot,
  UiSettings
} from '../../../shared/types'
import { getEffectiveGameEngine, getEffectiveLoaderLabel, isUtilityCategory } from '../../../shared/types'
import { CharacterCard } from '../components/CharacterCard'
import { Icon } from '../components/Icon'
import { ImportDropdown } from '../components/ImportDropdown'
import { LaunchDropdown } from '../components/LaunchDropdown'
import { Modal } from '../components/Modal'
import { useI18n, getLocaleCharacterName, getLocaleGameName, getLocaleGameShortName } from '../i18n'

function shortPath(value: string): string {
  const parts = value.split(/[\\/]/).filter(Boolean)
  return parts.length <= 2 ? value : `.../${parts.slice(-2).join('/')}`
}

export function LibraryView({
  game,
  snapshot,
  query,
  onQuery,
  sort,
  onSort,
  filter,
  onFilter,
  onOpenCharacter,
  onImport,
  onImportFolder,
  onRefresh,
  onOpenSettings,
  onLaunchGame,
  onLaunchLoader,
  onReorderCharacters,
  onAdd,
  onOpenRosterPresets,
  onOpenConflictAudit,
  conflictByCharacter,
  globalConflictSeverity,
  activeConflictCount = 0,
  isConfiguredFilterActive,
  auroraRoot,
  onDisableConfiguredFilter,
  onNormalizeFolders
}: {
  auroraRoot?: string
  game: GameDef
  snapshot: GameSnapshot
  query: string
  onQuery: (value: string) => void
  sort: UiSettings['sortCharacters']
  onSort: (value: UiSettings['sortCharacters']) => void
  filter: UiSettings['characterFilter']
  onFilter: (value: UiSettings['characterFilter']) => void
  onOpenCharacter: (character: CharacterInfo) => void
  onImport: () => void
  onImportFolder: () => void
  onRefresh: () => void
  onOpenSettings: (tab?: 'general' | 'games' | 'engines' | 'import' | 'storage' | 'about') => void
  onLaunchGame: () => void
  onLaunchLoader: (mode?: 'quick' | 'gui') => void
  onReorderCharacters: (folders: string[]) => void
  onAdd: () => void
  onOpenRosterPresets?: () => void
  onOpenConflictAudit?: (
    characterFolder?: string,
    category?: 'all' | 'render' | 'registers' | 'hotkeys'
  ) => void
  conflictByCharacter?: Record<string, CharacterConflictSummary>
  globalConflictSeverity?: 'high' | 'warning' | null
  activeConflictCount?: number
  isConfiguredFilterActive?: boolean
  onDisableConfiguredFilter?: () => void
  onNormalizeFolders?: (targetLocale: string) => Promise<void>
}) {
  const { t, effectiveLocale } = useI18n()
  const [dragFolder, setDragFolder] = useState<string | null>(null)
  const [showNormalizeModal, setShowNormalizeModal] = useState(false)
  const [normalizing, setNormalizing] = useState(false)

  const engine = getEffectiveGameEngine(game, snapshot.settings)
  const isAuroraGame = engine === 'ue-pak' && Boolean(game.auroraGameKey)
  const canLaunchGame = Boolean(snapshot.settings.gamePath)
  const canLaunchLoader =
    Boolean(snapshot.settings.loaderPath) ||
    (isAuroraGame && Boolean(auroraRoot?.trim()))
  const loaderLabel = getEffectiveLoaderLabel(game, engine)

  const folderNormPlan = useMemo(() => {
    const isZh = effectiveLocale === 'zh-CN'
    const allFolders = snapshot.characters
      .filter((c) => !c.isVirtual && c.folder !== '_uncategorized')
      .map((c) => c.folder)
    const items: Array<{ from: string; to: string; willMerge: boolean }> = []
    for (const c of snapshot.characters) {
      if (c.isVirtual || c.folder === '_uncategorized') continue
      const baseTarget = (isZh ? c.canonicalZhName : c.canonicalEnName)?.trim()
      let target = baseTarget
      if (isAuroraGame) {
        if (baseTarget) {
          target = `AU GRP - ${baseTarget.replace(/^AU GRP - /i, '').trim()}`
        } else if (!c.folder.startsWith('AU GRP - ')) {
          target = `AU GRP - ${c.folder}`
        } else {
          target = ''
        }
      }
      if (!target || target === c.folder) continue
      const willMerge =
        c.folder.toLowerCase() !== target.toLowerCase() &&
        allFolders.some(
          (f) => f !== c.folder && f.toLowerCase() === target.toLowerCase()
        )
      items.push({ from: c.folder, to: target, willMerge })
    }
    return items
  }, [effectiveLocale, isAuroraGame, snapshot.characters])

  const { charCount, utilCount } = useMemo(() => {
    let chars = 0
    let utils = 0
    for (const c of snapshot.characters) {
      if (isUtilityCategory(c)) utils++
      else chars++
    }
    return { charCount: chars, utilCount: utils }
  }, [snapshot.characters])

  const conflictCategoryCount = useMemo(() => {
    if (!conflictByCharacter) return 0
    return snapshot.characters.filter((c) => conflictByCharacter[c.folder]?.hasAny).length
  }, [snapshot.characters, conflictByCharacter])

  const characters = useMemo(() => {
    const value = query.trim().toLowerCase()
    return snapshot.characters.filter((character) => {
      if (filter === 'withMods' && character.modCount === 0) return false
      if (filter === 'empty' && character.modCount > 0) return false
      if (filter === 'characters' && isUtilityCategory(character)) return false
      if (filter === 'utility' && !isUtilityCategory(character)) return false
      if (filter === 'conflicts' && !conflictByCharacter?.[character.folder]?.hasAny) return false
      if (!value) return true
      const localizedName = getLocaleCharacterName(character, effectiveLocale)
      const haystack = [
        localizedName,
        character.displayName,
        character.folder,
        character.canonicalEnName || '',
        ...character.aliases
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(value)
    })
  }, [filter, query, snapshot.characters, effectiveLocale, conflictByCharacter])

  const visibleFolderSet = useMemo(
    () => new Set(characters.map((c) => c.folder)),
    [characters]
  )
  const hiddenConflictCount = useMemo(() => {
    if (!conflictByCharacter) return 0
    return Object.entries(conflictByCharacter).filter(
      ([folder, summary]) => summary.hasAny && !visibleFolderSet.has(folder)
    ).length
  }, [conflictByCharacter, visibleFolderSet])

  function handleDrop(targetFolder: string) {
    if (!dragFolder || dragFolder === targetFolder) return
    const folders = snapshot.characters.map((character) => character.folder)
    const from = folders.indexOf(dragFolder)
    const to = folders.indexOf(targetFolder)
    if (from < 0 || to < 0) return
    const [moved] = folders.splice(from, 1)
    folders.splice(to, 0, moved)
    onReorderCharacters(folders)
    setDragFolder(null)
  }

  return (
    <div className="view">
      <header className="view-head">
        <div>
          <div className="eyebrow" style={{ color: game.accent }}>
            {getLocaleGameShortName(game, effectiveLocale)} · {loaderLabel}
          </div>
          <h1>{t('library.title')}</h1>
          <p className="muted">
            {t('library.stats', {
              categories: snapshot.characters.length,
              chars: charCount,
              utils: utilCount,
              total: snapshot.totalMods,
              enabled: snapshot.enabledMods
            })}
          </p>
        </div>
        <div className="actions">
          <button
            className="btn ghost"
            onClick={onLaunchGame}
            disabled={!canLaunchGame}
            title={canLaunchGame ? t('library.launchGame') : t('library.launchGameHint')}
          >
            <Icon name="external" size={16} />
            {t('library.launchGame')}
          </button>
          <LaunchDropdown
            loaderLabel={loaderLabel}
            disabled={!canLaunchLoader}
            isAurora={isAuroraGame}
            onLaunch={(mode) => onLaunchLoader(mode)}
          />
          <button className="btn ghost" onClick={onRefresh} title={t('library.refreshTooltip')}>
            <Icon name="refresh" size={16} />
            {t('common.refresh')}
          </button>
          <button
            className={`btn ghost${globalConflictSeverity ? ` has-conflict-${globalConflictSeverity}` : ''}`}
            onClick={() => onOpenConflictAudit?.()}
            disabled={!snapshot.modsPathExists}
            title={t('audit.toolbarTooltip')}
          >
            {globalConflictSeverity ? (
              <span className={`conflict-dot inline sev-${globalConflictSeverity}`} />
            ) : (
              <Icon name="info" size={16} />
            )}
            {t('audit.toolbarBtn')}
            {activeConflictCount > 0 ? (
              <span className={`conflict-count-pill sev-${globalConflictSeverity || 'warning'}`}>
                {activeConflictCount}
              </span>
            ) : null}
          </button>
          <button className="btn ghost" onClick={onOpenRosterPresets} title={t('library.rosterPresetsTooltip')}>
            <Icon name="box" size={16} />
            {t('library.rosterPresets')}
          </button>
          <button className="btn ghost" onClick={onAdd} title={t('library.newFolderTooltip')}>
            <Icon name="userPlus" size={16} />
            {t('library.newFolder')}
          </button>
          <ImportDropdown onImport={onImport} onImportFolder={onImportFolder} />
        </div>
      </header>

      {!snapshot.modsPathExists ? (
        <div className="empty-panel">
          <div className="empty-icon">
            <Icon name="box" size={30} />
          </div>
          <h2>{snapshot.settings.modsPath ? t('library.modsDirNotExist') : t('library.modsDirNotConfigured')}</h2>
          <p className="muted">
            {snapshot.settings.modsPath
              ? shortPath(snapshot.settings.modsPath)
              : t('library.modsDirDesc', { game: getLocaleGameName(game, effectiveLocale) })}
          </p>
          <div className="actions center" style={{ gap: '10px' }}>
            <button className="btn primary" onClick={() => onOpenSettings('games')}>
              <Icon name="folder" size={16} />
              {t('sidebar.settings')}
            </button>
            {isConfiguredFilterActive && onDisableConfiguredFilter ? (
              <button
                className="btn ghost"
                onClick={onDisableConfiguredFilter}
                title={t('sidebar.showAllGames')}
              >
                <Icon name="filter" size={15} />
                {t('sidebar.showAllGames')}
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="search">
              <Icon name="search" size={16} />
              <input
                className="input"
                placeholder={t('library.searchPlaceholder')}
                value={query}
                onChange={(event) => onQuery(event.target.value)}
              />
            </div>
            <select
              className="select"
              value={filter}
              onChange={(event) => onFilter(event.target.value as UiSettings['characterFilter'])}
            >
              <option value="all">{t('library.filterAll', { count: snapshot.characters.length })}</option>
              <option value="characters">{t('library.filterCharacters', { count: charCount })}</option>
              <option value="utility">{t('library.filterUtility', { count: utilCount })}</option>
              <option value="withMods">{t('library.filterWithMods')}</option>
              <option value="empty">{t('library.filterEmpty')}</option>
              <option value="conflicts">{t('library.filterConflicts', { count: conflictCategoryCount })}</option>
            </select>
            <select
              className="select"
              value={sort}
              onChange={(event) => onSort(event.target.value as UiSettings['sortCharacters'])}
            >
              <option value="custom">{t('library.sortByCustom')}</option>
              <option value="name">{t('library.sortByName')}</option>
              <option value="count">{t('library.sortByCount')}</option>
            </select>
            {sort === 'custom' ? <span className="hint">{t('library.dragFolderHint')}</span> : null}
            {hiddenConflictCount > 0 ? (
              <button
                type="button"
                className="conflict-filter-hint-chip"
                onClick={() => onOpenConflictAudit?.()}
              >
                <span className={`conflict-dot inline sev-${globalConflictSeverity || 'warning'}`} />
                {t('audit.hiddenCategoryConflicts', { count: hiddenConflictCount })}
              </button>
            ) : null}
            {folderNormPlan.length > 0 && onNormalizeFolders ? (
              <button
                type="button"
                className="folder-norm-hint-chip"
                onClick={() => setShowNormalizeModal(true)}
                title={t('library.normalizeFoldersTooltip', {
                  preview: folderNormPlan
                    .slice(0, 5)
                    .map((item) => `${item.from} → ${item.to}`)
                    .join(', ')
                })}
              >
                <Icon name="refresh" size={13} />
                {t('library.normalizeFoldersBtn', {
                  lang:
                    effectiveLocale === 'zh-CN'
                      ? t('library.langZhShort')
                      : t('library.langEnShort'),
                  count: folderNormPlan.length
                })}
              </button>
            ) : null}
            <button
              className="path-chip"
              title={snapshot.settings.modsPath}
              onClick={() => onOpenSettings('games')}
            >
              <Icon name="folder" size={14} />
              {shortPath(snapshot.settings.modsPath)}
            </button>
          </div>

          {characters.length === 0 ? (
            <div className="empty-panel">
              <h2>
                {query
                  ? t('library.emptySearchTitle')
                  : filter === 'characters'
                    ? t('library.emptyCharactersTitle')
                    : filter === 'utility'
                      ? t('library.emptyUtilityTitle')
                      : filter === 'withMods'
                        ? t('library.emptyWithModsTitle')
                        : filter === 'empty'
                          ? t('library.emptyNoModsTitle')
                          : filter === 'conflicts'
                            ? t('library.emptyConflictsTitle')
                            : t('library.emptyFolderTitle')}
              </h2>
              <p className="muted">
                {query ? t('library.emptySearchDesc') : t('library.emptyFilterDesc')}
              </p>
            </div>
          ) : (
            <div className="char-grid">
              {characters.map((character) => (
                <CharacterCard
                  key={character.folder}
                  character={character}
                  accent={game.accent || '#10b981'}
                  conflict={conflictByCharacter?.[character.folder]}
                  onOpen={() => onOpenCharacter(character)}
                  onOpenConflictAudit={(folder, category) =>
                    onOpenConflictAudit?.(folder, category)
                  }
                  draggable={sort === 'custom'}
                  dragging={dragFolder === character.folder}
                  onDragStart={(event) => {
                    setDragFolder(character.folder)
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', character.folder)
                  }}
                  onDragOver={(event) => {
                    if (!dragFolder) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                  }}
                  onDrop={(event) => {
                    if (!dragFolder) return
                    event.preventDefault()
                    handleDrop(character.folder)
                  }}
                  onDragEnd={() => setDragFolder(null)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {showNormalizeModal && onNormalizeFolders ? (
        <Modal
          title={t('library.normalizeModalTitle', {
            lang:
              effectiveLocale === 'zh-CN'
                ? t('library.langZhShort')
                : t('library.langEnShort')
          })}
          onClose={() => {
            if (!normalizing) setShowNormalizeModal(false)
          }}
          width={520}
          footer={
            <>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setShowNormalizeModal(false)}
                disabled={normalizing}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={normalizing}
                onClick={async () => {
                  setNormalizing(true)
                  try {
                    await onNormalizeFolders(effectiveLocale)
                    setShowNormalizeModal(false)
                  } finally {
                    setNormalizing(false)
                  }
                }}
              >
                <Icon name="check" size={15} />
                {normalizing
                  ? t('library.normalizeRunning')
                  : t('library.normalizeConfirmBtn', { count: folderNormPlan.length })}
              </button>
            </>
          }
        >
          <p className="muted small" style={{ marginTop: 0 }}>
            {isAuroraGame
              ? t('library.normalizeModalDescAurora')
              : t('library.normalizeModalDesc')}
          </p>
          <div className="norm-folder-list">
            {folderNormPlan.map((item) => (
              <div key={item.from} className="norm-folder-item">
                <code>{item.from}</code>
                <span className="muted">→</span>
                <code className="norm-target">{item.to}</code>
                {item.willMerge ? (
                  <span className="tag warn">{t('library.normalizeMergeBadge')}</span>
                ) : null}
              </div>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
