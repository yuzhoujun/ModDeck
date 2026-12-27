import type { DragEvent, KeyboardEvent, MouseEvent } from 'react'
import type { CharacterConflictSummary, CharacterInfo } from '../../../shared/types'
import { initialOf } from '../utils'
import { useI18n, getLocaleCharacterName } from '../i18n'
import { Icon } from './Icon'

export function CharacterCard({
  character,
  accent = '#10b981',
  conflict,
  onOpen,
  onOpenConflictAudit,
  draggable = false,
  dragging = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd
}: {
  character: CharacterInfo
  accent?: string
  conflict?: CharacterConflictSummary
  onOpen: () => void
  onOpenConflictAudit?: (
    characterFolder: string,
    category: 'all' | 'render' | 'registers' | 'hotkeys'
  ) => void
  draggable?: boolean
  dragging?: boolean
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void
  onDrop?: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd?: () => void
}) {
  const { t, effectiveLocale } = useI18n()
  const name = getLocaleCharacterName(character, effectiveLocale)
  const folderTip = name !== character.folder ? `${name} · ${character.folder}` : name

  const summaryParts: string[] = []
  const intraTotal = (conflict?.intraRenderHighCount ?? 0) + (conflict?.intraRenderWarnCount ?? 0)
  if (intraTotal > 0) {
    summaryParts.push(t('audit.cardSummaryIntra', { count: intraTotal }))
  }
  const crossTotal = (conflict?.crossRenderHighCount ?? 0) + (conflict?.crossRenderWarnCount ?? 0)
  if (crossTotal > 0) {
    summaryParts.push(t('audit.cardSummaryCross', { count: crossTotal }))
  }
  const hotkeyTotal = (conflict?.intraHotkeyCount ?? 0) + (conflict?.crossHotkeyCount ?? 0)
  if (hotkeyTotal > 0) {
    summaryParts.push(t('audit.cardSummaryHotkey', { count: hotkeyTotal }))
  }
  const conflictTip = summaryParts.length > 0 ? summaryParts.join(' · ') : undefined

  const crossNonRegCount = conflict?.crossRenderNonRegCount ?? 0
  const crossRegCount = conflict?.crossRegisterCount ?? 0
  const crossTargetCategory: 'all' | 'render' | 'registers' =
    crossNonRegCount > 0 && crossRegCount > 0
      ? 'all'
      : crossRegCount > 0
        ? 'registers'
        : 'render'

  const crossTipKey =
    conflict?.crossRenderSeverity === 'high'
      ? 'audit.badgeCrossHighTip'
      : crossNonRegCount === 0 && crossRegCount > 0
        ? 'audit.badgeCrossRegWarnTip'
        : 'audit.badgeCrossWarnTip'

  const crossTip = conflict?.crossRenderSeverity
    ? t(crossTipKey, {
        count: crossTotal,
        sample: conflict.crossRenderSamples[0] || ''
      })
    : undefined

  const hotkeyTip = conflict?.hotkeyScope
    ? t(
        conflict.hotkeyScope === 'intra'
          ? 'audit.badgeHotkeyIntraTip'
          : 'audit.badgeHotkeyCrossTip',
        {
          keys: conflict.hotkeyKeys.slice(0, 3).join(', ') || '-',
          count: hotkeyTotal
        }
      )
    : undefined

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onOpen()
    }
  }

  function handleBadgeClick(
    event: MouseEvent<HTMLButtonElement>,
    category: 'all' | 'render' | 'registers' | 'hotkeys'
  ) {
    event.stopPropagation()
    onOpenConflictAudit?.(character.folder, category)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`char-card${dragging ? ' is-dragging' : ''}${conflict?.borderSeverity ? ` has-conflict-${conflict.borderSeverity}` : ''}`}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
      title={
        conflictTip ||
        (draggable ? `${folderTip} (${t('library.dragFolderHint')})` : folderTip)
      }
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <div className="char-cover" style={{ background: `linear-gradient(145deg, ${accent}33, #141a25)` }}>
        {character.coverUrl ? (
          <img src={character.coverUrl} alt="" loading="lazy" />
        ) : (
          <span className="char-initial" style={{ color: accent }}>
            {initialOf(name)}
          </span>
        )}
        {!character.known ? <span className="tag new">{t('character.tagNew')}</span> : null}
        {character.kind === 'utility' ? (
          <span className="tag utility">{t('character.tagUtility')}</span>
        ) : null}
      </div>
      {conflict?.crossRenderSeverity || conflict?.hotkeyScope ? (
        <div className="char-conflict-badges">
          {conflict.crossRenderSeverity ? (
            <button
              type="button"
              className={`conflict-badge-dot sev-${conflict.crossRenderSeverity}`}
              title={crossTip}
              data-tooltip-instant="true"
              aria-label={crossTip}
              onClick={(event) => handleBadgeClick(event, crossTargetCategory)}
            />
          ) : null}
          {conflict.hotkeyScope ? (
            <button
              type="button"
              className={`conflict-hotkey-badge scope-${conflict.hotkeyScope}`}
              title={hotkeyTip}
              data-tooltip-instant="true"
              aria-label={hotkeyTip}
              onClick={(event) => handleBadgeClick(event, 'hotkeys')}
            >
              <Icon name="keyboard" size={12} />
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="char-meta">
        <div className="char-name" title={name}>
          {name}
        </div>
        <div className="char-sub">
          {t('common.modsCount', { count: character.modCount })}
          {character.enabledCount > 0 ? ` · ${t('common.enabledCount', { count: character.enabledCount })}` : ''}
        </div>
      </div>
    </div>
  )
}
