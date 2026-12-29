import { useMemo, useState } from 'react'
import type {
  CoverPackCommitItem,
  CoverPackPreviewItem,
  CoverPackPreviewResult,
  CoverPackTier,
  GameDef
} from '../../../shared/types'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { formatBytes } from '../utils'
import { useI18n, getLocaleGameShortName } from '../i18n'

const TIER_ORDER: CoverPackTier[] = ['original', 'hd', 'smooth']

function resolveTierVariant(item: CoverPackPreviewItem, preferred: CoverPackTier) {
  const fallbackOrder: CoverPackTier[] =
    preferred === 'original'
      ? ['original', 'hd', 'smooth']
      : preferred === 'smooth'
        ? ['smooth', 'hd', 'original']
        : ['hd', 'smooth', 'original']
  for (const tier of fallbackOrder) {
    const match = item.availableTiers.find((v) => v.tier === tier)
    if (match) return match
  }
  return item.availableTiers[0] ?? null
}

export function CoverPackImportModal({
  preview,
  games,
  busy,
  initialSelectedIds,
  initialTier,
  confirmLabel,
  onClose,
  onConfirm
}: {
  preview: CoverPackPreviewResult
  games: GameDef[]
  busy: boolean
  initialSelectedIds?: string[]
  initialTier?: CoverPackTier
  confirmLabel?: string
  onClose: () => void
  onConfirm: (
    selections: CoverPackCommitItem[],
    meta: { selectedIds: string[]; tier: CoverPackTier }
  ) => Promise<void>
}) {
  const { t, effectiveLocale } = useI18n()

  const availableTiers = useMemo<CoverPackTier[]>(() => {
    const set = new Set(preview.availableTiers)
    const list = TIER_ORDER.filter((tier) => set.has(tier))
    return list.length > 0 ? list : ['hd']
  }, [preview.availableTiers])

  const [selectedTier, setSelectedTier] = useState<CoverPackTier>(() => {
    if (initialTier && availableTiers.includes(initialTier)) return initialTier
    if (availableTiers.includes('hd')) return 'hd'
    return availableTiers[0] ?? 'hd'
  })

  // Default: missing-cover items checked, existing-cover items unchecked
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => {
    if (initialSelectedIds) {
      const valid = new Set(preview.items.map((i) => i.id))
      return new Set(initialSelectedIds.filter((id) => valid.has(id)))
    }
    const init = new Set<string>()
    for (const item of preview.items) {
      if (!item.hasExistingCover) init.add(item.id)
    }
    return init
  })

  const [collapsedGames, setCollapsedGames] = useState<Set<string>>(() => new Set())

  function toggleGameCollapsed(gid: string) {
    setCollapsedGames((prev) => {
      const next = new Set(prev)
      if (next.has(gid)) next.delete(gid)
      else next.add(gid)
      return next
    })
  }

  function setGroupChecked(items: CoverPackPreviewItem[], checked: boolean) {
    if (items.length === 0) return
    setCheckedIds((prev) => {
      const next = new Set(prev)
      for (const i of items) {
        if (checked) next.add(i.id)
        else next.delete(i.id)
      }
      return next
    })
  }

  const groupedGames = useMemo(() => {
    const map = new Map<string, CoverPackPreviewItem[]>()
    for (const item of preview.items) {
      const list = map.get(item.gameId)
      if (list) list.push(item)
      else map.set(item.gameId, [item])
    }
    return Array.from(map.entries())
  }, [preview.items])

  const missingItems = useMemo(
    () => preview.items.filter((i) => !i.hasExistingCover),
    [preview.items]
  )
  const existingItems = useMemo(
    () => preview.items.filter((i) => i.hasExistingCover),
    [preview.items]
  )

  const selectedCount = checkedIds.size
  const estimatedBytes = useMemo(() => {
    let total = 0
    for (const item of preview.items) {
      if (!checkedIds.has(item.id)) continue
      const variant = resolveTierVariant(item, selectedTier)
      if (variant) total += variant.fileSize
    }
    return total
  }, [preview.items, checkedIds, selectedTier])

  const skippedGamesLabel = useMemo(() => {
    const list = preview.skippedUnconfiguredGames ?? []
    if (list.length === 0) return ''
    return list
      .map((gid) => {
        const g = games.find((item) => item.id === gid)
        return g ? getLocaleGameShortName(g, effectiveLocale) : gid
      })
      .join(effectiveLocale === 'zh-CN' ? '、' : ', ')
  }, [preview.skippedUnconfiguredGames, games, effectiveLocale])

  function toggleOne(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAll() {
    setCheckedIds(new Set(preview.items.map((i) => i.id)))
  }

  function selectNone() {
    setCheckedIds(new Set())
  }

  function toggleGroup(items: CoverPackPreviewItem[]) {
    if (items.length === 0) return
    setCheckedIds((prev) => {
      const allChecked = items.every((i) => prev.has(i.id))
      const next = new Set(prev)
      for (const i of items) {
        if (allChecked) next.delete(i.id)
        else next.add(i.id)
      }
      return next
    })
  }

  function tierLabel(tier: CoverPackTier): string {
    if (tier === 'original') return t('settings.storage.coverPackTierOriginal')
    if (tier === 'smooth') return t('settings.storage.coverPackTierSmooth')
    return t('settings.storage.coverPackTierHd')
  }

  async function handleConfirm() {
    const selections: CoverPackCommitItem[] = []
    for (const item of preview.items) {
      if (!checkedIds.has(item.id)) continue
      const variant = resolveTierVariant(item, selectedTier)
      if (!variant) continue
      selections.push({
        gameId: item.gameId,
        folder: item.folder,
        zipPath: variant.zipPath
      })
    }
    await onConfirm(selections, {
      selectedIds: Array.from(checkedIds),
      tier: selectedTier
    })
  }

  return (
    <Modal
      title={
        preview.packName
          ? `${t('settings.storage.coverPackModalTitle')} · ${preview.packName}`
          : t('settings.storage.coverPackModalTitle')
      }
      width={820}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <div className="muted small" style={{ marginRight: 'auto' }}>
            {t('settings.storage.coverPackSummary', {
              selected: selectedCount,
              total: preview.items.length,
              size: formatBytes(estimatedBytes),
              unmatched: preview.unmatchedCount
            })}
          </div>
          <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || (confirmLabel ? false : selectedCount === 0)}
            onClick={() => void handleConfirm()}
          >
            <Icon name="upload" size={14} />
            {busy
              ? t('common.importing')
              : (confirmLabel ?? t('settings.storage.coverPackConfirmBtn', { count: selectedCount }))}
          </button>
        </>
      }
    >
      {skippedGamesLabel ? (
        <div
          className="small"
          style={{
            padding: '8px 12px',
            borderRadius: '8px',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.3)',
            color: '#fbbf24',
            marginBottom: '12px'
          }}
        >
          {t('settings.storage.coverPackSkippedNotice', { games: skippedGamesLabel })}
        </div>
      ) : null}

      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          marginBottom: '12px'
        }}
      >
        <div className="row" style={{ gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted small" style={{ marginRight: '4px' }}>
            {t('settings.storage.coverPackTierLabel')}
          </span>
          {availableTiers.map((tier) => {
            const active = selectedTier === tier
            return (
              <button
                key={tier}
                type="button"
                className={`btn small-btn ${active ? 'primary' : 'ghost'}`}
                onClick={() => setSelectedTier(tier)}
              >
                {tierLabel(tier)}
              </button>
            )
          })}
        </div>

        <div className="row" style={{ gap: '6px', flexWrap: 'wrap' }}>
          <button type="button" className="btn ghost small-btn" onClick={selectAll}>
            {t('settings.storage.coverPackSelectAll')}
          </button>
          <button type="button" className="btn ghost small-btn" onClick={selectNone}>
            {t('settings.storage.coverPackSelectNone')}
          </button>
          <button
            type="button"
            className="btn ghost small-btn"
            disabled={missingItems.length === 0}
            onClick={() => toggleGroup(missingItems)}
          >
            {t('settings.storage.coverPackToggleMissing')} ({missingItems.length})
          </button>
          <button
            type="button"
            className="btn ghost small-btn"
            disabled={existingItems.length === 0}
            onClick={() => toggleGroup(existingItems)}
          >
            {t('settings.storage.coverPackToggleExisting')} ({existingItems.length})
          </button>
        </div>
      </div>

      <div className="cover-pack-groups">
        {groupedGames.map(([gid, items]) => {
          const gameDef = games.find((g) => g.id === gid)
          const gameTitle = gameDef ? getLocaleGameShortName(gameDef, effectiveLocale) : gid
          const accent = gameDef?.accent || '#a78bfa'
          const isCollapsed = collapsedGames.has(gid)
          const gameMissing = items.filter((i) => !i.hasExistingCover)
          const gameExisting = items.filter((i) => i.hasExistingCover)
          const gameSelectedCount = items.filter((i) => checkedIds.has(i.id)).length
          return (
            <div key={gid} className={`cover-pack-group${isCollapsed ? ' is-collapsed' : ''}`}>
              <div
                className="cover-pack-group-head"
                role="button"
                tabIndex={0}
                aria-expanded={!isCollapsed}
                onClick={() => toggleGameCollapsed(gid)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    toggleGameCollapsed(gid)
                  }
                }}
              >
                <div className="cover-pack-group-left">
                  <span className={`cover-pack-chevron${isCollapsed ? '' : ' is-open'}`}>
                    <Icon name="chevronRight" size={13} />
                  </span>
                  <span
                    className="cover-pack-game-pill"
                    style={{
                      borderColor: `${accent}55`,
                      background: `${accent}1a`,
                      color: '#f1f5f9'
                    }}
                  >
                    <span className="cover-pack-game-dot" style={{ background: accent }} />
                    <span>{gameTitle}</span>
                  </span>
                  <span className="muted small">
                    {t('settings.storage.coverPackGameSelectedCount', {
                      selected: gameSelectedCount,
                      total: items.length
                    })}
                  </span>
                </div>
                <div
                  className="cover-pack-group-actions"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    onClick={() => setGroupChecked(items, true)}
                  >
                    {t('settings.storage.coverPackSelectAll')}
                  </button>
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    onClick={() => setGroupChecked(items, false)}
                  >
                    {t('settings.storage.coverPackSelectNone')}
                  </button>
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    disabled={gameMissing.length === 0}
                    onClick={() => toggleGroup(gameMissing)}
                  >
                    {t('settings.storage.coverPackToggleMissingShort')} ({gameMissing.length})
                  </button>
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    disabled={gameExisting.length === 0}
                    onClick={() => toggleGroup(gameExisting)}
                  >
                    {t('settings.storage.coverPackToggleExistingShort')} ({gameExisting.length})
                  </button>
                </div>
              </div>
              {!isCollapsed ? (
              <div className="cover-pack-group-grid">
                {items.map((item) => {
                  const checked = checkedIds.has(item.id)
                  const variant = resolveTierVariant(item, selectedTier)
                  const isFallback = variant && variant.tier !== selectedTier
                  return (
                    <label
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: checked
                          ? '1px solid rgba(16, 185, 129, 0.55)'
                          : '1px solid rgba(148, 163, 184, 0.16)',
                        background: checked
                          ? 'rgba(16, 185, 129, 0.08)'
                          : 'rgba(15, 23, 42, 0.45)',
                        cursor: 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(item.id)}
                      />
                      <div
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          flexShrink: 0,
                          background: 'rgba(30, 41, 59, 0.85)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        {item.previewDataUrl ? (
                          <img
                            src={item.previewDataUrl}
                            alt={item.displayName}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <Icon name="image" size={18} />
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          className="small"
                          style={{
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {item.displayName}
                        </div>
                        <div
                          style={{
                            fontSize: '11px',
                            color: item.hasExistingCover ? '#94a3b8' : '#34d399',
                            display: 'flex',
                            gap: '6px',
                            alignItems: 'center',
                            flexWrap: 'wrap'
                          }}
                        >
                          <span>
                            {item.hasExistingCover
                              ? t('settings.storage.coverPackStatusExisting')
                              : t('settings.storage.coverPackStatusMissing')}
                          </span>
                          {variant ? (
                            <span className="muted">
                              {isFallback ? `${tierLabel(variant.tier as CoverPackTier)} · ` : ''}
                              {formatBytes(variant.fileSize)}
                            </span>
                          ) : null}
                        </div>
                        {item.skinCount > 1 ? (
                          <div style={{ fontSize: '10px', color: '#38bdf8', marginTop: '2px' }}>
                            {t('settings.storage.coverPackMultiSkinBadge', { count: item.skinCount })}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  )
                })}
              </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
