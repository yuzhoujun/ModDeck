import { useEffect, useMemo, useState } from 'react'
import type {
  CharacterInfo,
  GameDef,
  GameId,
  ModInfo,
  Settings
} from '../../../shared/types'
import { getEffectiveGameEngine } from '../../../shared/types'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { getLocaleCharacterName, getLocaleGameShortName, stripAuroraGroupPrefix, useI18n } from '../i18n'

export function MoveModModal({
  mod,
  sourceGame,
  sourceCharacter,
  games,
  settings,
  rosterMap,
  currentCharacters,
  onClose,
  onConfirm
}: {
  mod: ModInfo
  sourceGame: GameDef
  sourceCharacter: string
  games: GameDef[]
  settings: Settings
  rosterMap?: Record<string, string[]>
  currentCharacters: CharacterInfo[]
  onClose: () => void
  onConfirm: (dstGameId: GameId, dstCharacter: string) => Promise<void>
}) {
  const { t, effectiveLocale } = useI18n()
  const sourceEngine = getEffectiveGameEngine(sourceGame, settings.games[sourceGame.id])

  const compatibleGames = useMemo(
    () =>
      games.filter((g) => {
        const gs = settings.games[g.id]
        if (!gs?.modsPath?.trim()) return false
        return getEffectiveGameEngine(g, gs) === sourceEngine
      }),
    [games, settings.games, sourceEngine]
  )

  const [dstGameId, setDstGameId] = useState<GameId>(sourceGame.id)
  const [charsByGame, setCharsByGame] = useState<Record<string, CharacterInfo[]>>(() => ({
    [sourceGame.id]: currentCharacters
  }))
  const [dstCharacter, setDstCharacter] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (charsByGame[dstGameId]) return
    let cancelled = false
    void window.moddeck
      .scanGame(dstGameId)
      .then((snap) => {
        if (!cancelled) {
          setCharsByGame((prev) =>
            prev[dstGameId] ? prev : { ...prev, [dstGameId]: snap?.characters ?? [] }
          )
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCharsByGame((prev) => (prev[dstGameId] ? prev : { ...prev, [dstGameId]: [] }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [charsByGame, dstGameId])

  const otherLabel = t('common.other')

  const options = useMemo(() => {
    const gChars = (charsByGame[dstGameId] ?? []).filter(
      (c) => !c.isVirtual && c.folder !== '_uncategorized'
    )
    const map = new Map<string, { folder: string; label: string; isExisting: boolean }>()
    const existingKeys = new Set<string>()
    for (const c of gChars) {
      const display = getLocaleCharacterName(c, effectiveLocale)
      const bareFolder = stripAuroraGroupPrefix(c.folder)
      map.set(c.folder, {
        folder: c.folder,
        label: display !== bareFolder ? `${display} (${bareFolder})` : display,
        isExisting: true
      })
      existingKeys.add(c.folder.toLowerCase())
      existingKeys.add(bareFolder.toLowerCase())
      if (c.canonicalZhName) existingKeys.add(c.canonicalZhName.trim().toLowerCase())
      if (c.canonicalEnName) existingKeys.add(c.canonicalEnName.trim().toLowerCase())
      if (display) existingKeys.add(display.trim().toLowerCase())
    }
    const defaultOther = gChars.some((c) => stripAuroraGroupPrefix(c.folder) === 'Others')
      ? 'Others'
      : '其他'
    if (!existingKeys.has('其他') && !existingKeys.has('others')) {
      map.set(defaultOther, {
        folder: defaultOther,
        label: t('importModal.newFolderSuffix', { name: otherLabel }),
        isExisting: false
      })
    }
    for (const name of rosterMap?.[dstGameId] ?? []) {
      const trimmed = name?.trim()
      if (!trimmed || trimmed === '_uncategorized') continue
      if (map.has(trimmed) || existingKeys.has(trimmed.toLowerCase())) continue
      const isOther = trimmed === '其他' || trimmed === 'Others'
      map.set(trimmed, {
        folder: trimmed,
        label: t('importModal.newFolderSuffix', { name: isOther ? otherLabel : trimmed }),
        isExisting: false
      })
    }
    const all = Array.from(map.values())
    return {
      existing: all.filter((o) => o.isExisting),
      fresh: all.filter((o) => !o.isExisting)
    }
  }, [charsByGame, dstGameId, effectiveLocale, otherLabel, rosterMap, t])

  useEffect(() => {
    const allOpts = [...options.existing, ...options.fresh]
    if (allOpts.length === 0) {
      setDstCharacter('')
      return
    }
    const currentValid =
      dstCharacter &&
      allOpts.some((o) => o.folder === dstCharacter) &&
      !(dstGameId === sourceGame.id && dstCharacter === sourceCharacter)
    if (currentValid) return
    const firstValid = allOpts.find(
      (o) => !(dstGameId === sourceGame.id && o.folder === sourceCharacter)
    )
    setDstCharacter(firstValid?.folder ?? '')
  }, [dstGameId, options, sourceCharacter, sourceGame.id])

  const isSame = dstGameId === sourceGame.id && dstCharacter === sourceCharacter
  const canConfirm = Boolean(dstCharacter) && !isSame && !submitting

  return (
    <Modal
      title={t('moveModal.title', { name: mod.name })}
      onClose={() => {
        if (!submitting) onClose()
      }}
      width={460}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!canConfirm}
            onClick={async () => {
              if (!canConfirm) return
              setSubmitting(true)
              try {
                await onConfirm(dstGameId, dstCharacter)
              } finally {
                setSubmitting(false)
              }
            }}
          >
            <Icon name="check" size={15} />
            {submitting ? t('moveModal.moving') : t('moveModal.confirmBtn')}
          </button>
        </>
      }
    >
      <div className="move-mod-form">
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('moveModal.desc')}
        </p>

        <label className="move-mod-field">
          <span>{t('moveModal.targetGameLabel')}</span>
          <select
            className="select"
            value={dstGameId}
            onChange={(event) => {
              setDstGameId(event.target.value)
              setDstCharacter('')
            }}
            disabled={submitting || compatibleGames.length <= 1}
          >
            {compatibleGames.map((g) => (
              <option key={g.id} value={g.id}>
                {getLocaleGameShortName(g, effectiveLocale)}
                {g.id === sourceGame.id ? ` (${t('moveModal.currentTag')})` : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="move-mod-field">
          <span>{t('moveModal.targetCharLabel')}</span>
          <select
            className="select"
            value={dstCharacter}
            onChange={(event) => setDstCharacter(event.target.value)}
            disabled={submitting}
          >
            {options.existing.length > 0 ? (
              <optgroup label={t('importModal.existingFoldersGroup')}>
                {options.existing.map((opt) => (
                  <option
                    key={opt.folder}
                    value={opt.folder}
                    disabled={dstGameId === sourceGame.id && opt.folder === sourceCharacter}
                  >
                    {opt.label}
                    {dstGameId === sourceGame.id && opt.folder === sourceCharacter
                      ? ` (${t('moveModal.currentTag')})`
                      : ''}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {options.fresh.length > 0 ? (
              <optgroup label={t('importModal.newFoldersGroup')}>
                {options.fresh.map((opt) => (
                  <option key={opt.folder} value={opt.folder}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
      </div>
    </Modal>
  )
}
