import { useEffect, useState } from 'react'
import type { D3dxSyncStatus, GameId, ModDetails, ModVariantPreset } from '../../shared/types'
import { D3dxSyncBanner } from './components/D3dxSyncBanner'
import { Icon } from './components/Icon'
import { Modal } from './components/Modal'
import { ScrollTitle } from './components/ScrollTitle'
import { errorMessage, isReservedDefaultPresetName } from './utils'
import { useI18n } from './i18n'

export function OverlayDetailApp() {
  const { t } = useI18n()
  const params = new URLSearchParams(window.location.search)
  const gameId = params.get('gameId') as GameId | null
  const characterFolder = params.get('character') || ''
  const modFolder = params.get('mod') || ''
  const [details, setDetails] = useState<ModDetails | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const isUePak = details?.modKind === 'ue-pak'

  // 2.2.2.1: 单 Mod 预设在游戏快捷侧栏现场展示、切换与保存
  const [presets, setPresets] = useState<ModVariantPreset[]>([])
  const [presetsLoading, setPresetsLoading] = useState(false)
  const [showSaveBox, setShowSaveBox] = useState(false)
  const [newPresetName, setNewPresetName] = useState('')
  const [savingPreset, setSavingPreset] = useState(false)
  const [confirmPreset, setConfirmPreset] = useState<ModVariantPreset | null>(null)
  const [syncStatus, setSyncStatus] = useState<D3dxSyncStatus | null>(null)
  const [, setSyncClockTick] = useState(0)
  const [docPreview, setDocPreview] = useState<{
    fileName: string
    content: string
    truncated: boolean
  } | null>(null)
  const [docLoading, setDocLoading] = useState(false)

  const fetchSyncStatus = async () => {
    if (!gameId) return
    try {
      const status = await window.moddeck.getD3dxSyncStatus(gameId)
      setSyncStatus(status)
    } catch {
      // ignore
    }
  }

  const fetchPresets = async () => {
    if (!gameId || !characterFolder || !modFolder) return
    try {
      setPresetsLoading(true)
      const list = await window.moddeck.getModPresets(gameId, characterFolder, modFolder)
      setPresets(list)
    } catch {
      // ignore
    } finally {
      setPresetsLoading(false)
    }
  }

  const fetchDetails = async () => {
    if (!gameId || !characterFolder || !modFolder) return null
    try {
      const data = await window.moddeck.getModDetails(gameId, characterFolder, modFolder)
      setDetails(data)
      setError(null)
      return data
    } catch (err) {
      setError(errorMessage(err))
      return null
    }
  }

  useEffect(() => {
    let cancelled = false
    void fetchDetails().then((data) => {
      if (!cancelled && data && data.modKind !== 'ue-pak') {
        void fetchPresets()
      }
    })

    const unsubscribe = window.moddeck.onStateChanged(() => {
      if (!cancelled) {
        void fetchDetails().then((data) => {
          if (!cancelled && data && data.modKind !== 'ue-pak') {
            void fetchPresets()
            void fetchSyncStatus()
          }
        })
      }
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [gameId, characterFolder, modFolder])

  useEffect(() => {
    if (!showSaveBox || isUePak) return
    void fetchSyncStatus()
    const timer = setInterval(() => setSyncClockTick((tick) => tick + 1), 1000)
    return () => clearInterval(timer)
  }, [showSaveBox, gameId, isUePak])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (docPreview) {
        e.preventDefault()
        setDocPreview(null)
        return
      }
      if (confirmPreset) {
        e.preventDefault()
        setConfirmPreset(null)
        return
      }
      if (showSaveBox) {
        e.preventDefault()
        setShowSaveBox(false)
        return
      }
      e.preventDefault()
      void window.moddeck.hideOverlayDetail()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmPreset, docPreview, showSaveBox])

  // 发送热键
  async function send(key: string) {
    setSent(null)
    try {
      const result = await window.moddeck.sendModHotkey(key)
      if (!result.ok) setError(result.error || t('overlay.sendFailed'))
      else setSent(key)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  // 判定预设是否处于激活状态
  const currentActiveInis = (details?.iniFiles || []).map((f) =>
    f.replace(/\\/g, '/').toLowerCase()
  )

  function isPresetActive(preset: ModVariantPreset): boolean {
    if (typeof preset.isActive === 'boolean') {
      return preset.isActive
    }
    const desired = new Set(preset.activeIniFiles.map((f) => f.replace(/\\/g, '/').toLowerCase()))
    if (desired.size !== currentActiveInis.length) return false
    for (const item of currentActiveInis) {
      if (!desired.has(item)) return false
    }
    return true
  }

  function hasUnsavedChanges(): boolean {
    if (!details) return false
    for (const preset of presets) {
      if (isPresetActive(preset)) return false
    }
    return true
  }

  function requestApplyPreset(preset: ModVariantPreset) {
    if (isPresetActive(preset)) return
    if (hasUnsavedChanges()) {
      setConfirmPreset(preset)
      return
    }
    void handleApplyPreset(preset)
  }

  // 应用预设
  async function handleApplyPreset(preset: ModVariantPreset) {
    if (!gameId || !characterFolder || !modFolder) return
    try {
      const res = await window.moddeck.applyModPreset(
        gameId,
        characterFolder,
        modFolder,
        preset.id
      )
      if (res.ok) {
        setSent(`预设「${preset.name}」已应用`)
        setConfirmPreset(null)
        void fetchDetails()
        void fetchPresets()
      } else {
        setError(res.error || t('overlay.applyPresetFailed'))
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  // 现场保存预设
  async function handleSavePreset(syncF10?: boolean) {
    if (!gameId || !characterFolder || !modFolder || savingPreset) return
    const name = newPresetName.trim()
    if (!name) return
    if (isReservedDefaultPresetName(name)) {
      setError(t('preset.reservedDefaultNameErr'))
      return
    }
    try {
      setSavingPreset(true)
      const res = await window.moddeck.saveModPreset(
        gameId,
        characterFolder,
        modFolder,
        name,
        syncF10 !== undefined ? { syncF10 } : undefined
      )
      if (res.ok) {
        setSent(
          res.syncedF10
            ? t('preset.presetSyncedAndSaved', { name })
            : t('preset.presetSaved', { name })
        )
        setNewPresetName('')
        setShowSaveBox(false)
        void fetchPresets()
      } else {
        const msg =
          res.duplicatePresetId === '__default__'
            ? t('preset.duplicateDefaultErr')
            : res.error || t('overlay.savePresetFailed')
        setError(msg)
      }
      void fetchSyncStatus()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSavingPreset(false)
    }
  }

  return (
    <div className="overlay-detail">
      <header className="overlay-head">
        <div className="overlay-brand">
          <span className="brand-mark small">M</span>
          <div className="overlay-brand-text">
            <ScrollTitle
              text={details?.name || t('overlay.modHotkeysAndPresets')}
              className="overlay-title-marquee"
            />
            <span>{details ? (details.enabled ? t('common.enabled') : t('common.disabled')) : t('common.loading')}</span>
          </div>
        </div>
        <div className="overlay-head-actions">
          <button
            className="icon-btn"
            onClick={() => window.moddeck.hideOverlayDetail()}
            title={t('common.close')}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>

      {error ? <div className="overlay-error">{error}</div> : null}

      <div className="overlay-detail-body">
        {!details ? (
          <div className="overlay-empty">
            <div className="spinner" />
          </div>
        ) : (() => {
          const hasPresetsSection = !isUePak
          const hasHotkeys = details.hotkeys.length > 0
          const hasMeta = Boolean(
            details.modMeta &&
              (details.modMeta.author || details.modMeta.version || details.modMeta.supportLink)
          )
          const hasDocs = (details.docFiles?.length ?? 0) > 0
          const isAllEmpty = !hasPresetsSection && !hasHotkeys && !hasMeta && !hasDocs

          if (isAllEmpty) {
            return (
              <div className="overlay-empty">
                <Icon name="box" size={22} />
                <span className="muted small">{t('overlay.detailEmptyState')}</span>
              </div>
            )
          }

          return (
            <>
              {/* 1. 变体预设（仅 XXMI，不限高度） */}
              {hasPresetsSection ? (
                <div className="overlay-section">
                  <div className="overlay-section-head">
                    <span className="overlay-section-title">{t('mod.presets')}</span>
                    <button
                      className="btn ghost small-btn overlay-preset-toggle-btn"
                      onClick={() => setShowSaveBox(!showSaveBox)}
                      title={t('overlay.saveLiveAsNewPresetTooltip')}
                    >
                      <Icon name="plus" size={12} />
                      {showSaveBox ? t('common.cancel') : t('mod.saveAsNew')}
                    </button>
                  </div>

                  {showSaveBox ? (
                    <div className="preset-save-wrap" style={{ marginBottom: '8px' }}>
                      <D3dxSyncBanner status={syncStatus} compact />
                      <div className="overlay-preset-save-box">
                        <input
                          className="input small-input"
                          placeholder={t('overlay.presetNameInputPlaceholder')}
                          value={newPresetName}
                          onChange={(e) => setNewPresetName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSavePreset()
                          }}
                          autoFocus
                        />
                        <button
                          className="btn primary small-btn"
                          disabled={savingPreset}
                          onClick={() => void handleSavePreset()}
                        >
                          {savingPreset ? t('preset.syncAndSaveSaving') : t('common.save')}
                        </button>
                        <button
                          className="btn ghost small-btn"
                          disabled={savingPreset || !syncStatus?.gameRunning || (syncStatus?.pendingCount ?? 0) > 0}
                          onClick={() => void handleSavePreset(true)}
                          title={t('preset.syncAndSaveTooltip')}
                        >
                          {t('preset.syncAndSaveBtn')}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="overlay-presets-chips">
                    {presetsLoading ? (
                      <span className="muted small">{t('common.loading')}</span>
                    ) : presets.length === 0 ? (
                      <span className="muted small">{t('overlay.noPresetsAvailable')}</span>
                    ) : (
                      <>
                        {hasUnsavedChanges() ? (
                          <div
                            className="overlay-preset-chip is-dirty"
                            title={t('overlay.dirtyCustomStateTooltip')}
                          >
                            <span className="preset-dot is-dirty" />
                            <span className="preset-chip-name">{t('preset.dirtyLiveOption')}</span>
                          </div>
                        ) : null}
                        {presets.map((preset) => {
                          const active = isPresetActive(preset)
                          const pending = preset.isPending === true
                          return (
                            <button
                              key={preset.id}
                              className={`overlay-preset-chip${pending ? ' is-pending' : active ? ' is-active' : ''}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => requestApplyPreset(preset)}
                              title={pending ? t('overlay.presetPendingReloadTooltip', { name: preset.name }) : active ? t('overlay.presetCurrentlyActiveTooltip') : t('overlay.presetClickToApplyTooltip', { name: preset.name })}
                            >
                              <span className="preset-dot" />
                              <span className="preset-chip-name" style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                                <ScrollTitle text={(preset.id === '__default__' || preset.name === '默认' || preset.name === '默认 (初始)') ? t('preset.defaultPreset') : preset.name} />
                              </span>
                            </button>
                          )
                        })}
                      </>
                    )}
                  </div>
                </div>
              ) : null}

              {/* 2. 游戏内热键（无内容直接隐藏；最多约 8 行内滚动，点击不回顶） */}
              {hasHotkeys ? (
                <div className="overlay-section">
                  <div className="overlay-section-head">
                    <span className="overlay-section-title">{t('overlay.ingameHotkeysTitle')}</span>
                  </div>
                  <div className="hotkey-grid is-bounded">
                    {details.hotkeys.map((hotkey, index) => {
                      const isPassive = Boolean(hotkey.hintKind)
                      const badge =
                        hotkey.hintKind === 'mouse'
                          ? t('mod.hotkeyMouseBadge')
                          : hotkey.hintKind
                            ? t('mod.hotkeyHoldBadge')
                            : null
                      const tip =
                        hotkey.hintKind === 'mouse'
                          ? `${hotkey.section} · ${t('mod.hotkeyMouseTip')}`
                          : hotkey.hintKind === 'modifier-hold'
                            ? `${hotkey.section} · ${t('mod.hotkeyModifierHoldTip')}`
                            : hotkey.hintKind === 'hold'
                              ? `${hotkey.section} · ${t('mod.hotkeyHoldTip')}`
                              : t('overlay.clickToSendHotkeyTooltip', { section: hotkey.section })
                      return (
                        <button
                          key={`${hotkey.section}-${hotkey.key}-${index}`}
                          type="button"
                          className={`hotkey-pill${isPassive ? ' is-passive' : ''}`}
                          disabled={isPassive}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            if (!isPassive) void send(hotkey.key)
                          }}
                          title={tip}
                        >
                          <div className="hotkey-pill-left">
                            <kbd>{hotkey.key}</kbd>
                            {badge ? <em className="hotkey-hint-badge">{badge}</em> : null}
                          </div>
                          <span>{hotkey.section}</span>
                        </button>
                      )
                    })}
                  </div>
                  {details.hotkeys.some((hotkey) => Boolean(hotkey.hintKind)) ? (
                    <div className="muted small" style={{ marginTop: '6px' }}>
                      {t('mod.hotkeyPassiveNote')}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* 3. Mod 元信息（无内容直接隐藏；最多约 3 行内滚动） */}
              {hasMeta ? (
                <div className="overlay-section">
                  <div className="overlay-section-head">
                    <span className="overlay-section-title">{t('mod.modMetaTitle')}</span>
                  </div>
                  <div className="detail-meta-list is-overlay-bounded">
                    {details.modMeta!.author ? (
                      <div className="detail-meta-row">
                        <span className="muted">{t('mod.metaAuthor')}</span>
                        <span className="detail-meta-value">{details.modMeta!.author}</span>
                      </div>
                    ) : null}
                    {details.modMeta!.version ? (
                      <div className="detail-meta-row">
                        <span className="muted">{t('mod.metaVersion')}</span>
                        <code className="detail-meta-value">{details.modMeta!.version}</code>
                      </div>
                    ) : null}
                    {details.modMeta!.supportLink ? (
                      <div className="detail-meta-row">
                        <span className="muted">{t('mod.metaSupportLink')}</span>
                        <button
                          type="button"
                          className="loader-get-link detail-meta-link"
                          title={details.modMeta!.supportLink}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void window.moddeck.openExternalUrl(details.modMeta!.supportLink!)}
                        >
                          <span className="detail-meta-link-text">
                            {details.modMeta!.supportLink}
                          </span>
                          <Icon name="external" size={11} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* 4. 随包说明文档（XXMI 与 UE Pak 均支持，置底；最多约 3 行内滚动） */}
              {hasDocs ? (
                <div className="overlay-section">
                  <div className="overlay-section-head">
                    <span className="overlay-section-title">{t('overlay.ueDetailDocsTitle')}</span>
                  </div>
                  <div className="detail-ini is-overlay-bounded">
                    {details.docFiles!.slice(0, 100).map((file) => (
                      <div
                        key={file}
                        className="detail-file-row clickable-ini-chip"
                        title={t('mod.openDocPreviewTip', { file })}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (docLoading || !gameId) return
                          setDocLoading(true)
                          void window.moddeck
                            .readModDocFile(
                              gameId,
                              details.characterFolder,
                              details.folderName,
                              file
                            )
                            .then((res) => {
                              if (!res.ok) {
                                setError(res.error || t('common.operationFailed'))
                                return
                              }
                              setDocPreview({
                                fileName: res.fileName,
                                content: res.content,
                                truncated: res.truncated
                              })
                            })
                            .catch((err) => setError(errorMessage(err)))
                            .finally(() => setDocLoading(false))
                        }}
                      >
                        <ScrollTitle text={file} className="detail-file-scroll" />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )
        })()}
      </div>

      {sent ? <div className="overlay-detail-toast">{sent}</div> : null}

      {docPreview ? (
        <Modal
          title={t('mod.docPreviewTitle', { file: docPreview.fileName })}
          onClose={() => setDocPreview(null)}
          width={310}
          footer={
            <>
              <button
                type="button"
                className="btn ghost small-btn"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(docPreview.content)
                    .then(() => setSent(t('mod.docCopied')))
                    .catch(() => setError(t('common.operationFailed')))
                }}
              >
                {t('mod.docCopyBtn')}
              </button>
              <div className="grow" />
              <button
                type="button"
                className="btn primary small-btn"
                onClick={() => setDocPreview(null)}
              >
                {t('common.close')}
              </button>
            </>
          }
        >
          <div className="doc-preview-wrap">
            {docPreview.truncated ? (
              <div className="muted small" style={{ marginBottom: '6px' }}>
                {t('mod.docTruncatedHint')}
              </div>
            ) : null}
            <pre className="doc-preview-body" style={{ maxHeight: '220px', fontSize: '11.5px' }}>
              {docPreview.content}
            </pre>
          </div>
        </Modal>
      ) : null}

      {confirmPreset ? (
        <Modal
          title={t('preset.dirtyConfirmTitle')}
          onClose={() => setConfirmPreset(null)}
          width={290}
          footer={
            <>
              <button className="btn ghost small-btn" onClick={() => setConfirmPreset(null)}>{t('common.cancel')}</button>
              <button
                className="btn primary small-btn"
                onClick={() => void handleApplyPreset(confirmPreset)}
              >{t('preset.dirtyConfirmProceed')}</button>
            </>
          }
        >
          <div className="danger-confirm-dialog" style={{ fontSize: '13px' }}>
            <p>{t('preset.dirtyConfirmDesc1')}</p>
            <p className="muted small">{t('preset.dirtyConfirmDesc2', { name: confirmPreset.name })}</p>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
