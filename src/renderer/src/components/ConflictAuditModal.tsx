import { useEffect, useState } from 'react'
import type {
  ConflictSeverity,
  GameConflictAuditReport,
  GameDef
} from '../../../shared/types'
import { useI18n, getLocaleGameName } from '../i18n'
import { errorMessage } from '../utils'
import { Icon } from './Icon'
import { Modal } from './Modal'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function ConflictAuditModal({
  game,
  initialCategory = 'all',
  initialCharacterFolder = null,
  onClose,
  onNotify,
  onMutated,
  onReportLoaded
}: {
  game: GameDef
  initialCategory?: 'all' | 'render' | 'registers' | 'hotkeys'
  initialCharacterFolder?: string | null
  onClose: () => void
  onNotify: (text: string, kind?: 'ok' | 'err' | 'info') => void
  onMutated?: () => void
  onReportLoaded?: (report: GameConflictAuditReport) => void
}) {
  const { t, effectiveLocale } = useI18n()
  const [loading, setLoading] = useState(true)
  const [report, setReport] = useState<GameConflictAuditReport | null>(null)
  const [filter, setFilter] = useState<'all' | ConflictSeverity>('all')
  const [catFilter, setCatFilter] = useState<'all' | 'render' | 'registers' | 'hotkeys'>(initialCategory)
  const [charFilter, setCharFilter] = useState<string | null>(initialCharacterFolder)
  const [clearingCache, setClearingCache] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [copyingMd, setCopyingMd] = useState(false)
  const [disablingKey, setDisablingKey] = useState<string | null>(null)

  useEffect(() => {
    setCatFilter(initialCategory)
  }, [initialCategory])

  useEffect(() => {
    setCharFilter(initialCharacterFolder ?? null)
  }, [initialCharacterFolder])

  async function runAudit() {
    setLoading(true)
    try {
      const next = await window.moddeck.auditGameConflicts(game.id)
      setReport(next)
      onReportLoaded?.(next)
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void runAudit()
  }, [game.id])

  async function handleClearShaderCache() {
    setClearingCache(true)
    try {
      const res = await window.moddeck.clearShaderCache(game.id)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
      } else {
        onNotify(
          t('audit.clearCacheSuccess', {
            count: res.deletedFiles ?? 0,
            size: formatBytes(res.freedBytes ?? 0)
          }),
          'ok'
        )
        await runAudit()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setClearingCache(false)
    }
  }

  async function handleDisableMod(characterFolder: string, folderName: string) {
    const key = `${characterFolder}/${folderName}`
    setDisablingKey(key)
    try {
      const res = await window.moddeck.toggleMod(game.id, characterFolder, folderName, false)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
        return
      }
      onNotify(t('audit.disabledModSuccess', { mod: folderName.replace(/^DISABLED_/i, '') }), 'ok')
      onMutated?.()
      await runAudit()
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setDisablingKey(null)
    }
  }

  const isUePak = report?.environment?.engine === 'ue-pak'
  const items = report?.items || []
  const charScopedItems = charFilter
    ? items.filter((item) => item.locations.some((loc) => loc.characterFolder === charFilter))
    : items
  const scopedHighCount = charScopedItems.filter((item) => item.severity === 'high').length
  const scopedWarnCount = charScopedItems.filter((item) => item.severity === 'warning').length
  const scopedInfoCount = charScopedItems.filter((item) => item.severity === 'info').length
  const hotkeyCount = charScopedItems.filter((item) => item.category === 'hotkey-collision').length
  const registerCount = charScopedItems.filter((item) => item.category === 'iniparams-contention').length
  const renderCount = charScopedItems.length - hotkeyCount - registerCount

  const visibleItems = charScopedItems.filter((item) => {
    const matchesSeverity = filter === 'all' || item.severity === filter
    const isHotkey = item.category === 'hotkey-collision'
    const isRegister = item.category === 'iniparams-contention'
    const matchesCategory =
      catFilter === 'all' ||
      (catFilter === 'hotkeys' && isHotkey) ||
      (catFilter === 'registers' && isRegister) ||
      (catFilter === 'render' && !isHotkey && !isRegister)
    return matchesSeverity && matchesCategory
  })

  const isFiltered = filter !== 'all' || catFilter !== 'all' || Boolean(charFilter)

  function buildExportReport(): GameConflictAuditReport | null {
    if (!report) return null
    if (!isFiltered) return report
    return {
      ...report,
      items: visibleItems,
      summary: {
        high: visibleItems.filter((item) => item.severity === 'high').length,
        warning: visibleItems.filter((item) => item.severity === 'warning').length,
        info: visibleItems.filter((item) => item.severity === 'info').length
      }
    }
  }

  async function handleExport() {
    const payload = buildExportReport()
    if (!payload) return
    setExporting(true)
    try {
      const res = await window.moddeck.exportConflictAuditReport(game.id, payload)
      if (res.ok && res.filePath) {
        onNotify(t('audit.exportSuccess', { path: res.filePath }), 'ok')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setExporting(false)
    }
  }

  async function handleCopyMarkdown() {
    const payload = buildExportReport()
    if (!payload) return
    setCopyingMd(true)
    try {
      const md = await window.moddeck.formatConflictAuditMarkdown(game.id, payload)
      await navigator.clipboard.writeText(md)
      onNotify(t('audit.copyMarkdownSuccess'), 'ok')
    } catch (error) {
      onNotify(errorMessage(error) || t('audit.copyMarkdownFailed'), 'err')
    } finally {
      setCopyingMd(false)
    }
  }

  const shouldCollapseCrossCharHotkeys = filter === 'all' && catFilter === 'all' && !charFilter

  async function handleOpenIni(characterFolder: string, folderName: string, file: string) {
    try {
      const res = await window.moddeck.openModIniFile(game.id, characterFolder, folderName, file)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    }
  }
  const crossCharInfoHotkeys = shouldCollapseCrossCharHotkeys
    ? visibleItems.filter(
        (item) => item.severity === 'info' && item.category === 'hotkey-collision'
      )
    : []
  const mainItems = shouldCollapseCrossCharHotkeys
    ? visibleItems.filter(
        (item) => !(item.severity === 'info' && item.category === 'hotkey-collision')
      )
    : visibleItems

  function renderAuditCard(item: GameConflictAuditReport['items'][number]) {
    const seenMods = new Set<string>()
    return (
      <div key={item.id} className={`audit-card sev-${item.severity}`}>
        <div className="audit-card-head">
          <span className={`tag sev-${item.severity}`}>
            {item.severity === 'high'
              ? t('audit.severityHigh')
              : item.severity === 'warning'
                ? t('audit.severityWarning')
                : t('audit.severityInfo')}
          </span>
          {item.register ? <code className="tag">{item.register}</code> : null}
          <strong className="audit-card-title">{item.message}</strong>
        </div>
        {item.detail ? <div className="muted small">{item.detail}</div> : null}
        {item.locations.length > 0 ? (
          <div className="audit-loc-list">
            {item.locations.slice(0, 12).map((loc, idx) => {
              const modKey = `${loc.characterFolder}/${loc.folderName}`
              const showAction = !seenMods.has(modKey)
              seenMods.add(modKey)
              return (
                <div key={`${modKey}-${loc.file}-${loc.line}-${idx}`} className="audit-loc-row">
                  <div className="audit-loc-text">
                    <span className="audit-mod-name">
                      {loc.characterFolder ? `${loc.characterFolder} / ${loc.name}` : loc.name}
                    </span>
                    <code className="audit-file-loc">
                      {loc.file}
                      {loc.line > 0 ? `:${loc.line}` : ''}
                    </code>
                    {loc.section ? <span className="tag">[{loc.section}]</span> : null}
                    {item.category === 'hotkey-collision' && loc.unguarded === true ? (
                      <span className="tag warn">{t('audit.missingConditionTag')}</span>
                    ) : null}
                  </div>
                  <div className="audit-loc-actions">
                    {loc.file && loc.file.toLowerCase().endsWith('.ini') ? (
                      <button
                        type="button"
                        className="btn ghost tiny-btn"
                        title={t('audit.openIniFile')}
                        onClick={() =>
                          void handleOpenIni(loc.characterFolder, loc.folderName, loc.file)
                        }
                      >
                        <Icon name="fileText" size={12} />
                      </button>
                    ) : null}
                    {showAction ? (
                      loc.characterFolder ? (
                        <>
                          <button
                            type="button"
                            className="btn ghost tiny-btn"
                            onClick={() =>
                              void window.moddeck.openModFolder(
                                game.id,
                                loc.characterFolder,
                                loc.folderName
                              )
                            }
                          >
                            <Icon name="folder" size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn ghost tiny-btn"
                            disabled={disablingKey === modKey}
                            onClick={() =>
                              void handleDisableMod(loc.characterFolder, loc.folderName)
                            }
                          >
                            {t('audit.disableMod')}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn ghost tiny-btn"
                          onClick={() => void window.moddeck.openPath('mods', game.id)}
                        >
                          <Icon name="folder" size={12} />
                          {t('audit.openModsFolder')}
                        </button>
                      )
                    ) : null}
                  </div>
                </div>
              )
            })}
            {item.locations.length > 12 ? (
              <div className="muted small">
                {t('audit.moreLocations', { count: item.locations.length - 12 })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <Modal
      title={`${t('audit.modalTitle')} · ${getLocaleGameName(game, effectiveLocale)}`}
      onClose={onClose}
      width={720}
      footer={
        <>
          <button
            className="btn ghost"
            onClick={() => void handleCopyMarkdown()}
            disabled={!report || loading || copyingMd || visibleItems.length === 0}
            title={isFiltered ? t('audit.exportFilteredTip') : t('audit.exportAllTip')}
          >
            <Icon name="fileText" size={14} />
            {isFiltered
              ? t('audit.copyMarkdownFiltered', { count: visibleItems.length })
              : t('audit.copyMarkdown')}
          </button>
          <button
            className="btn ghost"
            onClick={() => void handleExport()}
            disabled={!report || loading || exporting || visibleItems.length === 0}
            title={isFiltered ? t('audit.exportFilteredTip') : t('audit.exportAllTip')}
          >
            <Icon name="download" size={14} />
            {isFiltered
              ? t('audit.exportReportFiltered', { count: visibleItems.length })
              : t('audit.exportReport')}
          </button>
          <button className="btn ghost" onClick={() => void runAudit()} disabled={loading}>
            <Icon name="refresh" size={14} />
            {t('audit.rescan')}
          </button>
          <button className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      {loading && !report ? (
        <div className="muted" style={{ padding: '24px 0', textAlign: 'center' }}>
          {t('audit.scanning')}
        </div>
      ) : report ? (
        <div className="audit-modal-body">
          <div className="audit-summary-bar">
            <div className="muted small">
              {isUePak
                ? t('audit.ueScannedSummary', {
                    mods: report.scannedMods,
                    paks: report.scannedIniFiles
                  })
                : t('audit.scannedSummary', {
                    mods: report.scannedMods,
                    inis: report.scannedIniFiles
                  })}
            </div>
            <div className="audit-filter-chips">
              <button
                type="button"
                className={`chip-btn${filter === 'all' ? ' active' : ''}`}
                onClick={() => setFilter('all')}
              >
                {t('common.all')} ({charScopedItems.length})
              </button>
              <button
                type="button"
                className={`chip-btn${filter === 'high' ? ' active' : ''}`}
                onClick={() => setFilter('high')}
              >
                {t('audit.severityHigh')} ({scopedHighCount})
              </button>
              <button
                type="button"
                className={`chip-btn${filter === 'warning' ? ' active' : ''}`}
                onClick={() => setFilter('warning')}
              >
                {t('audit.severityWarning')} ({scopedWarnCount})
              </button>
              <button
                type="button"
                className={`chip-btn${filter === 'info' ? ' active' : ''}`}
                onClick={() => setFilter('info')}
              >
                {t('audit.severityInfo')} ({scopedInfoCount})
              </button>
            </div>
          </div>

          <div className="audit-filter-chips">
            <button
              type="button"
              className={`chip-btn${catFilter === 'all' ? ' active' : ''}`}
              onClick={() => setCatFilter('all')}
            >
              {t('audit.catAll')} ({charScopedItems.length})
            </button>
            <button
              type="button"
              className={`chip-btn${catFilter === 'render' ? ' active' : ''}`}
              onClick={() => setCatFilter('render')}
            >
              {t('audit.catRender')} ({renderCount})
            </button>
            {(!isUePak || registerCount > 0) ? (
              <button
                type="button"
                className={`chip-btn${catFilter === 'registers' ? ' active' : ''}`}
                onClick={() => setCatFilter('registers')}
              >
                {t('audit.catRegisters')} ({registerCount})
              </button>
            ) : null}
            {(!isUePak || hotkeyCount > 0) ? (
              <button
                type="button"
                className={`chip-btn${catFilter === 'hotkeys' ? ' active' : ''}`}
                onClick={() => setCatFilter('hotkeys')}
              >
                {t('audit.catHotkeys')} ({hotkeyCount})
              </button>
            ) : null}
            {charFilter ? (
              <button
                type="button"
                className="chip-btn active audit-char-chip"
                onClick={() => setCharFilter(null)}
                title={t('common.clear')}
              >
                {t('audit.filterCategoryChip', { name: charFilter })} ×
              </button>
            ) : null}
          </div>

          {report.environment?.shaderCache?.dirExists &&
          report.environment.shaderCache.fileCount > 0 ? (
            <div className="audit-cache-bar">
              <div>
                <div style={{ fontWeight: 600, fontSize: '13px', color: '#f1f5f9' }}>
                  {t('settings.environment.shaderCacheLabel')}:{' '}
                  {report.environment.shaderCache.fileCount} ({formatBytes(report.environment.shaderCache.totalBytes)})
                </div>
                <div className="muted small">{t('audit.shaderCacheBarHint')}</div>
              </div>
              <button
                type="button"
                className="btn ghost small-btn"
                disabled={clearingCache}
                onClick={() => void handleClearShaderCache()}
              >
                <Icon name="trash" size={14} />
                {clearingCache ? t('common.processing') : t('settings.environment.clearShaderCache')}
              </button>
            </div>
          ) : null}

          {visibleItems.length === 0 ? (
            <div className="empty-box" style={{ padding: '24px 12px' }}>
              <Icon name="check" size={24} />
              <div style={{ marginTop: '8px', fontWeight: 600 }}>{t('audit.noIssuesFound')}</div>
            </div>
          ) : (
            <div className="audit-list">
              {mainItems.map((item) => renderAuditCard(item))}
              {crossCharInfoHotkeys.length > 0 ? (
                <details className="audit-collapsible-group">
                  <summary className="audit-collapsible-summary">
                    {isUePak
                      ? t('audit.crossCharUeGroup', { count: crossCharInfoHotkeys.length })
                      : t('audit.crossCharGuardedGroup', { count: crossCharInfoHotkeys.length })}
                  </summary>
                  <div className="audit-collapsible-items">
                    {crossCharInfoHotkeys.map((item) => renderAuditCard(item))}
                  </div>
                </details>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  )
}
