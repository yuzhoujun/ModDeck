import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type {
  AppInfo,
  ConfigBundleInspection,
  CoverPackCommitItem,
  CoverPackPreviewResult,
  EnvironmentCheck,
  GameDef,
  InstallModeInfo,
  ModEngine,
  RosterSyncStatus,
  Settings,
  SettingsPatch,
  StorageOverview,
  UpdateCheckResult
} from '../../../shared/types'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { CoverPackImportModal } from '../components/CoverPackImportModal'
import { ReleaseNotesView } from '../components/ReleaseNotesView'
import type { IconName } from '../components/Icon'
import { errorMessage, formatBytes } from '../utils'
import { useI18n, getLocaleGameName, getLocaleGameShortName } from '../i18n'
import { getEffectiveGameEngine, getEffectiveLoaderLabel } from '../../../shared/types'

type SettingsTab = 'general' | 'games' | 'engines' | 'import' | 'storage' | 'about'
type EngineSubTab = 'xxmi' | 'ue-pak'

export function SettingsView({
  games,
  settings,
  initialTab = 'general',
  initialUpdateCheck = null,
  onSave,
  onNotify,
  onAddCustomGame,
  onEditCustomGame,
  onDeleteCustomGame
}: {
  games: GameDef[]
  settings: Settings
  initialTab?: SettingsTab
  initialUpdateCheck?: UpdateCheckResult | null
  onSave: (patch: SettingsPatch) => Promise<void>
  onNotify: (text: string, kind?: 'ok' | 'err' | 'info') => void
  onAddCustomGame?: () => void
  onEditCustomGame?: (game: GameDef) => void
  onDeleteCustomGame?: (gameId: string) => Promise<void>
}) {
  const { t, setLocale, effectiveLocale, availableLocales } = useI18n()
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const [engineSubTab, setEngineSubTab] = useState<EngineSubTab>('xxmi')
  const [missingLoaders, setMissingLoaders] = useState<string[]>([])
  const [presetGamesOpen, setPresetGamesOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('moddeck.settings.presetGamesOpen')
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })
  const [customGamesOpen, setCustomGamesOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('moddeck.settings.customGamesOpen')
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })

  function togglePresetGames() {
    setPresetGamesOpen((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('moddeck.settings.presetGamesOpen', next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  function toggleCustomGames() {
    setCustomGamesOpen((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('moddeck.settings.customGamesOpen', next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }
  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [draft, setDraft] = useState<Settings>(settings)
  const [hotkeyDraft, setHotkeyDraft] = useState(settings.ui.overlayHotkey)
  const [, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [hotkeyMessage, setHotkeyMessage] = useState<string | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [envResults, setEnvResults] = useState<EnvironmentCheck[]>([])
  const [envChecking, setEnvChecking] = useState(false)
  const [rosterStatus, setRosterStatus] = useState<RosterSyncStatus | null>(null)

  const [rosterSyncing, setRosterSyncing] = useState(false)
  const [autoDetecting, setAutoDetecting] = useState(false)
  const [showF10WarningModal, setShowF10WarningModal] = useState(false)
  const [showDisablePresetReloadModal, setShowDisablePresetReloadModal] = useState<"modPreset" | "rosterPreset" | null>(null)
  const [newIgnoreRule, setNewIgnoreRule] = useState('')
  const [newIgnoredModDir, setNewIgnoredModDir] = useState('')
  const [clearingCacheGameId, setClearingCacheGameId] = useState<string | null>(null)
  const [togglingCacheGameId, setTogglingCacheGameId] = useState<string | null>(null)
  const [togglingExcludeGameId, setTogglingExcludeGameId] = useState<string | null>(null)
  const [savingIntervalGameId, setSavingIntervalGameId] = useState<string | null>(null)
  const [syncingIntervalAll, setSyncingIntervalAll] = useState(false)
  const [storageOverview, setStorageOverview] = useState<StorageOverview | null>(null)
  const [storageLoading, setStorageLoading] = useState(false)
  const [bundleInspect, setBundleInspect] = useState<ConfigBundleInspection | null>(null)
  const [preserveExistingPaths, setPreserveExistingPaths] = useState(true)
  const [bundleBusy, setBundleBusy] = useState(false)
  const [coverPackBusy, setCoverPackBusy] = useState(false)
  const [coverPackPreview, setCoverPackPreview] = useState<CoverPackPreviewResult | null>(null)
  const [restoringBackupId, setRestoringBackupId] = useState<string | null>(null)
  const [pruningBackups, setPruningBackups] = useState(false)
  const [installMode, setInstallMode] = useState<InstallModeInfo | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(initialUpdateCheck)
  const [installingUpdate, setInstallingUpdate] = useState(false)

  useEffect(() => {
    if (initialUpdateCheck) {
      setUpdateResult((current) => current ?? initialUpdateCheck)
    }
  }, [initialUpdateCheck])

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [showBenchmarkModal, setShowBenchmarkModal] = useState(false)
  const [benchmarkStatus, setBenchmarkStatus] = useState<'idle' | 'running' | 'finished'>('idle')
  const [benchmarkElapsed, setBenchmarkElapsed] = useState(0)
  const benchmarkTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const benchmarkStartRef = useRef<number>(0)

  useEffect(() => {
    setDraft(settings)
    setHotkeyDraft(settings.ui.overlayHotkey)
  }, [settings])

  useEffect(() => {
    if (initialTab) setTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    window.moddeck
      .appInfo()
      .then(setInfo)
      .catch(() => undefined)
    window.moddeck
      .getRosterStatus()
      .then(setRosterStatus)
      .catch(() => undefined)
    window.moddeck
      .getInstallMode()
      .then(setInstallMode)
      .catch(() => undefined)
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current)
    }
  }, [])

  async function persistPatch(patch: SettingsPatch, debounced = false) {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }

    const execute = async () => {
      setSaveStatus('saving')
      try {
        await onSave(patch)
        setSaveStatus('saved')
        if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current)
        savedBadgeTimerRef.current = setTimeout(() => setSaveStatus('idle'), 2400)
      } catch (error) {
        setSaveStatus('idle')
        onNotify(errorMessage(error), 'err')
      }
    }

    if (debounced) {
      setSaveStatus('saving')
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        void execute()
      }, 400)
    } else {
      await execute()
    }
  }

  async function handleSyncRoster() {
    setRosterSyncing(true)
    try {
      const res = await window.moddeck.syncRemoteRoster(draft.import.rosterRemoteUrl)
      if (res.ok) {
        if (res.status) setRosterStatus(res.status)
        if ((res.createdFoldersCount ?? 0) > 0) {
          onNotify(t('settings.notify.rosterUpdatedWithFolders', { count: res.addedOrUpdated ?? 0, created: res.createdFoldersCount ?? 0 }))
        } else {
          onNotify(t('settings.notify.rosterUpdated', { count: res.addedOrUpdated ?? 0 }))
        }
      } else {
        onNotify(res.error || t('settings.notify.rosterFailed'), 'err')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setRosterSyncing(false)
    }
  }

  function updateXxmiRoot(value: string, debounced = false) {
    setDraft((current) => ({ ...current, xxmiRoot: value }))
    void persistPatch({ xxmiRoot: value }, debounced)
  }

  function updateAuroraRoot(value: string, debounced = false) {
    setDraft((current) => ({ ...current, auroraRoot: value }))
    void persistPatch({ auroraRoot: value }, debounced)
  }

  async function handlePickXxmiRoot() {
    try {
      const res = await window.moddeck.pickXxmiRoot()
      if (res.settings) setDraft(res.settings)
      if (res.missingLoaders) setMissingLoaders(res.missingLoaders)
      if (res.ok) {
        void refreshEnvironment()
        onNotify(
          res.detectedGames.length > 0
            ? t('settings.notify.xxmiSyncedWithGames', { count: res.detectedGames.length })
            : t('settings.notify.xxmiRootSaved')
        )
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    }
  }

  async function handlePickAuroraRoot() {
    try {
      const res = await window.moddeck.pickAuroraRoot()
      if (res.settings) setDraft(res.settings)
      if (res.missingLoaders) setMissingLoaders(res.missingLoaders)
      if (res.ok) {
        void refreshEnvironment()
        onNotify(
          res.detectedGames.length > 0
            ? t('settings.notify.auroraSyncedWithGames', { count: res.detectedGames.length })
            : t('settings.notify.auroraRootSaved')
        )
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    }
  }

  async function handleAutoDetectPaths() {
    setAutoDetecting(true)
    try {
      const res = await window.moddeck.autoDetectPaths()
      if (res.settings) setDraft(res.settings)
      setMissingLoaders(res.missingLoaders ?? [])
      if (res.ok) {
        void refreshEnvironment()
        const names = res.detectedGames
          .map((gid) => {
            const g = games.find((item) => item.id === gid)
            return g ? getLocaleGameShortName(g, effectiveLocale) : gid
          })
          .join(' / ')
        const loaders = [
          res.xxmiRoot ? 'XXMI' : null,
          res.auroraRoot ? 'Aurora' : null
        ]
          .filter(Boolean)
          .join(' / ')
        onNotify(
          names
            ? t('settings.notify.autoDetectSuccessGames', { games: names })
            : loaders
              ? t('settings.notify.autoDetectSuccessLoaders', { loaders })
              : t('settings.notify.autoDetectSuccessXxmi')
        )
      } else {
        onNotify(res.error || t('settings.notify.autoDetectNone'), 'info')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setAutoDetecting(false)
    }
  }

  async function refreshEnvironment() {
    setEnvChecking(true)
    try {
      setEnvResults(await window.moddeck.checkEnvironment())
    } catch {
      setEnvResults([])
    } finally {
      setEnvChecking(false)
    }
  }

  useEffect(() => {
    if (settings.ui.envCheckEnabled) void refreshEnvironment()
  }, [settings.ui.envCheckEnabled])

  function updateUi(patch: Partial<Settings['ui']>, debounced = false) {
    setDraft((current) => ({ ...current, ui: { ...current.ui, ...patch } }))
    void persistPatch({ ui: patch }, debounced)
  }

  function updateImport(patch: Partial<Settings['import']>, debounced = false) {
    setDraft((current) => ({ ...current, import: { ...current.import, ...patch } }))
    void persistPatch({ import: patch }, debounced)
  }

  function updateGame(
    gameId: string,
    patch: Partial<Settings['games'][string]>,
    debounced = false
  ) {
    setDraft((current) => {
      const nextGame = { ...current.games[gameId], ...patch }
      void persistPatch({ games: { [gameId]: nextGame } }, debounced)
      return {
        ...current,
        games: {
          ...current.games,
          [gameId]: nextGame
        }
      }
    })
  }

  async function pickInto(
    gameId: string,
    field: 'modsPath' | 'gamePath' | 'loaderPath',
    picker: () => Promise<string | null>
  ) {
    const picked = await picker()
    if (picked) updateGame(gameId, { [field]: picked }, false)
  }

  function formatCapturedKey(event: KeyboardEvent<HTMLInputElement>): string | null {
    event.preventDefault()
    if (event.key === 'Escape') return null
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null

    const parts: string[] = []
    if (event.ctrlKey) parts.push('Control')
    if (event.altKey) parts.push('Alt')
    if (event.shiftKey) parts.push('Shift')
    if (event.metaKey) parts.push('Super')

    let key = event.key
    if (key === ' ') key = 'Space'
    else if (key.length === 1) key = key.toUpperCase()
    parts.push(key)
    return parts.join('+')
  }

  function captureHotkey(event: KeyboardEvent<HTMLInputElement>) {
    const combo = formatCapturedKey(event)
    if (!combo) return
    setHotkeyDraft(combo)
    void applyHotkey(combo)
  }

  async function applyHotkey(value: string) {
    setHotkeyMessage(null)
    try {
      const result = await window.moddeck.setOverlayHotkey(value)
      if (!result.ok) {
        setHotkeyMessage(result.error || t('settings.notify.hotkeyFailed'))
        return
      }
      const nextVal = result.hotkey ?? value
      setHotkeyDraft(nextVal)
      await persistPatch({ ui: { overlayHotkey: nextVal } }, false)
      setHotkeyMessage(nextVal ? t('settings.notify.hotkeySaved', { hotkey: nextVal }) : t('settings.notify.hotkeyDisabled'))
    } catch (error) {
      setHotkeyMessage(errorMessage(error))
    }
  }

  useEffect(() => {
    if (tab === 'engines' && !envChecking) {
      void refreshEnvironment()
    } else if (tab === 'storage' && !storageOverview && !storageLoading) {
      void refreshStorageOverview()
    }
  }, [tab])

  async function refreshStorageOverview() {
    setStorageLoading(true)
    try {
      const overview = await window.moddeck.getStorageOverview()
      setStorageOverview(overview)
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setStorageLoading(false)
    }
  }

  async function handleClearShaderCache(gameId: string) {
    setClearingCacheGameId(gameId)
    try {
      const res = await window.moddeck.clearShaderCache(gameId)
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
        await refreshEnvironment()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setClearingCacheGameId(null)
    }
  }

  async function handleSetCacheShaders(gameId: string, enabled: boolean) {
    setTogglingCacheGameId(gameId)
    try {
      const res = await window.moddeck.setCacheShaders(gameId, enabled)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
      } else {
        onNotify(
          enabled
            ? t('settings.environment.cacheShadersEnabled')
            : t('settings.environment.cacheShadersDisabled'),
          'ok'
        )
        await refreshEnvironment()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setTogglingCacheGameId(null)
    }
  }

  async function handleSetExcludeDisabledRule(gameId: string, enabled: boolean) {
    setTogglingExcludeGameId(gameId)
    try {
      const res = await window.moddeck.setExcludeDisabledRule(gameId, enabled)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
      } else {
        onNotify(
          enabled
            ? t('settings.environment.excludeRuleEnabled')
            : t('settings.environment.excludeRuleDisabled'),
          enabled ? 'ok' : 'info'
        )
        await refreshEnvironment()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setTogglingExcludeGameId(null)
    }
  }

  async function handleSetAutoSaveInterval(gameId: string, interval: number) {
    setSavingIntervalGameId(gameId)
    try {
      const res = await window.moddeck.setD3dxAutoSaveInterval(gameId, interval)
      if (!res.ok) {
        onNotify(res.error || t('settings.notify.d3dxSaveFailed'), 'err')
      } else {
        setSaveStatus('saved')
        if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current)
        savedBadgeTimerRef.current = setTimeout(() => setSaveStatus('idle'), 2000)
        await refreshEnvironment()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setSavingIntervalGameId(null)
    }
  }

  async function handleSyncAutoSaveIntervalAll(interval: number) {
    setSyncingIntervalAll(true)
    try {
      const res = await window.moddeck.setD3dxAutoSaveIntervalAll(interval)
      if (!res.ok) {
        onNotify(res.error || t('settings.notify.d3dxSaveFailed'), 'err')
      } else {
        onNotify(
          t('settings.environment.syncAllSuccess', { count: res.updatedCount }),
          'ok'
        )
        await refreshEnvironment()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setSyncingIntervalAll(false)
    }
  }

  const detectedReloadEntries = games
    .filter((g) => Boolean(draft.games[g.id]?.modsPath?.trim()))
    .map((g) => {
      const env = envResults.find((item) => item.gameId === g.id)
      const display = env?.reloadConfigDisplay?.trim()
      if (!display) return null
      return {
        gameId: g.id,
        shortName: getLocaleGameShortName(g, effectiveLocale),
        display,
        raw: env?.reloadConfigKey || display
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))

  const distinctReloadDisplays = Array.from(new Set(detectedReloadEntries.map((e) => e.display)))
  const hasReloadMismatch = distinctReloadDisplays.length > 1
  const reloadMismatchSummary = detectedReloadEntries
    .map((e) => `${e.shortName} (${e.display})`)
    .join(' · ')
  const activeReloadEnv = envResults.find(
    (item) =>
      item.gameId === (draft.activeGameId || settings.activeGameId) &&
      (!item.engine || item.engine === 'xxmi')
  )
  const activeReloadDisplay =
    activeReloadEnv?.reloadConfigDisplay || distinctReloadDisplays[0] || 'F10'
  const iniConfiguredCount = envResults.filter(
    (item) =>
      (!item.engine || item.engine === 'xxmi') &&
      (item.status === 'ok' || item.status === 'missing-line')
  ).length

  function addIgnoredModDirFromInput() {
    const tokens = newIgnoredModDir
      .split(/[,，;\n\r]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '.' && s !== '..' && !s.includes('/') && !s.includes('\\'))
    if (tokens.length === 0) return
    const current = draft.ui.ignoredModDirs ?? []
    const existingLower = new Set(current.map((x) => x.toLowerCase()))
    const added = tokens.filter((tk) => !existingLower.has(tk.toLowerCase()))
    if (added.length > 0) {
      updateUi({ ignoredModDirs: [...current, ...added] })
    }
    setNewIgnoredModDir('')
  }

  async function handleCheckUpdate() {
    setCheckingUpdate(true)
    try {
      const res = await window.moddeck.checkAppUpdate(
        draft.ui.updateMirrorMode || 'direct',
        draft.ui.updateCustomMirror || '',
        draft.ui.includePrereleases === true
      )
      setUpdateResult(res)
      if (!res.ok && res.error) {
        onNotify(res.error, 'err')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setCheckingUpdate(false)
    }
  }

  async function handleInstallUpdate() {
    if (!updateResult?.ok) return
    const targetUrl = updateResult.mirroredAssetUrl || updateResult.assetUrl
    const assetName = updateResult.assetName
    if (!targetUrl || !assetName) return
    setInstallingUpdate(true)
    try {
      const res = await window.moddeck.installAppUpdate(
        targetUrl,
        assetName,
        updateResult.assetSize
      )
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
      } else if (res.message) {
        onNotify(res.message, 'ok')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setInstallingUpdate(false)
    }
  }

  async function handleExportBundle() {
    setBundleBusy(true)
    try {
      const res = await window.moddeck.exportConfigBundle()
      if (res.ok && res.filePath) {
        onNotify(t('settings.storage.bundleExportSuccess', { path: res.filePath }), 'ok')
      } else if (res.error) {
        onNotify(res.error, 'err')
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setBundleBusy(false)
    }
  }

  async function handlePickImportBundle() {
    setBundleBusy(true)
    try {
      const res = await window.moddeck.inspectConfigBundle()
      if (!res.ok) {
        if (res.error) onNotify(res.error, 'err')
        return
      }
      setPreserveExistingPaths(true)
      setBundleInspect(res)
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setBundleBusy(false)
    }
  }

  async function handleImportCoverPack() {
    setCoverPackBusy(true)
    try {
      const res = await window.moddeck.previewCoverPack(undefined)
      if (!res.ok) {
        if (res.error) onNotify(res.error, 'err')
        return
      }
      if (res.items.length === 0) {
        const skippedGames = res.skippedUnconfiguredGames ?? []
        const skippedNames = skippedGames
          .map((gid) => {
            const g = games.find((item) => item.id === gid)
            return g ? getLocaleGameShortName(g, effectiveLocale) : gid
          })
          .join(effectiveLocale === 'zh-CN' ? '、' : ', ')
        const emptyMsg = t('settings.storage.coverPackEmpty')
        onNotify(
          skippedGames.length > 0
            ? `${emptyMsg}${t('settings.storage.coverPackSkippedUnconfigured', { games: skippedNames })}`
            : emptyMsg,
          'info'
        )
        return
      }
      setCoverPackPreview(res)
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setCoverPackBusy(false)
    }
  }

  async function handleConfirmCoverPack(selections: CoverPackCommitItem[]) {
    if (!coverPackPreview) return
    setCoverPackBusy(true)
    try {
      const res = await window.moddeck.commitCoverPack(coverPackPreview.zipPath, selections)
      if (!res.ok) {
        if (res.error) onNotify(res.error, 'err')
        return
      }
      const skippedGames = coverPackPreview.skippedUnconfiguredGames ?? []
      const baseMsg = t('settings.storage.coverPackSuccess', {
        matched: res.matchedCount,
        skipped: coverPackPreview.items.length - res.matchedCount,
        unmatched: coverPackPreview.unmatchedCount
      })
      const skippedNames = skippedGames
        .map((gid) => {
          const g = games.find((item) => item.id === gid)
          return g ? getLocaleGameShortName(g, effectiveLocale) : gid
        })
        .join(effectiveLocale === 'zh-CN' ? '、' : ', ')
      const fullMsg =
        skippedGames.length > 0
          ? `${baseMsg}${t('settings.storage.coverPackSkippedUnconfigured', { games: skippedNames })}`
          : baseMsg
      setCoverPackPreview(null)
      onNotify(fullMsg, res.matchedCount > 0 ? 'ok' : 'info')
      if (storageOverview) {
        await refreshStorageOverview()
      }
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setCoverPackBusy(false)
    }
  }

  async function handleConfirmImportBundle() {
    if (!bundleInspect?.filePath) return
    setBundleBusy(true)
    try {
      const res = await window.moddeck.importConfigBundle(bundleInspect.filePath, {
        preserveExistingPaths
      })
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
        return
      }
      setBundleInspect(null)
      onNotify(t('settings.storage.bundleImportSuccess'), 'ok')
      await refreshStorageOverview()
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setBundleBusy(false)
    }
  }

  async function handleRestoreBackup(backupId: string) {
    setRestoringBackupId(backupId)
    try {
      const res = await window.moddeck.restoreModBackup(backupId)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
        return
      }
      onNotify(t('settings.storage.restoreSuccess'), 'ok')
      await refreshStorageOverview()
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setRestoringBackupId(null)
    }
  }

  async function handleDeleteBackup(backupId: string) {
    try {
      const res = await window.moddeck.deleteModBackup(backupId)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
        return
      }
      onNotify(t('settings.storage.deleteBackupSuccess'), 'ok')
      await refreshStorageOverview()
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    }
  }

  async function handlePruneBackups(days: number) {
    setPruningBackups(true)
    try {
      const res = await window.moddeck.pruneModBackups(days)
      if (!res.ok) {
        onNotify(res.error || t('common.operationFailed'), 'err')
        return
      }
      onNotify(
        t('settings.storage.pruneSuccess', {
          count: res.deletedCount ?? 0,
          size: formatBytes(res.freedBytes ?? 0)
        }),
        'ok'
      )
      await refreshStorageOverview()
    } catch (error) {
      onNotify(errorMessage(error), 'err')
    } finally {
      setPruningBackups(false)
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: IconName }> = [
    { id: 'general', label: t('settings.tabGeneral'), icon: 'settings' },
    { id: 'games', label: t('settings.tabGames'), icon: 'folder' },
    { id: 'engines', label: t('settings.tabEngines'), icon: 'sliders' },
    { id: 'import', label: t('settings.tabImport'), icon: 'download' },
    { id: 'storage', label: t('settings.tabStorage'), icon: 'upload' },
    { id: 'about', label: t('settings.tabAbout'), icon: 'info' }
  ]

  const xxmiGames = games.filter(
    (g) => !g.supportedEngines?.length || g.supportedEngines.includes('xxmi')
  )
  const ueGames = games.filter((g) => g.supportedEngines?.includes('ue-pak'))
  const presetGames = games.filter((g) => !g.isCustom)
  const customGames = games.filter((g) => g.isCustom)
  const xxmiReadyPath =
    (draft.xxmiRoot ?? '').trim() ||
    envResults.find((e) => (!e.engine || e.engine === 'xxmi') && Boolean(e.root))?.root ||
    ''
  const xxmiReady = Boolean(xxmiReadyPath)
  const detectedAuroraExe =
    envResults.find((e) => e.engine === 'ue-pak' && e.auroraExe)?.auroraExe ||
    draft.auroraRoot ||
    ''

  function renderGameCard(game: GameDef) {
    const value = draft.games[game.id]
    const isHidden = (draft.hiddenGameIds ?? []).includes(game.id)
    const activeEngine = getEffectiveGameEngine(game, value)
    const loaderLabel = getEffectiveLoaderLabel(game, activeEngine)
    const isUePak = activeEngine === 'ue-pak'
    const multiEngine = (game.supportedEngines?.length ?? 1) > 1
    return (
      <div className="game-setting" key={game.id}>
        <div className="game-setting-head">
          <span className="dot" style={{ background: game.accent }} />
          <strong>{getLocaleGameName(game, effectiveLocale)}</strong>
          {game.isCustom ? (
            <span className="game-badge-custom" title={t('customGame.customBadge')}>
              {t('customGame.customTag')}
            </span>
          ) : null}
          <span className="muted">({loaderLabel})</span>

          <div className="grow" />

          {multiEngine ? (
            <select
              className="game-engine-select"
              value={activeEngine}
              title={t('engine.modeHint')}
              onChange={(event) => {
                const nextEngine = (event.target.value === 'ue-pak' ? 'ue-pak' : 'xxmi') as ModEngine
                if (nextEngine !== activeEngine) {
                  updateGame(game.id, { engine: nextEngine }, false)
                }
              }}
            >
              <option value="xxmi">{t('engine.xxmiShort')}</option>
              <option value="ue-pak">{t('engine.uePakShort')}</option>
            </select>
          ) : null}

          <button
            type="button"
            className="icon-btn"
            style={isHidden ? { opacity: 0.5 } : undefined}
            title={isHidden ? t('settings.games.showInSidebar') : t('settings.games.hideInSidebar')}
            onClick={async () => {
              const currentHidden = draft.hiddenGameIds ?? []
              const nextHidden = isHidden
                ? currentHidden.filter((id) => id !== game.id)
                : [...currentHidden, game.id]
              setDraft((prev) => ({ ...prev, hiddenGameIds: nextHidden }))
              await window.moddeck.toggleGameVisibility(game.id)
            }}
          >
            <Icon name={isHidden ? 'eyeOff' : 'eye'} size={15} />
          </button>

          {game.isCustom && onEditCustomGame ? (
            <button
              type="button"
              className="icon-btn"
              title={t('settings.games.editCustomGame')}
              onClick={() => onEditCustomGame(game)}
            >
              <Icon name="edit" size={14} />
            </button>
          ) : null}

          {game.isCustom && onDeleteCustomGame ? (
            <button
              type="button"
              className="icon-btn danger-hover"
              title={t('settings.games.deleteCustomGame')}
              onClick={async () => {
                const confirmed = window.confirm(
                  t('customGame.confirmDelete', { name: game.name })
                )
                if (!confirmed) return
                try {
                  await onDeleteCustomGame(game.id)
                } catch (err) {
                  onNotify(errorMessage(err), 'err')
                }
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          ) : null}
        </div>

        <label className="field">
          <span>{t('settings.games.modsPathLabel', { loader: loaderLabel })}</span>
          <div className="field-row">
            <input
              className="input"
              value={value?.modsPath ?? ''}
              placeholder={
                isUePak
                  ? t('engine.ueModsPlaceholder')
                  : t('settings.games.modsPlaceholder', { loader: loaderLabel })
              }
              onChange={(event) =>
                updateGame(game.id, { modsPath: event.target.value }, true)
              }
            />
            <button
              className="icon-btn"
              title={t('settings.games.pickFolderTooltip')}
              onClick={() =>
                pickInto(game.id, 'modsPath', () => window.moddeck.pickModsFolder())
              }
            >
              <Icon name="folder" size={17} />
            </button>
          </div>
        </label>

        {game.isCustom ? (
          <label className="field">
            <span>{t('customGame.loaderPathLabel')}</span>
            <div className="field-row">
              <input
                className="input"
                value={value?.loaderPath ?? ''}
                placeholder={t('customGame.loaderPathPlaceholder')}
                onChange={(event) =>
                  updateGame(game.id, { loaderPath: event.target.value }, true)
                }
              />
              <button
                className="icon-btn"
                title={t('engine.pickLoaderTooltip')}
                onClick={() =>
                  pickInto(game.id, 'loaderPath', () => window.moddeck.pickLoader())
                }
              >
                <Icon name="folder" size={17} />
              </button>
            </div>
          </label>
        ) : null}

        <label className="field">
          <span>{t('settings.games.gamePathLabel')}</span>
          <div className="field-row">
            <input
              className="input"
              value={value?.gamePath ?? ''}
              placeholder={t('settings.games.gamePathPlaceholder', { exe: game.exeHint || 'Game.exe' })}
              onChange={(event) =>
                updateGame(game.id, { gamePath: event.target.value }, true)
              }
            />
            <button
              className="icon-btn"
              title={t('settings.games.pickGameTooltip')}
              onClick={() =>
                pickInto(game.id, 'gamePath', () => window.moddeck.pickGameExe())
              }
            >
              <Icon name="folder" size={17} />
            </button>
          </div>
        </label>

        <label className="field">
          <span>{t('settings.games.launchArgsLabel')}</span>
          <input
            className="input"
            value={value?.launchArgs ?? ''}
            placeholder={t('settings.games.argsPlaceholder')}
            onChange={(event) =>
              updateGame(game.id, { launchArgs: event.target.value }, true)
            }
          />
        </label>
      </div>
    )
  }

  return (
    <div className="view">
      <header className="settings-view-head">
        <h1>{t('settings.title')}</h1>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-nav-item${tab === item.id ? ' active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="settings-content">

      {tab === 'general' ? (
        <>
          <section className="setting-row-card">
            <div className="setting-row-info">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(59, 130, 246, 0.12)',
                  color: '#60a5fa',
                  borderColor: 'rgba(59, 130, 246, 0.25)'
                }}
              >
                <Icon name="settings" size={18} />
              </div>
              <div className="setting-row-text">
                <h3>{t('settings.general.languageTitle')}</h3>
              </div>
            </div>
            <div className="setting-row-action" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <select
                className="select"
                style={{ flex: 1, minWidth: 0 }}
                value={draft.ui.language || 'auto'}
                onChange={(event) => {
                  const val = event.target.value
                  setLocale(val)
                  updateUi({ language: val })
                }}
              >
                <option value="auto">{t('settings.general.languageAuto')}</option>
                <option value="zh-CN">简体中文 (zh-CN)</option>
                <option value="en-US">English (en-US)</option>
                {availableLocales.filter((l) => l !== 'zh-CN' && l !== 'en-US').map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
              <button
                type="button"
                className="icon-btn"
                title={t('settings.general.openLanguagesFolderTip')}
                onClick={() => void window.moddeck.openPath('languages')}
                style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '6px', flexShrink: 0 }}
              >
                <Icon name="folder" size={16} />
              </button>
            </div>
          </section>

          <section className="setting-row-card">
            <div className="setting-row-info">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(168, 85, 247, 0.12)',
                  color: '#c084fc',
                  borderColor: 'rgba(168, 85, 247, 0.25)'
                }}
              >
                <Icon name="close" size={18} />
              </div>
              <div className="setting-row-text">
                <h3>{t('settings.general.closeBehaviorTitle')}</h3>
              </div>
            </div>
            <div className="setting-row-action">
              <select
                className="select"
                style={{ width: '100%' }}
                value={draft.ui.closeBehavior}
                onChange={(event) =>
                  updateUi({
                    closeBehavior: event.target.value === 'minimize' ? 'minimize' : 'quit'
                  })
                }
              >
                <option value="quit">{t('settings.general.closeBehaviorQuit')}</option>
                <option value="minimize">{t('settings.general.closeBehaviorMinimize')}</option>
              </select>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'general' ? (
        <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-icon">
                <Icon name="sliders" size={18} />
              </div>
              <div>
                <h3>{t('settings.general.overlayTitle')}</h3>
              </div>
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.general.overlayHotkey')}</span>
                <span className="muted small">
                  {t('settings.general.overlayHotkeyDesc', { hotkey: settings.ui.overlayHotkey || (effectiveLocale === 'zh-CN' ? '未设置' : 'Not set') })}
                </span>
              </div>
              <div className="hotkey-row">
                <input
                  className="input hotkey-input"
                  value={hotkeyDraft}
                  placeholder={t('settings.general.overlayHotkeyPlaceholder')}
                  readOnly
                  onKeyDown={captureHotkey}
                  onFocus={(event) => event.target.select()}
                />
                <button className="btn ghost" onClick={() => void applyHotkey('Alt+\\')}>
                  {t('common.reset')}
                </button>
                <button
                  className="btn ghost"
                  disabled={!hotkeyDraft}
                  onClick={() => void applyHotkey('')}
                >
                  {t('common.clear')}
                </button>
                <button className="btn ghost" onClick={() => window.moddeck.toggleOverlay()}>
                  {t('settings.general.testOverlay')}
                </button>
              </div>
              {hotkeyMessage ? <div className="hint" style={{ marginTop: '8px' }}>{hotkeyMessage}</div> : null}
            </div>

            <div className="setting-group-box">
              <label className="check-row-card">
                <input
                  type="checkbox"
                  checked={draft.ui.allowHotkeySend}
                  onChange={(event) => updateUi({ allowHotkeySend: event.target.checked })}
                />
                <div>
                  <div style={{ fontWeight: 600, color: '#f1f5f9' }}>{t('settings.general.allowHotkeySend')}</div>
                  <div className="muted small" style={{ marginTop: '2px' }}>
                    {t('settings.general.allowHotkeySendDesc')}
                  </div>
                </div>
              </label>
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.general.recentModCount')}</span>
                <span className="setting-val-badge">{draft.ui.recentModCount} {t('settings.general.itemsUnit')}</span>
              </div>
              <div className="setting-range-container">
                <input
                  type="range"
                  className="setting-range"
                  min="0"
                  max="15"
                  step="1"
                  value={draft.ui.recentModCount}
                  onChange={(event) => updateUi({ recentModCount: Number(event.target.value) }, true)}
                />
              </div>
              <div className="setting-group-desc">
                {t('settings.general.recentModCountDesc')}
              </div>
            </div>
          </section>


      ) : null}



      {tab === 'games' ? (
        <>
          <section className="settings-card">
            <div className="settings-card-head" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div className="row" style={{ gap: '12px', alignItems: 'center', minWidth: 0 }}>
                <div className="settings-card-icon" style={{ background: 'rgba(52, 211, 153, 0.12)', color: '#34d399', borderColor: 'rgba(52, 211, 153, 0.25)' }}>
                  <Icon name="folder" size={18} />
                </div>
                <div>
                  <h3>{t('settings.games.loadersCardTitle')}</h3>
                </div>
              </div>
              <div className="row" style={{ gap: '12px', alignItems: 'center', flexShrink: 0 }}>
                <label className="settings-subtabs-check">
                  <input
                    type="checkbox"
                    checked={draft.onlyShowConfiguredGames ?? false}
                    onChange={async (event) => {
                      const checked = event.target.checked
                      setDraft((prev) => ({ ...prev, onlyShowConfiguredGames: checked }))
                      await persistPatch({ onlyShowConfiguredGames: checked })
                    }}
                  />
                  <span>{t('settings.games.onlyShowConfiguredLabel')}</span>
                </label>
                <button
                  type="button"
                  className="btn primary small-btn"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  disabled={autoDetecting}
                  onClick={() => void handleAutoDetectPaths()}
                >
                  <Icon name="refresh" size={14} />
                  {autoDetecting ? t('settings.games.autoDetecting') : t('settings.games.autoDetectAllBtn')}
                </button>
              </div>
            </div>

            <div className="setting-group-box loader-inline-list" style={{ marginBottom: 0 }}>
            <div>
              <div className="loader-inline-row">
                <span className="loader-inline-label">{t('settings.games.xxmiPathShortLabel')}</span>
                <input
                  className="input"
                  value={draft.xxmiRoot ?? ''}
                  placeholder={t('settings.games.xxmiRootPlaceholder')}
                  onChange={(event) => updateXxmiRoot(event.target.value, true)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={t('settings.games.pickFolderTooltip')}
                  onClick={() => void handlePickXxmiRoot()}
                >
                  <Icon name="folder" size={17} />
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn loader-get-btn"
                  title={t('settings.engines.openXxmiLink')}
                  onClick={() =>
                    void window.moddeck.openExternalUrl('https://github.com/SpectrumQT/XXMI-Launcher/releases')
                  }
                >
                  <span>{t('settings.games.getLoaderBtn')}</span>
                  <Icon name="external" size={12} />
                </button>
              </div>
              {missingLoaders.includes('xxmi') && !(draft.xxmiRoot ?? '').trim() ? (
                <div className="loader-missing-tip">
                  <Icon name="info" size={13} />
                  <span>{t('settings.games.missingXxmiTip')}</span>
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    onClick={() =>
                      void window.moddeck.openExternalUrl('https://github.com/SpectrumQT/XXMI-Launcher/releases')
                    }
                  >
                    XXMI-Launcher
                    <Icon name="external" size={11} />
                  </button>
                </div>
              ) : null}
            </div>

            <div>
              <div className="loader-inline-row">
                <span className="loader-inline-label">{t('settings.games.auroraPathShortLabel')}</span>
                <input
                  className="input"
                  value={draft.auroraRoot ?? ''}
                  placeholder={t('settings.games.auroraRootPlaceholder')}
                  onChange={(event) => updateAuroraRoot(event.target.value, true)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={t('settings.games.pickFolderTooltip')}
                  onClick={() => void handlePickAuroraRoot()}
                >
                  <Icon name="folder" size={17} />
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn loader-get-btn"
                  title={t('settings.engines.openAuroraLink')}
                  onClick={() =>
                    void window.moddeck.openExternalUrl('https://getaurora.moe/download')
                  }
                >
                  <span>{t('settings.games.getLoaderBtn')}</span>
                  <Icon name="external" size={12} />
                </button>
              </div>
              {missingLoaders.includes('aurora') && !(draft.auroraRoot ?? '').trim() ? (
                <div className="loader-missing-tip">
                  <Icon name="info" size={13} />
                  <span>{t('settings.games.missingAuroraTip')}</span>
                  <button
                    type="button"
                    className="btn ghost tiny-btn"
                    onClick={() =>
                      void window.moddeck.openExternalUrl('https://getaurora.moe/download')
                    }
                  >
                    getaurora.moe
                    <Icon name="external" size={11} />
                  </button>
                </div>
              ) : null}
            </div>
            </div>
          </section>

          <section className={`settings-card settings-collapsible-card${presetGamesOpen ? ' is-open' : ' is-collapsed'}`}>
            <div
              className="settings-card-head settings-collapsible-head"
              role="button"
              tabIndex={0}
              aria-expanded={presetGamesOpen}
              onClick={togglePresetGames}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  togglePresetGames()
                }
              }}
            >
              <div className="row" style={{ gap: '12px', alignItems: 'center', minWidth: 0 }}>
                <span className="settings-collapse-badge">
                  <Icon name={presetGamesOpen ? 'chevronDown' : 'chevronRight'} size={15} />
                </span>
                <h3>
                  {t('settings.games.presetGamesTitle')}{' '}
                  <span className="settings-count-pill">({presetGames.length})</span>
                </h3>
              </div>
            </div>
            {presetGamesOpen ? (
              <div className="game-settings">
                {presetGames.map(renderGameCard)}
              </div>
            ) : null}
          </section>

          <section className={`settings-card settings-collapsible-card${customGamesOpen ? ' is-open' : ' is-collapsed'}`}>
            <div
              className="settings-card-head settings-collapsible-head"
              role="button"
              tabIndex={0}
              aria-expanded={customGamesOpen}
              onClick={toggleCustomGames}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  toggleCustomGames()
                }
              }}
            >
              <div className="row" style={{ gap: '12px', alignItems: 'center', minWidth: 0 }}>
                <span className="settings-collapse-badge">
                  <Icon name={customGamesOpen ? 'chevronDown' : 'chevronRight'} size={15} />
                </span>
                <h3>
                  {t('settings.games.customGamesTitle')}{' '}
                  <span className="settings-count-pill">({customGames.length})</span>
                </h3>
              </div>
              {onAddCustomGame ? (
                <button
                  type="button"
                  className="btn ghost small-btn"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={(event) => {
                    event.stopPropagation()
                    onAddCustomGame()
                  }}
                >
                  <Icon name="plus" size={14} />
                  {t('settings.games.addGameBtn')}
                </button>
              ) : null}
            </div>
            {customGamesOpen ? (
              customGames.length > 0 ? (
                <div className="game-settings">
                  {customGames.map(renderGameCard)}
                </div>
              ) : (
                <div className="games-group-empty">
                  {t('settings.games.noCustomGamesHint')}
                </div>
              )
            ) : null}
          </section>
        </>
      ) : null}

      {tab === 'engines' ? (
        <div className="settings-subtabs-bar">
          <div className="settings-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={engineSubTab === 'xxmi'}
              className={`settings-subtab${engineSubTab === 'xxmi' ? ' active' : ''}`}
              onClick={() => setEngineSubTab('xxmi')}
            >
              <Icon name="layers" size={14} />
              {t('settings.engines.subtabXxmi')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={engineSubTab === 'ue-pak'}
              className={`settings-subtab${engineSubTab === 'ue-pak' ? ' active' : ''}`}
              onClick={() => setEngineSubTab('ue-pak')}
            >
              <Icon name="box" size={14} />
              {t('settings.engines.subtabUePak')}
            </button>
          </div>
          <div className="row" style={{ gap: '10px', alignItems: 'center' }}>
            <label className="settings-subtabs-check">
              <input
                type="checkbox"
                checked={draft.ui.envCheckEnabled}
                onChange={(event) => {
                  updateUi({ envCheckEnabled: event.target.checked })
                  if (event.target.checked) void refreshEnvironment()
                }}
              />
              <span>{t('settings.environment.checkStartup')}</span>
            </label>
            {draft.ui.envCheckNeverPrompt ? (
              <button
                type="button"
                className="btn ghost tiny-btn"
                onClick={() => updateUi({ envCheckNeverPrompt: false })}
              >
                {t('settings.environment.restorePrompt')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'engines' && engineSubTab === 'ue-pak' ? (
        <>
          <section className="settings-card">
            <div className="settings-card-head" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="row" style={{ gap: '12px', alignItems: 'center', minWidth: 0 }}>
                <div className="settings-card-icon" style={{ background: 'rgba(167, 139, 250, 0.12)', color: '#a78bfa', borderColor: 'rgba(167, 139, 250, 0.25)' }}>
                  <Icon name="box" size={18} />
                </div>
                <div>
                  <h3>{t('settings.engines.ueEnvTitle')}</h3>
                </div>
              </div>
              <div className="row" style={{ gap: '8px', alignItems: 'center', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => void refreshEnvironment()}
                  disabled={envChecking}
                >
                  <Icon name="refresh" size={14} />
                  {envChecking ? t('settings.environment.checking') : t('settings.environment.recheck')}
                </button>
                <span
                  className={`chip env-status-pill${detectedAuroraExe ? ' ok' : ''}`}
                  title={detectedAuroraExe || t('settings.environment.notConfigured')}
                >
                  {detectedAuroraExe ? t('settings.engines.statusReady') : t('settings.environment.notConfigured')}
                </span>
              </div>
            </div>

            <div className="env-game-list">
              {ueGames.length === 0 ? (
                <div className="muted small">{t('settings.engines.noUeGames')}</div>
              ) : ueGames.map((game) => {
                const loaderLabel = getEffectiveLoaderLabel(game, 'ue-pak')
                const env = envResults.find(
                  (item) => item.gameId === game.id && item.engine === 'ue-pak'
                )
                const configured = env?.status === 'ok' && Boolean(env.root)
                const csnAddon = env?.auroraAddons?.find((a) => a.key === 'csn_rem')
                const uidAddon = env?.auroraAddons?.find((a) => a.key === 'uid_rem')
                const missingRecommendedAddon = Boolean(
                  (csnAddon && !csnAddon.enabled) || (uidAddon && !uidAddon.enabled)
                )
                return (
                  <div className={`env-game-card${configured ? '' : ' pending'}`} key={`${game.id}-ue`}>
                    <div className="env-game-head">
                      <span className="dot" style={{ background: game.accent }} />
                      <strong>{getLocaleGameName(game, effectiveLocale)}</strong>
                      <span className="muted">{loaderLabel}</span>
                      {configured && env?.root ? (
                        <button
                          type="button"
                          className="env-root-pill is-clickable"
                          title={env.root}
                          onClick={() => void window.moddeck.openEnvironmentFolder(game.id, 'ue-pak')}
                        >
                          <Icon name="folder" size={12} />
                          <span>{env.root}</span>
                        </button>
                      ) : (
                        <span className="chip">{t('settings.environment.notConfigured')}</span>
                      )}
                    </div>
                    {configured ? (
                      <>
                        {typeof env?.everlightReady === 'boolean' ? (
                          <div className={`env-rule-row small ${env.everlightReady ? 'is-ok' : 'is-warn'}`}>
                            <span>
                              {env.everlightReady
                                ? t('settings.engines.everlightReady')
                                : t('settings.engines.everlightMissing')}
                            </span>
                            <span className={`chip${env.everlightReady ? ' ok' : ''}`}>Everlight</span>
                          </div>
                        ) : null}
                        {(env?.auroraAddons?.length ?? 0) > 0 ? (
                          <div className="env-rule-row small" style={{ flexWrap: 'wrap', gap: '8px' }}>
                            <span>{t('settings.engines.addonsLabel')}</span>
                            <div className="ue-addon-chips">
                              {env!.auroraAddons!.map((addon) => (
                                <span
                                  key={addon.key}
                                  className={`chip${addon.enabled ? ' ok' : ''}`}
                                >
                                  {addon.label}: {addon.enabled ? t('settings.engines.addonOn') : t('settings.engines.addonOff')}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}
                        {missingRecommendedAddon ? (
                          <div className="env-extra-warn small">
                            <Icon name="info" size={13} />
                            <span>
                              {csnAddon && !csnAddon.enabled
                                ? t('settings.engines.addonCensorshipWarn')
                                : t('settings.engines.addonRecommendWarn')}
                            </span>
                          </div>
                        ) : null}
                        {(env?.conflictingWin64Files?.length ?? 0) > 0 ? (
                          <div className="env-extra-warn small">
                            <Icon name="info" size={13} />
                            <span>
                              {t('settings.engines.win64ConflictWarn', {
                                files: env!.conflictingWin64Files!.join(', ')
                              })}
                            </span>
                          </div>
                        ) : null}
                        {detectedAuroraExe ? (
                          <div className="row" style={{ justifyContent: 'flex-end', marginTop: '4px' }}>
                            <button
                              type="button"
                              className="btn ghost tiny-btn"
                              onClick={() => {
                                void window.moddeck.launchLoader(game.id, 'gui').then((res) => {
                                  if (!res.ok) {
                                    onNotify(res.error || t('common.operationFailed'), 'err')
                                  }
                                })
                              }}
                            >
                              <Icon name="external" size={12} />
                              {t('settings.engines.openAuroraBtn')}
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-icon" style={{ background: 'rgba(56, 189, 248, 0.12)', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.25)' }}>
                <Icon name="info" size={18} />
              </div>
              <div>
                <h3>{t('settings.engines.ueBehaviorTitle')}</h3>
              </div>
            </div>
            <ul className="ue-behavior-list">
              <li>{t('settings.engines.ueBehaviorBullet1')}</li>
              <li>{t('settings.engines.ueBehaviorBullet2')}</li>
              <li>{t('settings.engines.ueBehaviorBullet3')}</li>
            </ul>
          </section>
        </>
      ) : null}

      {tab === 'engines' && engineSubTab === 'xxmi' ? (
        <>
          <section className="settings-card">
          <div className="settings-card-head" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="row" style={{ gap: '12px', alignItems: 'center', minWidth: 0 }}>
              <div className="settings-card-icon" style={{ background: 'rgba(56, 189, 248, 0.12)', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.25)' }}>
                <Icon name="layers" size={18} />
              </div>
              <div>
                <h3>{t('settings.environment.title')}</h3>
              </div>
            </div>
            <div className="row" style={{ gap: '8px', alignItems: 'center', flexShrink: 0 }}>
              <button
                type="button"
                className="btn ghost small-btn"
                onClick={() => void refreshEnvironment()}
                disabled={envChecking}
              >
                <Icon name="refresh" size={14} />
                {envChecking ? t('settings.environment.checking') : t('settings.environment.recheck')}
              </button>
              <span
                className={`chip env-status-pill${xxmiReady ? ' ok' : ''}`}
                title={xxmiReadyPath || t('settings.environment.notConfigured')}
              >
                {xxmiReady ? t('settings.engines.statusReady') : t('settings.environment.notConfigured')}
              </span>
            </div>
          </div>

          {hasReloadMismatch ? (
            <div className="env-extra-warn small" style={{ marginBottom: '14px' }}>
              <Icon name="info" size={14} />
              <span>
                {t('settings.environment.reloadMismatchBanner', { summary: reloadMismatchSummary })}
              </span>
            </div>
          ) : null}

          <div className="env-game-list">
            {xxmiGames.length === 0 ? (
              <div className="muted small">{t('settings.engines.noXxmiGames')}</div>
            ) : xxmiGames.map((game) => {
              const loaderLabel = getEffectiveLoaderLabel(game, 'xxmi')
              const env = envResults.find(
                (item) => item.gameId === game.id && (!item.engine || item.engine === 'xxmi')
              )
              const configured = Boolean(env?.modsPath?.trim())
              const supported = configured || game.id === 'endfield'
              const excludeActive = env?.status === 'ok'
              const hasIniFile = env?.status === 'ok' || env?.status === 'missing-line'
              const cacheEnabled = env?.shaderCache?.enabledInIni === true
              return (
                <div className={`env-game-card${supported ? '' : ' pending'}`} key={`${game.id}-xxmi`}>
                  <div className="env-game-head">
                    <span className="dot" style={{ background: game.accent }} />
                    <strong>{getLocaleGameName(game, effectiveLocale)}</strong>
                    <span className="muted">{loaderLabel}</span>
                    {supported && env?.root ? (
                      <button
                        type="button"
                        className="env-root-pill is-clickable"
                        title={t('settings.environment.openRootTooltip', {
                          loader: loaderLabel,
                          path: env.root
                        })}
                        onClick={() => void window.moddeck.openEnvironmentFolder(game.id, 'xxmi')}
                      >
                        <Icon name="folder" size={12} />
                        <span>
                          {t('settings.environment.rootDirLabel')}
                          {env.root}
                        </span>
                      </button>
                    ) : (
                      <span className="chip">{t('settings.environment.notConfigured')}</span>
                    )}
                  </div>
                  {supported ? (
                    <>
                      <div className={`env-rule-row small ${excludeActive ? 'is-ok' : 'is-warn'}`}>
                        <div className="row" style={{ gap: '8px', alignItems: 'center', minWidth: 0 }}>
                          <code>exclude_recursive = DISABLED*</code>
                          <span className={`chip${excludeActive ? ' ok' : ''}`}>
                            {excludeActive
                              ? t('settings.environment.ruleActive')
                              : env?.status === 'missing-file'
                                ? t('settings.environment.statusMissingFile')
                                : t('settings.environment.ruleMissing')}
                          </span>
                        </div>
                        {hasIniFile ? (
                          <button
                            type="button"
                            className="btn ghost tiny-btn"
                            disabled={togglingExcludeGameId === game.id}
                            onClick={() =>
                              void handleSetExcludeDisabledRule(game.id, !excludeActive)
                            }
                          >
                            <Icon name="sliders" size={12} />
                            {togglingExcludeGameId === game.id
                              ? t('common.processing')
                              : excludeActive
                                ? t('settings.environment.disableExcludeRule')
                                : t('settings.environment.enableExcludeRule')}
                          </button>
                        ) : null}
                      </div>

                      {env?.shaderCache ? (
                        <div className={`env-rule-row small ${cacheEnabled ? 'is-ok' : 'is-warn'}`}>
                          <span>
                            {t('settings.environment.shaderCacheLabel')}:{' '}
                            {env.shaderCache.fileCount} ({formatBytes(env.shaderCache.totalBytes)})
                            {env.shaderCache.enabledInIni !== null
                              ? ` · cache_shaders=${env.shaderCache.enabledInIni ? '1' : '0'}`
                              : ''}
                          </span>
                          <div className="row" style={{ gap: '6px' }}>
                            {hasIniFile ? (
                              <button
                                type="button"
                                className="btn ghost tiny-btn"
                                disabled={togglingCacheGameId === game.id}
                                title={t('settings.environment.cacheShadersWarnTitle')}
                                onClick={() =>
                                  void handleSetCacheShaders(game.id, !cacheEnabled)
                                }
                              >
                                <Icon name="sliders" size={12} />
                                {togglingCacheGameId === game.id
                                  ? t('common.processing')
                                  : cacheEnabled
                                    ? t('settings.environment.disableCacheShaders')
                                    : t('settings.environment.enableCacheShaders')}
                              </button>
                            ) : null}
                            {env.shaderCache.fileCount > 0 ? (
                              <button
                                type="button"
                                className="btn ghost tiny-btn"
                                disabled={clearingCacheGameId === game.id}
                                onClick={() => void handleClearShaderCache(game.id)}
                              >
                                <Icon name="trash" size={12} />
                                {clearingCacheGameId === game.id
                                  ? t('common.processing')
                                  : t('settings.environment.clearShaderCache')}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {hasIniFile ? (
                        <>
                          <div className={`env-rule-row small ${hasReloadMismatch ? 'is-warn' : 'is-ok'}`}>
                            <div className="row" style={{ gap: '8px', alignItems: 'center', minWidth: 0 }}>
                              <span>{t('settings.environment.reloadConfigLabel')}:</span>
                              <code>{env?.reloadConfigKey || t('settings.environment.reloadConfigDefault')}</code>
                            </div>
                            <span className={`chip${hasReloadMismatch ? '' : ' ok'}`}>
                              {env?.reloadConfigDisplay || 'F10'}
                            </span>
                          </div>
                          <div className="env-rule-row small">
                            <span style={{ whiteSpace: 'nowrap' }}>
                              {t('settings.environment.autoSaveIntervalLabel')}
                            </span>
                            <div className="row" style={{ gap: '6px', flexWrap: 'nowrap' }}>
                              <select
                                className="select env-interval-select"
                                value={env?.autoSaveInterval ?? 60}
                                disabled={savingIntervalGameId === game.id || syncingIntervalAll}
                                onChange={(event) =>
                                  void handleSetAutoSaveInterval(game.id, Number(event.target.value))
                                }
                              >
                                <option value={10}>{t('settings.general.autoSaveIntervalOpt10')}</option>
                                <option value={30}>{t('settings.general.autoSaveIntervalOpt30')}</option>
                                <option value={60}>{t('settings.general.autoSaveIntervalOpt60')}</option>
                                <option value={-1}>{t('settings.general.autoSaveIntervalOptDisabled')}</option>
                              </select>
                                <button
                                  type="button"
                                  className="btn ghost tiny-btn"
                                  disabled={
                                    syncingIntervalAll ||
                                    savingIntervalGameId === game.id ||
                                    iniConfiguredCount < 2
                                  }
                                  title={
                                    iniConfiguredCount < 2
                                      ? t('settings.environment.syncAllSingleGameTip')
                                      : undefined
                                  }
                                  onClick={() =>
                                    void handleSyncAutoSaveIntervalAll(env?.autoSaveInterval ?? 60)
                                  }
                                >
                                  <Icon name="refresh" size={12} />
                                  {syncingIntervalAll
                                    ? t('common.processing')
                                    : t('settings.environment.syncAllGames')}
                                </button>
                            </div>
                          </div>
                        </>
                      ) : null}
                      {env?.shaderFixes && env.shaderFixes.fileCount > 0 ? (
                        <div className="env-extra-warn small">
                          <Icon name="info" size={13} />
                          <span>
                            {t('settings.environment.shaderFixesWarn', {
                              count: env.shaderFixes.fileCount,
                              samples: env.shaderFixes.sampleFiles.join(', ')
                            })}
                          </span>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
        </section>

        </>
      ) : null}

      {tab === 'engines' && engineSubTab === 'xxmi' ? (
          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  borderColor: 'rgba(56, 189, 248, 0.25)'
                }}
              >
                <Icon name="refresh" size={18} />
              </div>
              <div>
                <h3>{t('settings.engines.xxmiPolicyTitle')}</h3>
              </div>
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.advanced.reloadHotkeyLabel')}</span>
                <span className="muted small">{t('settings.advanced.reloadAutoDetectedDesc')}</span>
              </div>
              <div className="hotkey-row">
                <div className="reload-detected-pill" title={activeReloadEnv?.reloadConfigKey || 'no_modifiers VK_F10'}>
                  <code>{activeReloadDisplay}</code>
                  {activeReloadEnv?.reloadConfigKey ? (
                    <span className="muted small">({activeReloadEnv.reloadConfigKey})</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    void window.moddeck.reloadF10()
                  }}
                >
                  {t('settings.general.testReload')}
                </button>

              </div>
              {hasReloadMismatch ? (
                <div className="env-extra-warn small" style={{ marginTop: '10px' }}>
                  <Icon name="info" size={14} />
                  <span>
                    {t('settings.advanced.reloadMismatchNotice', { summary: reloadMismatchSummary })}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header" style={{ marginBottom: '10px' }}>
                <span className="setting-group-title">{t('settings.general.autoReloadStrategy')}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label className="check-row-card">
                  <input
                    type="checkbox"
                    checked={draft.ui.autoReloadModToggle === true}
                    onChange={(event) => {
                      if (event.target.checked) {
                        setShowF10WarningModal(true)
                      } else {
                        updateUi({ autoReloadModToggle: false, autoReloadF10: false })
                      }
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9' }}>{t('settings.general.autoReloadModToggle')}</div>
                    <div className="muted small" style={{ marginTop: '2px' }}>
                      {t('settings.advanced.switchBatchDesc')}
                    </div>
                  </div>
                </label>

                <label className="check-row-card">
                  <input
                    type="checkbox"
                    checked={draft.ui.autoReloadModPreset !== false}
                    onChange={(event) => {
                      if (!event.target.checked) {
                        setShowDisablePresetReloadModal('modPreset')
                      } else {
                        updateUi({ autoReloadModPreset: true })
                      }
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9' }}>
                      {t('settings.general.autoReloadModPreset')} <span className="tag ok" style={{ marginLeft: '6px' }}>{t('settings.general.autoReloadModPresetBadge')}</span>
                    </div>
                    <div className="muted small" style={{ marginTop: '2px' }}>
                      {t('settings.general.autoReloadModPresetDesc')}
                    </div>
                  </div>
                </label>

                <label className="check-row-card">
                  <input
                    type="checkbox"
                    checked={draft.ui.autoReloadRosterPreset !== false}
                    onChange={(event) => {
                      if (!event.target.checked) {
                        setShowDisablePresetReloadModal('rosterPreset')
                      } else {
                        updateUi({ autoReloadRosterPreset: true })
                      }
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9' }}>
                      {t('settings.general.autoReloadRosterPreset')} <span className="tag ok" style={{ marginLeft: '6px' }}>{t('settings.general.autoReloadRosterPresetBadge')}</span>
                    </div>
                    <div className="muted small" style={{ marginTop: '2px' }}>
                      {t('settings.general.autoReloadRosterPresetDesc')}
                    </div>
                  </div>
                </label>

                <label className="check-row-card">
                  <input
                    type="checkbox"
                    checked={draft.ui.autoSyncBeforeSavePreset === true}
                    onChange={(event) =>
                      updateUi({ autoSyncBeforeSavePreset: event.target.checked })
                    }
                  />
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9' }}>
                      {t('settings.general.autoSyncBeforeSavePreset')}
                    </div>
                    <div className="muted small" style={{ marginTop: '2px' }}>
                      {t('settings.general.autoSyncBeforeSavePresetDesc')}
                    </div>
                  </div>
                </label>
              </div>

              {(draft.ui.autoReloadModPreset === false || draft.ui.autoReloadRosterPreset === false) && (
                <div
                  className="alert-box warning"
                  style={{
                    marginTop: '12px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: 'rgba(234, 179, 8, 0.08)',
                    border: '1px solid rgba(234, 179, 8, 0.28)',
                    color: '#facc15',
                    fontSize: '12.5px',
                    lineHeight: '1.6'
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                    <Icon name="info" size={15} />
                    <span>{t('settings.general.manualReloadAlertTitle')}</span>
                  </div>
                  <div>
                    {t('settings.advanced.modalReloadF10Desc1')}<strong>{t('settings.advanced.modalReloadF10Desc2')}</strong>。
                  </div>
                  <div style={{ marginTop: '6px' }}>
                    {t('settings.advanced.modalReloadF10Desc3', { hotkey: draft.ui.overlayHotkey || 'Alt+\\' })}
                  </div>
                  <div style={{ marginTop: '6px' }}>
                    {t('settings.advanced.modalReloadF10Desc4')}
                  </div>
                </div>
              )}
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="setting-group-title">{t('settings.general.reloadBufferDelay')}</span>
                  <span className="tag ok">{t('settings.general.reloadBufferDelayBadge')}</span>
                </div>
                <span className="muted small">{t('settings.general.reloadBufferDelayCurrent', { seconds: draft.ui.postReloadSyncDelay ?? 6 })}</span>
              </div>
              <div className="setting-range-container">
                <input
                  type="range"
                  className="setting-range"
                  min="2"
                  max="25"
                  step="0.5"
                  value={draft.ui.postReloadSyncDelay ?? 6}
                  onChange={(e) => updateUi({ postReloadSyncDelay: Number(e.target.value) }, true)}
                />
                <span className="setting-val-badge">{draft.ui.postReloadSyncDelay ?? 6}s</span>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => {
                    setBenchmarkStatus('idle')
                    setBenchmarkElapsed(0)
                    setShowBenchmarkModal(true)
                  }}
                  title={t('settings.advanced.benchmarkCalibrateTooltip')}
                >
                  <Icon name="refresh" size={13} />
                  <span>{t('settings.general.benchmarkCalibrate')}</span>
                </button>
              </div>
              <div className="setting-group-desc">
                💡 {t('settings.advanced.f10BufferTip')}
              </div>
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="setting-group-title">{t('settings.advanced.varIgnoreRulesTitle')}</span>
                  <span className="tag ok">{t('settings.advanced.varIgnoreRulesBadge')}</span>
                </div>
              </div>
              <div className="setting-group-desc" style={{ marginTop: 0, marginBottom: '10px' }}>
                {t('settings.advanced.varIgnoreRulesDesc')}
              </div>
              <div className="field-row" style={{ gap: '8px' }}>
                <input
                  className="input"
                  value={newIgnoreRule}
                  placeholder={t('settings.advanced.varIgnorePlaceholder')}
                  onChange={(e) => setNewIgnoreRule(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    const tokens = newIgnoreRule
                      .split(/[,，;\n\r]+/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                    if (tokens.length === 0) return
                    const current = draft.ui.variableIgnoreRules ?? []
                    const merged = Array.from(new Set([...current, ...tokens]))
                    updateUi({ variableIgnoreRules: merged })
                    setNewIgnoreRule('')
                  }}
                />
                <button
                  type="button"
                  className="btn ghost small-btn"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => {
                    const tokens = newIgnoreRule
                      .split(/[,，;\n\r]+/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                    if (tokens.length === 0) return
                    const current = draft.ui.variableIgnoreRules ?? []
                    const merged = Array.from(new Set([...current, ...tokens]))
                    updateUi({ variableIgnoreRules: merged })
                    setNewIgnoreRule('')
                  }}
                >
                  <Icon name="plus" size={14} />
                  {t('settings.advanced.varIgnoreAdd')}
                </button>
              </div>
              {(draft.ui.variableIgnoreRules ?? []).length === 0 ? (
                <div className="muted small" style={{ marginTop: '8px' }}>
                  {t('settings.advanced.varIgnoreEmpty')}
                </div>
              ) : (
                <div className="ignore-rules-chips">
                  {(draft.ui.variableIgnoreRules ?? []).map((rule) => (
                    <span key={rule} className="ignore-rule-chip">
                      <code>{rule}</code>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove ${rule}`}
                        onClick={() => {
                          const next = (draft.ui.variableIgnoreRules ?? []).filter((r) => r !== rule)
                          updateUi({ variableIgnoreRules: next })
                        }}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
      ) : null}

      {tab === 'import' ? (
        <>
          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-icon" style={{ background: 'rgba(168, 85, 247, 0.12)', color: '#c084fc', borderColor: 'rgba(168, 85, 247, 0.25)' }}>
                <Icon name="download" size={18} />
              </div>
              <div>
                <h3>{t('settings.import.title')}</h3>
              </div>
            </div>
            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.import.modeLabel')}</span>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  className={(draft.import.mode ?? (draft.import.deleteArchiveAfter ? 'move' : 'copy')) === 'copy' ? 'active' : ''}
                  onClick={() => updateImport({ mode: 'copy', deleteArchiveAfter: false })}
                >
                  {t('settings.import.modeCopy')}
                </button>
                <button
                  type="button"
                  className={(draft.import.mode ?? (draft.import.deleteArchiveAfter ? 'move' : 'copy')) === 'move' ? 'active' : ''}
                  onClick={() => updateImport({ mode: 'move', deleteArchiveAfter: true })}
                >
                  {t('settings.import.modeMove')}
                </button>
              </div>
            </div>
            <div className="setting-group-box">
              <label className="check-row-card">
                <input
                  type="checkbox"
                  checked={draft.import.overwriteExisting}
                  onChange={(event) => updateImport({ overwriteExisting: event.target.checked })}
                />
                <div>
                  <div style={{ fontWeight: 600, color: '#f1f5f9' }}>{t('settings.import.overwrite')}</div>
                  <div className="muted small" style={{ marginTop: '2px' }}>
                    {t('settings.import.overwriteDesc')}
                  </div>
                </div>
              </label>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-icon" style={{ background: 'rgba(52, 211, 153, 0.12)', color: '#34d399', borderColor: 'rgba(52, 211, 153, 0.25)' }}>
                <Icon name="refresh" size={18} />
              </div>
              <div>
                <h3>{t('settings.import.rosterTitle')}</h3>
              </div>
            </div>
            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.import.rosterUrlLabel')}</span>
                <span className="muted small">{t('settings.import.rosterUrlDesc')}</span>
              </div>
              <div className="setting-row-card" style={{ padding: '8px 12px', marginBottom: '8px', background: 'rgba(255, 255, 255, 0.02)' }}>
                <div className="setting-row-info">
                  <div className="setting-row-title" style={{ fontSize: '13px' }}>{t('settings.import.mirrorPresetsLabel')}</div>
                </div>
                <div className="setting-row-action">
                  <select
                    className="select"
                    style={{ width: '100%', maxWidth: '100%' }}
                    value={
                      draft.import.rosterRemoteUrl === 'https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json'
                        ? 'raw'
                        : draft.import.rosterRemoteUrl === 'https://github.com/yuzhoujun/ModDeck/raw/main/roster.json'
                        ? 'github'
                        : draft.import.rosterRemoteUrl === 'https://cdn.jsdelivr.net/gh/yuzhoujun/ModDeck@main/roster.json'
                        ? 'jsdelivr'
                        : draft.import.rosterRemoteUrl === 'https://ghfast.top/https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json'
                        ? 'ghproxy'
                        : 'custom'
                    }
                    onChange={(e) => {
                      const val = e.target.value
                      if (val === 'raw') updateImport({ rosterRemoteUrl: 'https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json' })
                      else if (val === 'github') updateImport({ rosterRemoteUrl: 'https://github.com/yuzhoujun/ModDeck/raw/main/roster.json' })
                      else if (val === 'jsdelivr') updateImport({ rosterRemoteUrl: 'https://cdn.jsdelivr.net/gh/yuzhoujun/ModDeck@main/roster.json' })
                      else if (val === 'ghproxy') updateImport({ rosterRemoteUrl: 'https://ghfast.top/https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json' })
                    }}
                  >
                    <option value="raw">{t('settings.import.mirrorOfficial')} (GitHub Raw)</option>
                    <option value="github">{t('settings.import.mirrorGitHubRawBlob')}</option>
                    <option value="jsdelivr">{t('settings.import.mirrorJsDelivr')}</option>
                    <option value="ghproxy">{t('settings.import.mirrorGhProxy')}</option>
                    <option value="custom">{t('settings.import.mirrorCustom')}</option>
                  </select>
                </div>
              </div>
              <div className="field-row">
                <input
                  className="input"
                  value={draft.import.rosterRemoteUrl ?? ''}
                  placeholder="https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json"
                  onChange={(event) =>
                    updateImport({ rosterRemoteUrl: event.target.value }, true)
                  }
                />
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => void handleSyncRoster()}
                  disabled={rosterSyncing}
                >
                  <Icon name="refresh" size={14} />
                  {rosterSyncing ? t('settings.import.syncRosterSyncing') : t('settings.import.syncRosterBtn')}
                </button>
              </div>
              {rosterStatus ? (
                <div className="setting-group-desc">
                  {t('settings.import.rosterStatusPrefix')}
                  {games
                    .map((g) => `${getLocaleGameName(g, effectiveLocale)} ${rosterStatus.gameCounts[g.id] ?? 0} ${t('settings.import.rosterItemUnit')}`)
                    .join(' · ')}
                  {rosterStatus.updatedAt
                    ? t('settings.import.rosterStatusSynced', { time: new Date(rosterStatus.updatedAt).toLocaleString() })
                    : t('settings.import.rosterStatusBuiltin')}
                </div>
              ) : null}
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(168, 85, 247, 0.12)',
                  color: '#c084fc',
                  borderColor: 'rgba(168, 85, 247, 0.25)'
                }}
              >
                <Icon name="filter" size={18} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>{t('settings.environment.sandboxIgnoreTitle')}</h3>
                  <span className="tag ok">{t('settings.environment.sandboxIgnoreBadge')}</span>
                </div>

              </div>
            </div>
            <div className="muted small" style={{ marginBottom: '10px' }}>
              <code>{t('settings.environment.sandboxIgnoreBuiltIn')}</code>
            </div>
            <div className="field-row" style={{ gap: '8px' }}>
              <input
                className="input"
                value={newIgnoredModDir}
                placeholder={t('settings.environment.sandboxIgnorePlaceholder')}
                onChange={(e) => setNewIgnoredModDir(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addIgnoredModDirFromInput()
                  }
                }}
              />
              <button
                type="button"
                className="btn ghost small-btn"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => addIgnoredModDirFromInput()}
              >
                <Icon name="plus" size={14} />
                {t('settings.environment.sandboxIgnoreAdd')}
              </button>
            </div>
            {(draft.ui.ignoredModDirs ?? []).length === 0 ? (
              <div className="muted small" style={{ marginTop: '8px' }}>
                {t('settings.environment.sandboxIgnoreEmpty')}
              </div>
            ) : (
              <div className="ignore-rules-chips">
                {(draft.ui.ignoredModDirs ?? []).map((dirName) => (
                  <span key={dirName} className="ignore-rule-chip">
                    <code>{dirName}</code>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${dirName}`}
                      onClick={() => {
                        const next = (draft.ui.ignoredModDirs ?? []).filter((d) => d !== dirName)
                        updateUi({ ignoredModDirs: next })
                      }}
                    >
                      <Icon name="close" size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(167, 139, 250, 0.12)',
                  color: '#a78bfa',
                  borderColor: 'rgba(167, 139, 250, 0.25)'
                }}
              >
                <Icon name="image" size={18} />
              </div>
              <div>
                <h3>{t('settings.storage.coverPackTitle')}</h3>
              </div>
            </div>
            <div className="muted small" style={{ marginBottom: '12px' }}>
              {t('settings.storage.coverPackDesc')}
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: '14px', alignItems: 'center' }}>
              <button
                type="button"
                className="btn ghost small-btn"
                disabled={coverPackBusy}
                onClick={() => void handleImportCoverPack()}
              >
                <Icon name="upload" size={14} />
                {coverPackBusy ? t('common.importing') : t('settings.storage.coverPackImportBtn')}
              </button>
            </div>
            {coverPackPreview ? (
              <CoverPackImportModal
                preview={coverPackPreview}
                games={games}
                busy={coverPackBusy}
                onClose={() => setCoverPackPreview(null)}
                onConfirm={handleConfirmCoverPack}
              />
            ) : null}
          </section>
        </>
      ) : null}

      {tab === 'storage' ? (
        <>
          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#34d399',
                  borderColor: 'rgba(16, 185, 129, 0.25)'
                }}
              >
                <Icon name="box" size={18} />
              </div>
              <div style={{ flex: 1 }}>
                <h3>{t('settings.storage.overviewTitle')}</h3>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => void window.moddeck.openPath('data')}
                >
                  <Icon name="folder" size={14} />
                  {t('settings.about.openDataFolder')}
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => void window.moddeck.openPath('backups')}
                >
                  <Icon name="folder" size={14} />
                  {t('settings.storage.openBackupsFolder')}
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  disabled={storageLoading}
                  onClick={() => void refreshStorageOverview()}
                >
                  <Icon name="refresh" size={14} />
                  {t('common.refresh')}
                </button>
              </div>
            </div>

            {storageOverview ? (
              <div className="storage-stat-grid">
                {storageOverview.categories.map((cat) => (
                  <div key={cat.key} className="storage-stat-card">
                    <div className="muted small">{t(`settings.storage.cat_${cat.key}`)}</div>
                    <strong className="storage-stat-val">{formatBytes(cat.totalBytes)}</strong>
                    <div className="muted small">
                      {t('settings.storage.filesCount', { count: cat.fileCount })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted small">{t('common.loading')}</div>
            )}
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  borderColor: 'rgba(56, 189, 248, 0.25)'
                }}
              >
                <Icon name="upload" size={18} />
              </div>
              <div>
                <h3>{t('settings.storage.bundleTitle')}</h3>
              </div>
            </div>

            <div className="row" style={{ flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                className="btn primary small-btn"
                disabled={bundleBusy}
                onClick={() => void handleExportBundle()}
              >
                <Icon name="download" size={14} />
                {t('settings.storage.bundleExportBtn')}
              </button>
              <button
                type="button"
                className="btn ghost small-btn"
                disabled={bundleBusy}
                onClick={() => void handlePickImportBundle()}
              >
                <Icon name="upload" size={14} />
                {t('settings.storage.bundleImportBtn')}
              </button>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(251, 146, 60, 0.12)',
                  color: '#fb923c',
                  borderColor: 'rgba(251, 146, 60, 0.25)'
                }}
              >
                <Icon name="refresh" size={18} />
              </div>
              <div style={{ flex: 1 }}>
                <h3>{t('settings.storage.backupsTitle')}</h3>
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: '6px' }}>
                <button
                  type="button"
                  className="btn ghost tiny-btn"
                  onClick={() => void window.moddeck.openPath('backups')}
                >
                  <Icon name="folder" size={12} />
                  {t('settings.storage.openBackupsFolder')}
                </button>
                <button
                  type="button"
                  className="btn ghost tiny-btn"
                  disabled={pruningBackups || !storageOverview?.backups.length}
                  onClick={() => void handlePruneBackups(30)}
                >
                  {t('settings.storage.prune30d')}
                </button>
                <button
                  type="button"
                  className="btn ghost tiny-btn"
                  disabled={pruningBackups || !storageOverview?.backups.length}
                  onClick={() => void handlePruneBackups(7)}
                >
                  {t('settings.storage.prune7d')}
                </button>
                <button
                  type="button"
                  className="btn ghost tiny-btn"
                  disabled={pruningBackups || !storageOverview?.backups.length}
                  onClick={() => void handlePruneBackups(0)}
                >
                  <Icon name="trash" size={12} />
                  {t('settings.storage.clearAllBackups')}
                </button>
              </div>
            </div>

            {!storageOverview || storageOverview.backups.length === 0 ? (
              <div className="muted small">{t('settings.storage.noBackups')}</div>
            ) : (
              <div className="backup-list">
                {storageOverview.backups.map((item) => {
                  const gameObj = games.find((g) => g.id === item.gameId)
                  const gameLabel = gameObj ? getLocaleGameShortName(gameObj, effectiveLocale) : item.gameId
                  return (
                    <div key={item.id} className="backup-row">
                      <div className="backup-row-main">
                        <div className="backup-row-title">
                          <span className="tag">{gameLabel}</span>
                          <strong>
                            {item.characterFolder ? `${item.characterFolder} / ${item.modName}` : item.modName}
                          </strong>
                          {item.targetExists ? (
                            <span className="tag warn">{t('settings.storage.targetExistsTag')}</span>
                          ) : null}
                        </div>
                        <div className="muted small">
                          {new Date(item.createdAt).toLocaleString()} · {formatBytes(item.totalBytes)} ·{' '}
                          {t('settings.storage.filesCount', { count: item.fileCount })}
                        </div>
                      </div>
                      <div className="backup-row-actions">
                        <button
                          type="button"
                          className="btn ghost small-btn"
                          disabled={restoringBackupId === item.id}
                          onClick={() => void handleRestoreBackup(item.id)}
                        >
                          {restoringBackupId === item.id
                            ? t('common.processing')
                            : t('settings.storage.restoreBtn')}
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={t('settings.storage.openBackupItemFolder')}
                          onClick={() => void window.moddeck.openBackupFolder(item.id)}
                        >
                          <Icon name="folder" size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={t('common.delete')}
                          onClick={() => void handleDeleteBackup(item.id)}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      {tab === 'about' ? (
        <>
          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  borderColor: 'rgba(56, 189, 248, 0.25)'
                }}
              >
                <Icon name="info" size={18} />
              </div>
              <div>
                <h3>{t('settings.about.title')}</h3>
              </div>
            </div>
            {info ? (
              <div className="kv" style={{ marginBottom: 0 }}>
                <div>
                  <span>{t('settings.about.version')}</span>
                  <code>{info.version}</code>
                </div>
                <div>
                  <span>{t('settings.about.electron')}</span>
                  <code>{info.electron}</code>
                </div>
                <div>
                  <span>{t('settings.about.node')}</span>
                  <code>{info.node}</code>
                </div>
                <div>
                  <span>{t('settings.about.license')}</span>
                  <code>MIT License</code>
                </div>
              </div>
            ) : null}
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#34d399',
                  borderColor: 'rgba(16, 185, 129, 0.25)'
                }}
              >
                <Icon name="download" size={18} />
              </div>
              <div>
                <h3>{t('settings.about.updateTitle')}</h3>
              </div>
            </div>

            <div className="setting-row-card" style={{ marginBottom: '10px' }}>
              <div className="setting-row-info">
                <div className="setting-row-title">{t('settings.about.installModeLabel')}</div>
                {installMode?.exeDir ? (
                  <div className="setting-row-desc" style={{ wordBreak: 'break-all' }}>
                    <code>{installMode.exeDir}</code>
                  </div>
                ) : null}
              </div>
              <div className="setting-row-action">
                <span className="tag ok">
                  {installMode?.mode === 'installer'
                    ? t('settings.about.installModeInstaller')
                    : t('settings.about.installModePortable')}
                </span>
              </div>
            </div>

            <div className="setting-row-card" style={{ marginBottom: '10px' }}>
              <div className="setting-row-info">
                <div className="setting-row-title">{t('settings.about.mirrorModeLabel')}</div>
              </div>
              <div className="setting-row-action">
                <select
                  className="select"
                  style={{ width: '100%', maxWidth: '100%' }}
                  value={draft.ui.updateMirrorMode || 'direct'}
                  onChange={(e) => {
                    const nextMode = e.target.value
                    updateUi({ updateMirrorMode: nextMode })
                    setUpdateResult(null)
                  }}
                >
                  <option value="direct">{t('settings.about.mirrorDirect')}</option>
                  <option value="ghfast">{t('settings.about.mirrorGhFast')}</option>
                  <option value="ghproxy">{t('settings.about.mirrorGhProxy')}</option>
                  <option value="custom">{t('settings.about.mirrorCustom')}</option>
                </select>
              </div>
            </div>

            {draft.ui.updateMirrorMode === 'custom' ? (
              <div className="setting-group-box" style={{ marginBottom: '10px' }}>
                <input
                  className="input"
                  value={draft.ui.updateCustomMirror || ''}
                  placeholder={t('settings.about.customMirrorPlaceholder')}
                  onChange={(e) => updateUi({ updateCustomMirror: e.target.value }, true)}
                />
              </div>
            ) : null}

            <label className="check-row-card" style={{ marginBottom: '10px' }}>
              <input
                type="checkbox"
                checked={draft.ui.autoCheckUpdates === true}
                onChange={(e) => updateUi({ autoCheckUpdates: e.target.checked })}
              />
              <div>
                <div style={{ fontWeight: 600, color: '#f1f5f9' }}>{t('settings.about.autoCheckLabel')}</div>
                <div className="muted small" style={{ marginTop: '2px' }}>
                  {t('settings.about.autoCheckDesc')}
                </div>
              </div>
            </label>

            <label className="check-row-card" style={{ marginBottom: '14px' }}>
              <input
                type="checkbox"
                checked={draft.ui.includePrereleases === true}
                onChange={(e) => {
                  updateUi({ includePrereleases: e.target.checked })
                  setUpdateResult(null)
                }}
              />
              <div>
                <div style={{ fontWeight: 600, color: '#f1f5f9' }}>{t('settings.about.includePrereleasesLabel')}</div>
                <div className="muted small" style={{ marginTop: '2px' }}>
                  {t('settings.about.includePrereleasesDesc')}
                </div>
              </div>
            </label>

            <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn ghost"
                disabled={checkingUpdate || installingUpdate}
                onClick={() => void handleCheckUpdate()}
              >
                <Icon name="refresh" size={15} />
                {checkingUpdate ? t('settings.about.checkingUpdateBtn') : t('settings.about.checkUpdateBtn')}
              </button>
              {updateResult?.ok && updateResult.hasUpdate && (updateResult.mirroredAssetUrl || updateResult.assetUrl) ? (
                <button
                  type="button"
                  className="btn primary"
                  disabled={installingUpdate}
                  onClick={() => void handleInstallUpdate()}
                >
                  <Icon name="download" size={15} />
                  {installingUpdate
                    ? t('settings.about.installingUpdateBtn')
                    : t('settings.about.installUpdateBtn')}
                </button>
              ) : updateResult?.ok && !updateResult.hasUpdate && (updateResult.mirroredAssetUrl || updateResult.assetUrl) ? (() => {
                const targetVersion = updateResult.latestVersion || updateResult.currentVersion
                const isDifferentFromCurrent = Boolean(
                  updateResult.latestVersion &&
                    updateResult.latestVersion !== updateResult.currentVersion
                )
                const isTargetPrerelease = Boolean(targetVersion && targetVersion.includes('-'))
                const reinstallLabel = isDifferentFromCurrent
                  ? isTargetPrerelease
                    ? t('settings.about.reinstallPrereleaseBtn', { version: targetVersion })
                    : t('settings.about.reinstallStableBtn', { version: targetVersion })
                  : t('settings.about.reinstallBtnVersion', { version: targetVersion })
                return (
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={installingUpdate || checkingUpdate}
                    title={t('settings.about.reinstallTooltip', {
                      version: targetVersion
                    })}
                    onClick={() => void handleInstallUpdate()}
                  >
                    <Icon name="download" size={15} />
                    {installingUpdate
                      ? t('settings.about.installingUpdateBtn')
                      : reinstallLabel}
                  </button>
                )
              })() : null}
              {updateResult?.releaseUrl ? (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void window.moddeck.openExternalUrl(updateResult.releaseUrl!)}
                >
                  <Icon name="info" size={15} />
                  {t('settings.about.openReleaseBtn')}
                </button>
              ) : null}
            </div>

            {updateResult && updateResult.ok ? (
              <div
                className="setting-group-box"
                style={{
                  marginTop: '12px',
                  borderColor: updateResult.hasUpdate ? 'rgba(56, 189, 248, 0.35)' : undefined
                }}
              >
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ color: updateResult.hasUpdate ? '#38bdf8' : '#34d399' }}>
                    {updateResult.hasUpdate && updateResult.latestVersion
                      ? t('settings.about.updateAvailable', {
                          latest: updateResult.latestVersion,
                          current: updateResult.currentVersion
                        })
                      : updateResult.latestVersion && updateResult.latestVersion !== updateResult.currentVersion
                        ? t('settings.about.devAhead', {
                            current: updateResult.currentVersion,
                            latest: updateResult.latestVersion
                          })
                        : t('settings.about.upToDate', {
                            version: updateResult.currentVersion
                          })}
                  </strong>
                  {updateResult.sourceUsed ? (
                    <span className="muted small">
                      {t('settings.about.sourceTag', { source: updateResult.sourceUsed })}
                    </span>
                  ) : null}
                </div>
                {updateResult.assetName ? (
                  <div className="muted small" style={{ marginTop: '6px' }}>
                    <code>{updateResult.assetName}</code>
                    {updateResult.assetSize ? ` · ${formatBytes(updateResult.assetSize)}` : ''}
                  </div>
                ) : null}
                {updateResult.releaseNotes ? (
                  <ReleaseNotesView
                    markdown={updateResult.releaseNotes}
                    isZh={effectiveLocale.toLowerCase().startsWith('zh')}
                  />
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div
                className="settings-card-icon"
                style={{
                  background: 'rgba(234, 179, 8, 0.12)',
                  color: '#fbbf24',
                  borderColor: 'rgba(234, 179, 8, 0.25)'
                }}
              >
                <Icon name="folder" size={18} />
              </div>
              <div>
                <h3>{t('settings.about.storageTitle')}</h3>
              </div>
            </div>

            <div className="setting-group-box">
              <div className="setting-group-header">
                <span className="setting-group-title">{t('settings.about.userDataLabel')}</span>
                <span className="muted small">{t('settings.about.userDataBadge')}</span>
              </div>
              <div style={{ margin: '8px 0 12px 0' }}>
                <code
                  style={{
                    display: 'block',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'rgba(0, 0, 0, 0.28)',
                    border: '1px solid var(--line-soft)',
                    color: '#cbd5e1',
                    fontSize: '12px',
                    wordBreak: 'break-all',
                    userSelect: 'all'
                  }}
                >
                  {info?.userData || t('common.loading')}
                </code>
              </div>
              <div className="row">
                <button className="btn ghost" onClick={() => window.moddeck.openPath('data')}>
                  <Icon name="folder" size={16} />
                  {t('settings.about.openDataFolder')}
                </button>
                <button className="btn ghost" onClick={() => window.moddeck.openPath('logs')}>
                  <Icon name="folder" size={16} />
                  {t('settings.about.openLogsFolder')}
                </button>
                <button className="btn ghost" onClick={() => window.moddeck.openPath('languages')}>
                  <Icon name="folder" size={16} />
                  {t('settings.about.openLanguagesFolder')}
                </button>
              </div>
              <div className="setting-group-desc">
                {t('settings.about.storageTip')}
              </div>
            </div>
          </section>
        </>
      ) : null}
        </div>
      </div>

      {bundleInspect?.manifest ? (
        <Modal
          title={t('settings.storage.bundlePreviewTitle')}
          onClose={() => !bundleBusy && setBundleInspect(null)}
          width={520}
          footer={
            <>
              <button className="btn ghost" disabled={bundleBusy} onClick={() => setBundleInspect(null)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                disabled={bundleBusy}
                onClick={() => void handleConfirmImportBundle()}
              >
                {bundleBusy ? t('common.processing') : t('settings.storage.bundleConfirmImport')}
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="muted small">
              {t('settings.storage.bundleMetaInfo', {
                version: bundleInspect.manifest.appVersion,
                time: new Date(bundleInspect.manifest.exportedAt).toLocaleString()
              })}
            </div>
            <div className="kv">
              <div>
                <span>{t('settings.storage.bundleStatCustomGames')}</span>
                <code>{bundleInspect.manifest.stats.customGames}</code>
              </div>
              <div>
                <span>{t('settings.storage.bundleStatMeta')}</span>
                <code>{bundleInspect.manifest.stats.characterMeta}</code>
              </div>
              <div>
                <span>{t('settings.storage.bundleStatCovers')}</span>
                <code>{bundleInspect.manifest.stats.coverFiles}</code>
              </div>
              <div>
                <span>{t('settings.storage.bundleStatModPresets')}</span>
                <code>{bundleInspect.manifest.stats.modPresetFiles}</code>
              </div>
              <div>
                <span>{t('settings.storage.bundleStatRosterPresets')}</span>
                <code>{bundleInspect.manifest.stats.rosterPresets}</code>
              </div>
            </div>
            <label className="check-row-card">
              <input
                type="checkbox"
                checked={preserveExistingPaths}
                onChange={(e) => setPreserveExistingPaths(e.target.checked)}
              />
              <div>
                <div style={{ fontWeight: 600, color: '#f1f5f9' }}>
                  {t('settings.storage.preservePathsLabel')}
                </div>
                <div className="muted small">{t('settings.storage.preservePathsDesc')}</div>
              </div>
            </label>
          </div>
        </Modal>
      ) : null}

      {showF10WarningModal ? (
        <Modal
          title={t('settings.modals.f10WarningTitle')}
          onClose={() => setShowF10WarningModal(false)}
          width={440}
          footer={
            <>
              <button className="btn ghost" onClick={() => setShowF10WarningModal(false)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setShowF10WarningModal(false)
                  updateUi({ autoReloadModToggle: true, autoReloadF10: true })
                }}
              >
                {t('settings.modals.confirmEnable')}
              </button>
            </>
          }
        >
          <div className="danger-confirm-dialog">
            <p>
              {t('settings.modals.f10WarningDesc1', { hotkey: activeReloadDisplay })}
            </p>
            <p className="muted small">
              {t('settings.modals.f10WarningDesc2')}
            </p>
          </div>
        </Modal>
      ) : null}
      {showDisablePresetReloadModal ? (
        <Modal
          title={t('settings.modals.disablePresetReloadTitle')}
          onClose={() => setShowDisablePresetReloadModal(null)}
          width={440}
          footer={
            <>
              <button className="btn ghost" onClick={() => setShowDisablePresetReloadModal(null)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const target = showDisablePresetReloadModal
                  setShowDisablePresetReloadModal(null)
                  if (target === 'modPreset') {
                    updateUi({ autoReloadModPreset: false })
                  } else if (target === 'rosterPreset') {
                    updateUi({ autoReloadRosterPreset: false })
                  }
                }}
              >
                {t('settings.modals.confirmDisable')}
              </button>
            </>
          }
        >
          <div className="danger-confirm-dialog">
            <p>
              {t('settings.modals.disablePresetReloadDesc1')}
            </p>
            <p className="muted small">
              {t('settings.modals.disablePresetReloadDesc2', { hotkey: activeReloadDisplay })}
            </p>
          </div>
        </Modal>
      ) : null}

      {showBenchmarkModal ? (
        <Modal
          title={t('settings.modals.benchmarkTitle')}
          onClose={() => {
            if (benchmarkTimerRef.current) clearInterval(benchmarkTimerRef.current)
            benchmarkTimerRef.current = null
            setShowBenchmarkModal(false)
          }}
          width={460}
          footer={
            benchmarkStatus === 'running' ? (
              <button
                className="btn primary"
                style={{ width: '100%', height: '36px', fontSize: '14px', fontWeight: 600 }}
                onClick={() => {
                  if (benchmarkTimerRef.current) clearInterval(benchmarkTimerRef.current)
                  benchmarkTimerRef.current = null
                  const duration = Math.max(0.1, (Date.now() - benchmarkStartRef.current) / 1000)
                  setBenchmarkElapsed(duration)
                  setBenchmarkStatus('finished')
                }}
              >
                {t('settings.modals.benchmarkStop')}
              </button>
            ) : benchmarkStatus === 'finished' ? (
              <div style={{ display: 'flex', gap: '8px', width: '100%', justifyContent: 'flex-end' }}>
                <button
                  className="btn ghost"
                  onClick={() => {
                    setBenchmarkStatus('idle')
                    setBenchmarkElapsed(0)
                  }}
                >
                  {t('settings.modals.benchmarkRetry')}
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    const rec = Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2))
                    updateUi({ postReloadSyncDelay: rec })
                    setShowBenchmarkModal(false)
                  }}
                >
                  {t('settings.modals.benchmarkApplyBtn', { seconds: Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2)) })}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '8px', width: '100%', justifyContent: 'flex-end' }}>
                <button className="btn ghost" onClick={() => setShowBenchmarkModal(false)}>{t('common.cancel')}</button>
                <button
                  className="btn primary"
                  onClick={async () => {
                    setBenchmarkStatus('running')
                    setBenchmarkElapsed(0)
                    benchmarkStartRef.current = Date.now()
                    benchmarkTimerRef.current = setInterval(() => {
                      setBenchmarkElapsed((Date.now() - benchmarkStartRef.current) / 1000)
                    }, 50)
                    try {
                      await window.moddeck.reloadF10()
                    } catch {
                      // ignore
                    }
                  }}
                >
                  {t('settings.modals.benchmarkStart')}
                </button>
              </div>
            )
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '4px 0' }}>
            {benchmarkStatus === 'idle' ? (
              <>
                <p style={{ margin: 0, lineHeight: 1.6 }}>
                  {t('settings.modals.benchmarkDesc')}
                </p>
                <div style={{ background: 'var(--bg-subtle, rgba(255,255,255,0.04))', padding: '10px 12px', borderRadius: '6px', fontSize: '13px' }}>
                  <strong>{t('settings.modals.benchmarkStepTitle')}</strong>
                  <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.5 }}>
                    <li>{t('settings.modals.benchmarkStep1')}</li>
                    <li>{t('settings.modals.benchmarkStep2')}</li>
                    <li>{t('settings.modals.benchmarkStep3')}</li>
                    <li>{t('settings.modals.benchmarkStep4')}</li>
                  </ol>
                </div>
              </>
            ) : benchmarkStatus === 'running' ? (
              <div style={{ textAlign: 'center', padding: '16px 0' }}>
                <div style={{ fontSize: '13px', color: 'var(--text-muted, #888)', marginBottom: '8px' }}>
                  {t('settings.modals.benchmarkRunning')}
                </div>
                <div style={{ fontSize: '42px', fontWeight: 700, fontFamily: 'monospace', color: 'var(--accent, #6366f1)' }}>
                  {benchmarkElapsed.toFixed(1)}s
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary, #aaa)', marginTop: '8px' }}>
                  {t('settings.modals.benchmarkRunningTip')}
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div style={{ fontSize: '14px', color: 'var(--text-secondary, #aaa)', marginBottom: '4px' }}>
                  {t('settings.modals.benchmarkMeasured')}
                </div>
                <div style={{ fontSize: '32px', fontWeight: 700, fontFamily: 'monospace' }}>
                  {benchmarkElapsed.toFixed(2)} {t('common.secondsUnit')}
                </div>
                <div style={{ margin: '14px 0', padding: '10px', background: 'var(--bg-subtle, rgba(255,255,255,0.04))', borderRadius: '6px' }}>
                  <div style={{ fontSize: '14px' }}>
                    {t('settings.modals.benchmarkRecommended')}<strong style={{ color: 'var(--accent, #6366f1)', fontSize: '16px' }}>{Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2))} {t('common.secondsUnit')}</strong>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                    {t('settings.modals.benchmarkRecommendedDesc', { time: benchmarkElapsed.toFixed(1) })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
