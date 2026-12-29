import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { getEffectiveGameEngine } from '../../shared/types'
import type {
  Bootstrap,
  CharacterConflictSummary,
  CharacterInfo,
  EnvironmentCheck,
  GameConflictAuditReport,
  GameDef,
  GameId,
  GameSnapshot,
  ImportCommitItem,
  ImportParseResult,
  ModInfo,
  SettingsPatch,
  UiSettings,
  UpdateCheckResult
} from '../../shared/types'
import { CreateCharacterModal } from './components/CreateCharacterModal'
import { AddCustomGameModal } from './components/AddCustomGameModal'
import { ConflictAuditModal } from './components/ConflictAuditModal'
import { EditCharacterModal } from './components/EditCharacterModal'
import { Icon } from './components/Icon'
import { ImportPasswordModal, type PasswordPromptItem } from './components/ImportPasswordModal'
import { ImportPreviewModal, type CoverPackImportPlan } from './components/ImportPreviewModal'
import { Modal } from './components/Modal'
import { RosterPresetModal } from './components/RosterPresetModal'
import { CharacterView } from './views/CharacterView'
import { LibraryView } from './views/LibraryView'
import { SettingsView } from './views/SettingsView'
import { errorMessage } from './utils'
import { useI18n, getLocaleGameShortName, getLocaleGameName } from './i18n'
import { cleanupStagedDrops, resolveDroppedItems } from './tauri-bridge'

type View = 'library' | 'character' | 'settings'
type ToastKind = 'ok' | 'err' | 'info'

interface Toast {
  kind: ToastKind
  text: string
}

export default function App() {
  const { t, effectiveLocale } = useI18n()
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null)
  const [booting, setBooting] = useState(true)
  const [fatal, setFatal] = useState<string | null>(null)
  const [view, setView] = useState<View>('library')
  const [settingsTab, setSettingsTab] = useState<'general' | 'games' | 'engines' | 'import' | 'storage' | 'about'>('general')
  const [selected, setSelected] = useState<CharacterInfo | null>(null)
  const [mods, setMods] = useState<ModInfo[]>([])
  const [modsLoading, setModsLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [charQuery, setCharQuery] = useState('')
  const [modQuery, setModQuery] = useState('')
  const [editing, setEditing] = useState<CharacterInfo | null>(null)
  const [creating, setCreating] = useState(false)
  const [customGameModalOpen, setCustomGameModalOpen] = useState(false)
  const [editingCustomGame, setEditingCustomGame] = useState<GameDef | null>(null)
  const [showRosterPresets, setShowRosterPresets] = useState(false)
  const [showConflictAudit, setShowConflictAudit] = useState(false)
  const [auditModalFilter, setAuditModalFilter] = useState<{
    characterFolder?: string | null
    category?: 'all' | 'render' | 'registers' | 'hotkeys'
  } | null>(null)
  const [auditReport, setAuditReport] = useState<GameConflictAuditReport | null>(null)
  const [suppressLaunchConflictWarn, setSuppressLaunchConflictWarn] = useState(false)
  const [pendingLaunch, setPendingLaunch] = useState<{
    kind: 'game' | 'loader'
    loaderMode?: 'quick' | 'gui'
  } | null>(null)
  const [envWarning, setEnvWarning] = useState<EnvironmentCheck | null>(null)
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null)
  const [updatedNotice, setUpdatedNotice] = useState<{ from: string; to: string } | null>(null)
  const [lastUpdateCheck, setLastUpdateCheck] = useState<UpdateCheckResult | null>(null)
  const [updateToastFading, setUpdateToastFading] = useState(false)
  const [updateToastHovered, setUpdateToastHovered] = useState(false)
  const [skipThisUpdate, setSkipThisUpdate] = useState(false)
  const startupUpdateCheckedRef = useRef(false)
  const updateFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const updateHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressStateSyncUntilRef = useRef(0)
  const stateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const auditSeqRef = useRef(0)
  const [auditRev, setAuditRev] = useState(0)
  const [parsedImport, setParsedImport] = useState<{
    result: ImportParseResult
    targetCharacter?: string
  } | null>(null)
  const [passwordPrompt, setPasswordPrompt] = useState<{
    paths: string[]
    targetCharacter?: string
    passwords: Record<string, string>
    items: PasswordPromptItem[]
  } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{
    characterFolder: string
    mods: ModInfo[]
  } | null>(null)
  const [deletingMods, setDeletingMods] = useState(false)
  const [dropActive, setDropActive] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await window.moddeck.bootstrap()
        if (cancelled) return
        setBoot(data)
        setSnapshot(data.snapshot)
        if (data.justUpdatedFrom) {
          setUpdatedNotice({ from: data.justUpdatedFrom, to: data.appVersion })
        }
      } catch (error) {
        if (!cancelled) setFatal(errorMessage(error))
      } finally {
        if (!cancelled) setBooting(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const resetDropActive = () => setDropActive(false)
    const preventFileNav = (event: globalThis.DragEvent) => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) {
        event.preventDefault()
      }
    }
    window.addEventListener('dragover', preventFileNav)
    window.addEventListener('drop', preventFileNav)
    window.addEventListener('drop', resetDropActive, true)
    window.addEventListener('dragend', resetDropActive, true)
    window.addEventListener('blur', resetDropActive)
    return () => {
      window.removeEventListener('dragover', preventFileNav)
      window.removeEventListener('drop', preventFileNav)
      window.removeEventListener('drop', resetDropActive, true)
      window.removeEventListener('dragend', resetDropActive, true)
      window.removeEventListener('blur', resetDropActive)
    }
  }, [])

  function markLocalMutation(bumpAudit = true) {
    suppressStateSyncUntilRef.current = Date.now() + 900
    if (bumpAudit) {
      setAuditRev((n) => n + 1)
    }
  }

  useEffect(() => {
    if (booting) return
    let active = true
    const unsubscribe = window.moddeck.onStateChanged((evt) => {
      if (
        Date.now() < suppressStateSyncUntilRef.current &&
        evt?.gameId &&
        evt.gameId === snapshot?.game.id
      ) {
        return
      }
      if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current)
      stateSyncTimerRef.current = setTimeout(() => {
        stateSyncTimerRef.current = null
        if (!active) return
        void (async () => {
          try {
            if (evt?.gameId && evt.gameId === snapshot?.game.id && evt.characterFolder) {
              const snap = await window.moddeck.scanGame(evt.gameId)
              if (!active || !snap) return
              setSnapshot(snap)
              setAuditRev((n) => n + 1)
              if (selected && selected.folder === evt.characterFolder) {
                const updated =
                  snap.characters.find((entry) => entry.folder === selected.folder) ?? null
                setSelected(updated)
                if (updated) {
                  const nextMods = await window.moddeck.getMods(snap.game.id, updated.folder)
                  if (active) setMods(nextMods)
                } else {
                  setMods([])
                  if (view === 'character') setView('library')
                }
              }
              return
            }
            const data = await window.moddeck.bootstrap()
            if (!active || !data.snapshot) return
            setBoot(data)
            const prevGameId = snapshot?.game.id
            setSnapshot(data.snapshot)
            if (prevGameId && prevGameId !== data.snapshot.game.id) {
              setSelected(null)
              setMods([])
              if (view === 'character') setView('library')
              return
            }
            if (selected) {
              const updated =
                data.snapshot.characters.find((entry) => entry.folder === selected.folder) ?? null
              setSelected(updated)
              if (updated) {
                const nextMods = await window.moddeck.getMods(data.snapshot.game.id, updated.folder)
                if (active) setMods(nextMods)
              } else {
                setMods([])
                if (view === 'character') setView('library')
              }
            }
          } catch {
            // ignore background sync errors
          }
        })()
      }, 120)
    })
    return () => {
      active = false
      if (stateSyncTimerRef.current) {
        clearTimeout(stateSyncTimerRef.current)
        stateSyncTimerRef.current = null
      }
      unsubscribe()
    }
  }, [booting, snapshot?.game.id, selected?.folder, view])

  useEffect(() => {
    if (booting || !snapshot) return
    let lastRefreshAt = 0
    const handleFocusRefresh = () => {
      const now = Date.now()
      if (now - lastRefreshAt < 1000) return
      lastRefreshAt = now
      void (async () => {
        try {
          const snap = await window.moddeck.scanGame(snapshot.game.id)
          if (!snap) return
          setSnapshot(snap)
          if (selected) {
            const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
            setSelected(updated)
            if (updated) {
              setMods(await window.moddeck.getMods(snap.game.id, updated.folder))
            } else {
              setMods([])
            }
          }
        } catch {
          // ignore focus sync errors
        }
      })()
    }
    window.addEventListener('focus', handleFocusRefresh)
    return () => window.removeEventListener('focus', handleFocusRefresh)
  }, [booting, snapshot?.game.id, selected?.folder])

  useEffect(() => {
    if (!boot || !snapshot) return
    if (!boot.settings.ui.envCheckEnabled || boot.settings.ui.envCheckNeverPrompt) {
      setEnvWarning(null)
      return
    }
    let cancelled = false
    window.moddeck
      .checkEnvironment(snapshot.game.id)
      .then((list) => {
        if (cancelled) return
        const activeEngine = getEffectiveGameEngine(snapshot.game, snapshot.settings)
        const active = list.find(
          (item) => item.gameId === snapshot.game.id && (!item.engine || item.engine === activeEngine)
        )
        if (active && activeEngine === 'ue-pak') {
          const hasUeIssue =
            snapshot.modsPathExists &&
            (active.everlightReady === false || (active.conflictingWin64Files?.length ?? 0) > 0)
          setEnvWarning(hasUeIssue ? active : null)
        } else {
          setEnvWarning(active?.status === 'missing-line' ? active : null)
        }
      })
      .catch(() => {
        if (!cancelled) setEnvWarning(null)
      })
    return () => {
      cancelled = true
    }
  }, [
    boot?.settings.ui.envCheckEnabled,
    boot?.settings.ui.envCheckNeverPrompt,
    snapshot?.game.id
  ])

  async function dismissEnvWarning(never: boolean) {
    setEnvWarning(null)
    if (!never) return
    try {
      const next = await window.moddeck.saveSettings({ ui: { envCheckNeverPrompt: true } })
      setBoot((current) => (current ? { ...current, settings: next } : current))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  function clearUpdateToastTimers() {
    if (updateFadeTimerRef.current) {
      clearTimeout(updateFadeTimerRef.current)
      updateFadeTimerRef.current = null
    }
    if (updateHideTimerRef.current) {
      clearTimeout(updateHideTimerRef.current)
      updateHideTimerRef.current = null
    }
  }

  const hasFloatToast = Boolean(
    (availableUpdate && availableUpdate.hasUpdate && availableUpdate.latestVersion) || updatedNotice
  )

  function closeUpdateToast() {
    clearUpdateToastTimers()
    setUpdateToastFading(false)
    setUpdateToastHovered(false)
    setAvailableUpdate(null)
    setUpdatedNotice(null)
  }

  async function toggleSkipUpdateVersion(checked: boolean) {
    setSkipThisUpdate(checked)
    const ver = checked ? availableUpdate?.latestVersion?.trim() || '' : ''
    try {
      const next = await window.moddeck.saveSettings({ ui: { ignoredUpdateVersion: ver } })
      setBoot((current) => (current ? { ...current, settings: next } : current))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  useEffect(() => {
    if (booting || startupUpdateCheckedRef.current) return
    startupUpdateCheckedRef.current = true
    if (!boot?.settings.ui.autoCheckUpdates) return
    let cancelled = false
    let settled = false
    window.moddeck
      .checkAppUpdate(
        boot.settings.ui.updateMirrorMode,
        boot.settings.ui.updateCustomMirror,
        boot.settings.ui.includePrereleases === true
      )
      .then((res) => {
        settled = true
        if (cancelled) return
        setLastUpdateCheck(res)
        if (res.ok && res.hasUpdate && res.latestVersion) {
          const normVer = (v?: string) => (v || '').trim().replace(/^v/i, '').toLowerCase()
          const ignoredVer = normVer(boot.settings.ui.ignoredUpdateVersion)
          const remoteVer = normVer(res.latestVersion)
          if (ignoredVer !== remoteVer) {
            setSkipThisUpdate(false)
            setUpdateToastFading(false)
            setAvailableUpdate(res)
          }
        }
      })
      .catch(() => {
        settled = true
      })
    return () => {
      cancelled = true
      if (!settled) startupUpdateCheckedRef.current = false
    }
  }, [booting])

  useEffect(() => {
    clearUpdateToastTimers()
    if (!hasFloatToast || updateToastHovered) {
      if (updateToastHovered) setUpdateToastFading(false)
      return
    }
    updateFadeTimerRef.current = setTimeout(() => {
      setUpdateToastFading(true)
      updateHideTimerRef.current = setTimeout(() => {
        setAvailableUpdate(null)
        setUpdatedNotice(null)
        setUpdateToastFading(false)
      }, 450)
    }, 10000)
    return clearUpdateToastTimers
  }, [hasFloatToast, updateToastHovered])

  function notify(text: string, kind: ToastKind = 'ok') {
    setToast({ kind, text })
  }

  async function loadModsFor(gameId: GameId, character: CharacterInfo) {
    setModsLoading(true)
    try {
      setMods(await window.moddeck.getMods(gameId, character.folder))
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setModsLoading(false)
    }
  }

  async function refreshSnapshot(gameId: GameId): Promise<GameSnapshot> {
    const snap = await window.moddeck.scanGame(gameId)
    if (!snap) throw new Error(t('common.scanFailed'))
    setSnapshot(snap)
    return snap
  }

  async function toggleOnlyShowConfigured() {
    if (!boot) return
    const nextVal = !boot.settings.onlyShowConfiguredGames
    try {
      const res = await window.moddeck.setOnlyShowConfiguredGames(nextVal)
      if (res.ok) {
        setBoot((prev) =>
          prev
            ? {
                ...prev,
                settings: {
                  ...prev.settings,
                  onlyShowConfiguredGames: res.onlyShowConfiguredGames
                }
              }
            : prev
        )
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function handleCustomGameSuccess(snap: GameSnapshot) {
    setCustomGameModalOpen(false)
    setEditingCustomGame(null)
    const nextBoot = await window.moddeck.bootstrap()
    setBoot(nextBoot)
    setSnapshot(snap)
    setView('library')
    setSelected(null)
    setMods([])
    setCharQuery('')
    notify(t('customGame.saveSuccess', { name: getLocaleGameName(snap.game, effectiveLocale) }))
  }

  async function handleDeleteCustomGame(gameId: string) {
    const res = await window.moddeck.deleteCustomGame(gameId)
    if (!res.ok) {
      throw new Error(res.error || 'Failed to delete game')
    }
    setCustomGameModalOpen(false)
    setEditingCustomGame(null)
    const nextBoot = await window.moddeck.bootstrap()
    setBoot(nextBoot)
    if (res.snapshot) {
      setSnapshot(res.snapshot)
      setView('library')
      setSelected(null)
      setMods([])
    }
    notify(t('customGame.deleteSuccess'))
  }

  async function syncSelected(snap: GameSnapshot) {
    if (!selected) return
    const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
    setSelected(updated)
    if (updated) await loadModsFor(snap.game.id, updated)
  }

  async function switchGame(gameId: GameId) {
    if (!snapshot) return
    if (gameId === snapshot.game.id) {
      setView('library')
      return
    }
    try {
      const snap = await window.moddeck.switchGame(gameId)
      if (snap) {
        setSnapshot(snap)
        setView('library')
        setSelected(null)
        setMods([])
        setCharQuery('')
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function openCharacter(character: CharacterInfo) {
    if (!snapshot) return
    setSelected(character)
    setView('character')
    setModQuery('')
    await loadModsFor(snapshot.game.id, character)
  }

  async function toggleMod(mod: ModInfo, exclusive = false) {
    if (!selected || !snapshot) return
    const gameId = snapshot.game.id
    const originalFolder = mod.folderName
    const enable = !mod.enabled
    const isUePak = getEffectiveGameEngine(snapshot.game, snapshot.settings) === 'ue-pak'

    setMods((list) =>
      list.map((item) =>
        item.folderName === originalFolder
          ? {
              ...item,
              enabled: enable,
              folderName: isUePak ? item.folderName : enable ? item.name : `DISABLED_${item.name}`
            }
          : item
      )
    )

    try {
      markLocalMutation(true)
      const result = await window.moddeck.toggleMod(
        gameId,
        selected.folder,
        originalFolder,
        enable,
        exclusive
      )
      if (!result.ok) {
        notify(result.error || t('common.switchFailed'), 'err')
        await loadModsFor(gameId, selected)
        return
      }
      if (result.requiresRestart) {
        notify(t('engine.restartRequiredToast'), 'info')
      }
      if (exclusive) await loadModsFor(gameId, selected)
      const snap = await refreshSnapshot(gameId)
      const updated = snap.characters.find((entry) => entry.folder === selected.folder)
      if (updated) setSelected(updated)
    } catch (error) {
      notify(errorMessage(error), 'err')
      await loadModsFor(gameId, selected)
    }
  }

  function requestDeleteMod(mod: ModInfo) {
    if (!selected || !snapshot) return
    setPendingDelete({ characterFolder: selected.folder, mods: [mod] })
  }

  function requestDeleteMods(targetMods: ModInfo[]) {
    if (!selected || !snapshot || targetMods.length === 0) return
    setPendingDelete({ characterFolder: selected.folder, mods: targetMods })
  }

  async function confirmDeleteMods() {
    if (!pendingDelete || !snapshot || deletingMods) return
    setDeletingMods(true)
    const { characterFolder, mods: targets } = pendingDelete
    const folders = targets.map((m) => m.folderName)
    const targetFolderSet = new Set(folders)
    try {
      markLocalMutation(true)
      const result = await window.moddeck.deleteMods(
        snapshot.game.id,
        characterFolder,
        folders
      )
      if (!result.ok) {
        notify(result.error || t('common.deleteFailed'), 'err')
        return
      }
      setPendingDelete(null)
      setMods((list) => list.filter((item) => !targetFolderSet.has(item.folderName)))
      const snap = await refreshSnapshot(snapshot.game.id)
      if (selected && selected.folder === characterFolder) {
        const updated = snap.characters.find((entry) => entry.folder === selected.folder)
        if (updated) setSelected(updated)
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setDeletingMods(false)
    }
  }

  async function openModFolder(mod: ModInfo) {
    if (!selected || !snapshot) return
    const result = await window.moddeck.openModFolder(
      snapshot.game.id,
      selected.folder,
      mod.folderName
    )
    if (!result.ok && result.error) notify(result.error, 'err')
  }

  async function openImportPreview(
    paths: string[],
    targetCharacter?: string,
    passwords: Record<string, string> = {}
  ) {
    if (!snapshot || paths.length === 0) return
    if (!snapshot.modsPathExists) {
      void cleanupStagedDrops(paths)
      notify(t('common.modsDirNotConfigured'), 'err')
      return
    }
    setBusy(true)
    try {
      const parsed = await window.moddeck.importParse({
        gameId: snapshot.game.id,
        paths,
        targetCharacter,
        passwords
      })
      const pwdErrors = parsed.errors.filter(
        (err) => err.code === 'PASSWORD_REQUIRED' || err.code === 'WRONG_PASSWORD'
      )
      if (pwdErrors.length > 0) {
        if (parsed.sessionId) {
          await window.moddeck.importDiscard(parsed.sessionId).catch(() => undefined)
        }
        setPasswordPrompt({
          paths,
          targetCharacter,
          passwords,
          items: pwdErrors.map((err) => ({
            source: err.source,
            sourcePath: err.sourcePath || err.source,
            wrongPassword: err.code === 'WRONG_PASSWORD'
          }))
        })
        return
      }
      setPasswordPrompt(null)
      if (parsed.candidates.length === 0 && (parsed.coverPacks?.length ?? 0) === 0) {
        await window.moddeck.importDiscard(parsed.sessionId)
        void cleanupStagedDrops(paths)
        const msg = parsed.errors[0]?.message || t('common.noModsFoundInImport')
        notify(msg, 'err')
        return
      }
      setParsedImport({ result: parsed, targetCharacter })
    } catch (error) {
      void cleanupStagedDrops(paths)
      notify(errorMessage(error), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function runImport(kind: 'files' | 'folder') {
    if (!snapshot) return
    const paths =
      kind === 'files'
        ? await window.moddeck.pickImportFiles()
        : await window.moddeck.pickImportFolders()
    if (!paths || paths.length === 0) return
    const targetCharacter = view === 'character' && selected ? selected.folder : undefined
    await openImportPreview(paths, targetCharacter)
  }

  async function commitParsedImport(
    items: ImportCommitItem[],
    coverPackPlans: CoverPackImportPlan[] = []
  ) {
    if (!snapshot || !parsedImport) return
    const gameId = snapshot.game.id
    const sessionId = parsedImport.result.sessionId
    const activeCoverPlans = coverPackPlans.filter((p) => p.enabled)
    setBusy(true)
    try {
      let importedMods = 0
      let failedCount = 0
      let firstError: string | undefined
      let totalCoversMatched = 0
      let totalCoversSkipped = 0

      // Commit cover packs BEFORE importCommit so importCommit cleaning session.drop_dirs
      // never deletes a staged cover pack ZIP before commitCoverPack finishes reading it.
      for (const plan of activeCoverPlans) {
        if (plan.selections.length === 0) continue
        const res = await window.moddeck.commitCoverPack(plan.zipPath, plan.selections)
        if (!res.ok) {
          failedCount += 1
          firstError = firstError ?? res.error
        } else {
          totalCoversMatched += res.matchedCount
          totalCoversSkipped += res.skippedCount
        }
      }

      if (items.length > 0) {
        const result = await window.moddeck.importCommit({
          sessionId,
          gameId,
          items
        })
        importedMods = result.importedMods
        const failed = result.items.filter((item) => !item.ok)
        failedCount += failed.length
        firstError = firstError ?? failed[0]?.message
        if (result.importedMods > 0) {
          const created =
            result.createdCharacters.length > 0
              ? t('common.createdCharactersSummary', { chars: result.createdCharacters.join('、') })
              : ''
          const affected = result.affectedGames ?? []
          const hasOtherGame = affected.some((gid) => gid !== gameId)
          if (hasOtherGame) {
            const gameNames = affected
              .map((gid) => {
                const gDef = boot?.games.find((g) => g.id === gid)
                return gDef ? getLocaleGameShortName(gDef, effectiveLocale) : gid
              })
              .join('、')
            notify(
              t('common.importedModsMultiGameSummary', {
                count: result.importedMods,
                games: gameNames,
                created
              })
            )
          } else {
            notify(t('common.importedModsSummary', { count: result.importedMods, created }))
          }
        }
      } else {
        await window.moddeck.importDiscard(sessionId).catch(() => undefined)
      }

      setParsedImport(null)
      if (activeCoverPlans.length > 0 && failedCount === 0) {
        if (totalCoversMatched > 0 || importedMods === 0) {
          notify(
            t('importModal.coverPackCommittedToast', {
              matched: totalCoversMatched,
              skipped: totalCoversSkipped
            }),
            totalCoversMatched > 0 ? 'ok' : 'info'
          )
        }
      }
      if (failedCount > 0) {
        notify(firstError || t('common.someImportsFailed'), 'err')
      } else if (importedMods === 0 && activeCoverPlans.length === 0) {
        notify(t('common.noContentImported'), 'info')
      }
      const snap = await refreshSnapshot(gameId)
      if (view === 'character' && selected) {
        const updated = snap.characters.find((entry) => entry.folder === selected.folder)
        if (updated) {
          setSelected(updated)
          await loadModsFor(gameId, updated)
        }
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function cancelParsedImport() {
    if (!parsedImport) return
    const sessionId = parsedImport.result.sessionId
    setParsedImport(null)
    await window.moddeck.importDiscard(sessionId).catch(() => undefined)
  }

  async function handleAutoCategorizeUeMods() {
    if (!snapshot) return
    setBusy(true)
    try {
      markLocalMutation(true)
      const res = await window.moddeck.autoCategorizeUeMods(snapshot.game.id)
      const nextSnap = await refreshSnapshot(snapshot.game.id)
      const stillUncat = nextSnap.characters.find((c) => c.folder === '_uncategorized')
      if (stillUncat) {
        setSelected(stillUncat)
        await loadModsFor(snapshot.game.id, stillUncat)
      } else {
        setSelected(null)
        setView('library')
      }
      if (!res.ok) {
        notify(res.error || t('common.operationFailed'), 'err')
      } else if (res.movedCount > 0) {
        notify(
          t('character.autoCategorizeSuccess', {
            moved: res.movedCount,
            skipped: res.skippedCount
          }),
          'ok'
        )
      } else {
        notify(t('character.autoCategorizeNone'), 'info')
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function handleNormalizeFolders(targetLocale: string) {
    if (!snapshot) return
    setBusy(true)
    try {
      const res = await window.moddeck.normalizeCharacterFolders(snapshot.game.id, targetLocale)
      await refreshSnapshot(snapshot.game.id)
      if (!res.ok) {
        notify(res.error || t('common.operationFailed'), 'err')
      } else if (res.renamedCount > 0) {
        notify(
          res.mergedCount > 0
            ? t('library.normalizeSuccessWithMerge', {
                renamed: res.renamedCount,
                merged: res.mergedCount
              })
            : t('library.normalizeSuccess', { renamed: res.renamedCount }),
          'ok'
        )
      } else {
        notify(t('library.normalizeNone'), 'info')
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function handleMoveMod(mod: ModInfo, dstGameId: GameId, dstCharacter: string) {
    if (!snapshot || !selected) return
    const srcGameId = snapshot.game.id
    const srcChar = selected.folder
    setBusy(true)
    try {
      markLocalMutation(true)
      const res = await window.moddeck.moveMod(srcGameId, srcChar, mod.folderName, dstGameId, dstCharacter)
      if (!res.ok) {
        notify(res.error || t('common.operationFailed'), 'err')
        return
      }
      const dstGameDef = boot?.games.find((g) => g.id === dstGameId)
      const dstGameName = dstGameDef ? getLocaleGameShortName(dstGameDef, effectiveLocale) : dstGameId
      notify(
        dstGameId === srcGameId
          ? t('common.movedModSuccess', { name: mod.name, character: dstCharacter })
          : t('common.movedModCrossGameSuccess', {
              name: mod.name,
              game: dstGameName,
              character: dstCharacter
            }),
        'ok'
      )
      const nextSnap = await refreshSnapshot(srcGameId)
      const stillChar = nextSnap.characters.find((c) => c.folder === srcChar)
      if (stillChar) {
        setSelected(stillChar)
        await loadModsFor(srcGameId, stillChar)
      } else {
        setSelected(null)
        setView('library')
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      setBusy(false)
    }
  }

  function isExternalFileDrag(event: DragEvent<HTMLElement>): boolean {
    return Array.from(event.dataTransfer.types).includes('Files')
  }

  function isDetailPanelTarget(target: EventTarget | null): boolean {
    return target instanceof Element && Boolean(target.closest('.detail-panel'))
  }

  function isMainImportBlocked(target: EventTarget | null): boolean {
    return Boolean(
      view === 'settings' ||
        editing ||
        creating ||
        customGameModalOpen ||
        showRosterPresets ||
        parsedImport ||
        isDetailPanelTarget(target)
    )
  }

  function handleMainDragOverCapture(event: DragEvent<HTMLElement>) {
    if (dropActive && isMainImportBlocked(event.target)) {
      setDropActive(false)
    }
  }

  function handleMainDragOver(event: DragEvent<HTMLElement>) {
    if (isMainImportBlocked(event.target)) {
      if (dropActive) setDropActive(false)
      return
    }
    if (!isExternalFileDrag(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!dropActive) setDropActive(true)
  }

  function handleMainDragLeave(event: DragEvent<HTMLElement>) {
    if (!dropActive) return
    const related = event.relatedTarget as Node | null
    if (related && isDetailPanelTarget(related)) {
      setDropActive(false)
      return
    }
    if (related && event.currentTarget.contains(related)) return
    setDropActive(false)
  }

  async function handleMainDrop(event: DragEvent<HTMLElement>) {
    if (isMainImportBlocked(event.target)) {
      if (dropActive) setDropActive(false)
      return
    }
    if (!isExternalFileDrag(event)) return
    event.preventDefault()
    setDropActive(false)
    setBusy(true)
    let paths: string[] = []
    let tooLarge = false
    try {
      const resolved = await resolveDroppedItems(event.dataTransfer)
      paths = resolved.paths
      tooLarge = Boolean(resolved.tooLarge)
    } catch (error) {
      notify(errorMessage(error), 'err')
    } finally {
      if (paths.length === 0) setBusy(false)
    }
    if (tooLarge) {
      notify(t('common.dropTooLarge'), 'err')
      return
    }
    if (paths.length === 0) return
    const targetCharacter = view === 'character' && selected ? selected.folder : undefined
    void openImportPreview(paths, targetCharacter)
  }

  async function saveCharacterMeta(patch: {
    displayName?: string
    aliases?: string[]
    order?: number
  }) {
    if (!selected || !snapshot) return
    try {
      const snap = await window.moddeck.updateCharacterMeta(
        snapshot.game.id,
        selected.folder,
        patch
      )
      if (snap) {
        setSnapshot(snap)
        const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
        setSelected(updated)
      }
      setEditing(null)
      notify(t('common.characterSaved'))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function resetCharacterMeta() {
    if (!selected || !snapshot) return
    try {
      const snap = await window.moddeck.resetCharacterMeta(
        snapshot.game.id,
        selected.folder
      )
      if (snap) {
        setSnapshot(snap)
        const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
        setSelected(updated)
      }
      setEditing(null)
      notify(t('common.restoredDefault'))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function changeCover() {
    if (!selected || !snapshot) return
    try {
      const result = await window.moddeck.setCharacterCover(snapshot.game.id, selected.folder)
      if (!result.ok) {
        if (result.error !== '已取消' && result.error !== 'Canceled') notify(result.error || t('common.setCoverFailed'), 'err')
        return
      }
      const snap = await refreshSnapshot(snapshot.game.id)
      const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
      setSelected(updated)
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function saveCharacterCoverData(dataUrl: string) {
    if (!selected || !snapshot) return
    const snap = await window.moddeck.saveCharacterCoverData(
      snapshot.game.id,
      selected.folder,
      dataUrl
    )
    if (snap) {
      setSnapshot(snap)
      const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
      setSelected(updated)
      setEditing(updated)
    }
    notify(t('common.coverSaved'))
  }

  async function removeCharacterCover() {
    if (!selected || !snapshot) return
    const snap = await window.moddeck.clearCharacterCover(snapshot.game.id, selected.folder)
    if (snap) {
      setSnapshot(snap)
      const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
      setSelected(updated)
      setEditing(updated)
    }
    notify(t('common.coverRemoved'))
  }

  async function createCharacter(input: {
    folder: string
    displayName?: string
    aliases?: string[]
    kind?: 'character' | 'utility'
  }) {
    if (!snapshot) return
    const snap = await window.moddeck.createCharacter(snapshot.game.id, input)
    if (!snap) return
    setSnapshot(snap)
    setCreating(false)
    const created = snap.characters.find((entry) => entry.folder === input.folder) ?? null
    if (created) {
      setSelected(created)
      setView('character')
      await loadModsFor(snap.game.id, created)
    }
    notify(t('common.characterCreated', { name: created?.displayName || input.folder }))
  }

  async function setModsEnabled(folders: string[], enable: boolean) {
    if (!selected || !snapshot) return
    try {
      markLocalMutation(true)
      const result = await window.moddeck.setModsEnabled(
        snapshot.game.id,
        selected.folder,
        folders,
        enable
      )
      if (!result.ok) {
        notify(result.error || t('common.batchOpFailed'), 'err')
      } else if (result.requiresRestart) {
        notify(t('engine.restartRequiredToast'), 'info')
      }
      await loadModsFor(snapshot.game.id, selected)
      const snap = await refreshSnapshot(snapshot.game.id)
      const updated = snap.characters.find((entry) => entry.folder === selected.folder)
      if (updated) setSelected(updated)
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function changeModSelectMode(value: UiSettings['modSelectMode']) {
    if (!snapshot || !selected) return
    try {
      const snap = await window.moddeck.updateCharacterMeta(
        snapshot.game.id,
        selected.folder,
        { selectMode: value }
      )
      if (snap) {
        setSnapshot(snap)
        const updated = snap.characters.find((entry) => entry.folder === selected.folder) ?? null
        if (updated) setSelected(updated)
      }
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function saveSettings(patch: SettingsPatch) {
    const next = await window.moddeck.saveSettings(patch)
    setBoot((current) => (current ? { ...current, settings: next } : current))
    const snap = await window.moddeck.scanGame(next.activeGameId)
    setSnapshot(snap)
    if (view === 'character') {
      setView('library')
      setSelected(null)
      setMods([])
    }
  }

  async function changeCharacterSort(value: UiSettings['sortCharacters']) {
    try {
      const next = await window.moddeck.saveSettings({ ui: { sortCharacters: value } })
      setBoot((current) => (current ? { ...current, settings: next } : current))
      if (snapshot) await refreshSnapshot(snapshot.game.id)
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function changeModSort(value: UiSettings['sortMods']) {
    try {
      const next = await window.moddeck.saveSettings({ ui: { sortMods: value } })
      setBoot((current) => (current ? { ...current, settings: next } : current))
      if (snapshot && selected) await loadModsFor(snapshot.game.id, selected)
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function changeCharacterFilter(value: UiSettings['characterFilter']) {
    try {
      const next = await window.moddeck.saveSettings({ ui: { characterFilter: value } })
      setBoot((current) => (current ? { ...current, settings: next } : current))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  const auditSignature = useMemo(() => {
    if (!snapshot?.modsPathExists) return ''
    const perChar = snapshot.characters
      .map((c) => `${c.folder}:${c.modCount}:${c.enabledCount}`)
      .join('|')
    return `${snapshot.game.id}#${snapshot.totalMods}#${snapshot.enabledMods}#${perChar}`
  }, [snapshot])

  useEffect(() => {
    if (!snapshot?.modsPathExists) {
      setAuditReport(null)
      return
    }
    const targetGameId = snapshot.game.id
    const seq = ++auditSeqRef.current
    const timer = setTimeout(() => {
      window.moddeck
        .auditGameConflicts(targetGameId)
        .then((report) => {
          if (auditSeqRef.current === seq) {
            setAuditReport(report)
          }
        })
        .catch(() => {
          if (auditSeqRef.current === seq) {
            setAuditReport(null)
          }
        })
    }, 350)
    return () => {
      clearTimeout(timer)
    }
  }, [auditSignature, auditRev, snapshot?.game.id, snapshot?.modsPathExists])

  function openConflictAudit(
    characterFolder?: string,
    category: 'all' | 'render' | 'registers' | 'hotkeys' = 'all'
  ) {
    setAuditModalFilter({
      characterFolder: characterFolder ?? null,
      category
    })
    setShowConflictAudit(true)
  }

  const { conflictByCharacter, globalConflictSeverity, activeConflictCount } = useMemo(() => {
    if (!auditReport || !snapshot || auditReport.gameId !== snapshot.game.id) {
      return {
        conflictByCharacter: {} as Record<string, CharacterConflictSummary>,
        globalConflictSeverity: null as 'high' | 'warning' | null,
        activeConflictCount: 0
      }
    }
    const byChar: Record<string, CharacterConflictSummary> = {}
    const ensureChar = (folder: string): CharacterConflictSummary => {
      let existing = byChar[folder]
      if (!existing) {
        existing = {
          intraRenderHighCount: 0,
          intraRenderWarnCount: 0,
          crossRenderHighCount: 0,
          crossRenderWarnCount: 0,
          crossRenderNonRegCount: 0,
          crossRegisterCount: 0,
          crossRenderSamples: [],
          intraHotkeyCount: 0,
          crossHotkeyCount: 0,
          hotkeyKeys: [],
          hasAny: false
        }
        byChar[folder] = existing
      }
      return existing
    }

    let hasHigh = auditReport.summary.high > 0
    let hasWarning = auditReport.summary.warning > 0
    for (const item of auditReport.items) {
      if (item.severity !== 'high' && item.severity !== 'warning') continue
      if (item.severity === 'high') hasHigh = true
      if (item.severity === 'warning') hasWarning = true

      if (item.category === 'hotkey-collision') {
        const isIntra = item.scope === 'intra'
        const charsSeen = new Set<string>()
        for (const loc of item.locations) {
          if (!loc.characterFolder) continue
          if (!isIntra && loc.unguarded === false) continue
          if (charsSeen.has(loc.characterFolder)) continue
          charsSeen.add(loc.characterFolder)
          const summary = ensureChar(loc.characterFolder)
          summary.hasAny = true
          if (isIntra) {
            summary.hotkeyScope = 'intra'
            summary.intraHotkeyCount += 1
          } else {
            if (!summary.hotkeyScope) summary.hotkeyScope = 'cross'
            summary.crossHotkeyCount += 1
          }
          if (item.hotkey && !summary.hotkeyKeys.includes(item.hotkey)) {
            summary.hotkeyKeys.push(item.hotkey)
          }
        }
        continue
      }

      const isIntra = item.scope === 'intra'
      const charsSeen = new Set<string>()
      for (const loc of item.locations) {
        if (!loc.characterFolder || charsSeen.has(loc.characterFolder)) continue
        charsSeen.add(loc.characterFolder)
        const summary = ensureChar(loc.characterFolder)
        summary.hasAny = true
        if (isIntra) {
          if (item.severity === 'high') {
            summary.borderSeverity = 'high'
            summary.intraRenderHighCount += 1
          } else {
            if (summary.borderSeverity !== 'high') summary.borderSeverity = 'warning'
            summary.intraRenderWarnCount += 1
          }
        } else {
          if (item.severity === 'high') {
            summary.crossRenderSeverity = 'high'
            summary.crossRenderHighCount += 1
          } else {
            if (summary.crossRenderSeverity !== 'high') summary.crossRenderSeverity = 'warning'
            summary.crossRenderWarnCount += 1
          }
          if (item.category === 'iniparams-contention') {
            summary.crossRegisterCount += 1
          } else {
            summary.crossRenderNonRegCount += 1
          }
          if (!summary.crossRenderSamples.includes(item.message)) {
            summary.crossRenderSamples.push(item.message)
          }
        }
      }
    }
    const globalSev: 'high' | 'warning' | null = hasHigh ? 'high' : hasWarning ? 'warning' : null
    return {
      conflictByCharacter: byChar,
      globalConflictSeverity: globalSev,
      activeConflictCount: auditReport.summary.high + auditReport.summary.warning
    }
  }, [auditReport, snapshot])

  const launchBlockingAuditItems = useMemo(() => {
    if (!auditReport || !snapshot || auditReport.gameId !== snapshot.game.id) return []
    return auditReport.items.filter(
      (item) =>
        item.category !== 'hotkey-collision' &&
        (item.severity === 'high' || item.severity === 'warning')
    )
  }, [auditReport, snapshot])

  async function launchConfigured(
    kind: 'game' | 'loader',
    bypassGuard = false,
    loaderMode: 'quick' | 'gui' = 'quick'
  ) {
    if (!snapshot) return
    if (!bypassGuard && !suppressLaunchConflictWarn && snapshot.modsPathExists) {
      try {
        const report =
          auditReport && auditReport.gameId === snapshot.game.id
            ? auditReport
            : await window.moddeck.auditGameConflicts(snapshot.game.id)
        setAuditReport(report)
        const blocking = report.items.filter(
          (item) =>
            item.category !== 'hotkey-collision' &&
            (item.severity === 'high' || item.severity === 'warning')
        )
        if (blocking.length > 0) {
          setPendingLaunch({ kind, loaderMode })
          return
        }
      } catch {
        // Proceed if audit check itself errors out
      }
    }
    try {
      const result =
        kind === 'game'
          ? await window.moddeck.launchGame(snapshot.game.id)
          : await window.moddeck.launchLoader(snapshot.game.id, loaderMode)
      if (!result.ok) notify(result.error || t('common.startupFailed'), 'err')
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function reorderCharacters(folders: string[]) {
    if (!snapshot) return
    try {
      const result = await window.moddeck.reorderCharacters(snapshot.game.id, folders)
      if (!result.ok) {
        notify(result.error || t('common.sortSaveFailed'), 'err')
        return
      }
      await refreshSnapshot(snapshot.game.id)
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function reorderMods(folders: string[]) {
    if (!snapshot || !selected) return
    try {
      const result = await window.moddeck.reorderMods(
        snapshot.game.id,
        selected.folder,
        folders
      )
      if (!result.ok) {
        notify(result.error || t('common.sortSaveFailed'), 'err')
        return
      }
      setMods(await window.moddeck.getMods(snapshot.game.id, selected.folder))
    } catch (error) {
      notify(errorMessage(error), 'err')
    }
  }

  async function openCharacterFolder() {
    if (!selected || !snapshot) return
    const result = await window.moddeck.openCharacterFolder(
      snapshot.game.id,
      selected.folder
    )
    if (!result.ok && result.error) notify(result.error, 'err')
  }

  if (booting) {
    return (
      <div className="boot-screen">
        <div className="brand-mark large">M</div>
        <div className="spinner" />
        <p className="muted">{t('common.readingLibrary')}</p>
      </div>
    )
  }

  if (fatal || !boot || !snapshot) {
    return (
      <div className="boot-screen">
        <div className="brand-mark large">M</div>
        <h2>{t('common.startupFailed')}</h2>
        <p className="muted">{fatal || t('common.startupFailed')}</p>
        <button className="btn" onClick={() => window.location.reload()}>{t('common.retry')}</button>
      </div>
    )
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">M</div>
          <div>
            <strong>ModDeck</strong>
            <span>{t('sidebar.localModManager')}</span>
          </div>
        </div>

        <div className="side-label">
          <span>{t('sidebar.games')}</span>
          <div className="side-label-actions">
            <button
              type="button"
              className={`side-tiny-btn${boot.settings.onlyShowConfiguredGames ? ' active' : ''}`}
              title={boot.settings.onlyShowConfiguredGames ? t('sidebar.showAllGames') : t('sidebar.showConfiguredOnly')}
              onClick={() => void toggleOnlyShowConfigured()}
            >
              <Icon name="filter" size={13} />
            </button>
            <button
              type="button"
              className="side-tiny-btn"
              title={t('sidebar.addCustomGame')}
              onClick={() => {
                setEditingCustomGame(null)
                setCustomGameModalOpen(true)
              }}
            >
              <Icon name="plus" size={13} />
            </button>
          </div>
        </div>
        <nav className="game-nav">
          {boot.games
            .filter((game) => {
              if (snapshot.game.id === game.id) return true
              if (boot.settings.hiddenGameIds?.includes(game.id)) return false
              if (boot.settings.onlyShowConfiguredGames) {
                const gameSetting = boot.settings.games[game.id]
                return Boolean(gameSetting?.modsPath?.trim())
              }
              return true
            })
            .map((game) => {
              const active = snapshot.game.id === game.id
              return (
                <button
                  key={game.id}
                  className={`game-nav-item${active ? ' active' : ''}`}
                  onClick={() => void switchGame(game.id)}
                  style={active ? { borderColor: `${game.accent}55` } : undefined}
                  role="radio"
                  aria-checked={active}
                  title={active ? t('sidebar.currentGame') : t('sidebar.switchToGame', { game: getLocaleGameName(game, effectiveLocale) })}
                >
                  <span className="dot" style={{ background: game.accent }} />
                  <span className="grow">{getLocaleGameShortName(game, effectiveLocale)}</span>
                  {game.isCustom ? (
                    <span className="game-badge-custom" title={t('customGame.customBadge')}>
                      {t('customGame.customTag')}
                    </span>
                  ) : null}
                  {active ? (
                    <span className="game-count">
                      {snapshot.totalMods}
                    </span>
                  ) : null}
                </button>
              )
            })}
        </nav>

        <div className="sidebar-foot">
          <button
            className={`side-action${view === 'settings' ? ' active' : ''}`}
            onClick={() => { setSettingsTab('general'); setView('settings'); }}
          >
            <Icon name="settings" size={17} />
            {t('sidebar.settings')}
          </button>
          <div className="version">v{boot.appVersion} · MIT</div>
        </div>
      </aside>

      <main
        className={`main${dropActive ? ' is-drop-active' : ''}`}
        onDragOverCapture={handleMainDragOverCapture}
        onDragOver={handleMainDragOver}
        onDragLeave={handleMainDragLeave}
        onDrop={handleMainDrop}
      >
        {dropActive ? (
          <div className="drop-indicator">
            <div className="drop-indicator-box">
              <Icon name="upload" size={28} />
              <strong>
                {view === 'character' && selected
                  ? t('common.dropToImportCharacter', { name: selected.displayName })
                  : t('common.dropToImportGame', { game: getLocaleGameShortName(snapshot.game, effectiveLocale) })}
              </strong>
              <span>{t('common.dropSupportHint')}</span>
            </div>
          </div>
        ) : null}
        {envWarning ? (
          <div className="env-banner">
            <div className="env-banner-main">
              <Icon name="box" size={18} />
              <div>
                <strong>
                  {envWarning.engine === 'ue-pak'
                    ? t('common.ueNoticeTitle')
                    : t('common.efmiNoticeTitle')}
                </strong>
                <span>
                  {envWarning.engine === 'ue-pak'
                    ? (envWarning.conflictingWin64Files?.length ?? 0) > 0
                      ? t('common.ueWin64Conflict', {
                          files: envWarning.conflictingWin64Files!.join(', ')
                        })
                      : t('common.ueEverlightMissing')
                    : envWarning.detail || t('common.efmiNoticeDefault')}
                </span>
              </div>
            </div>
            <div className="env-banner-actions">
              <button
                className="btn ghost small-btn"
                onClick={() =>
                  void window.moddeck.openEnvironmentFolder(envWarning.gameId, envWarning.engine)
                }
              >{t('common.openDir')}</button>
              <button
                className="btn ghost small-btn"
                onClick={() => {
                  setEnvWarning(null)
                  setSettingsTab('engines'); setView('settings');
                }}
              >{t('sidebar.settings')}</button>
              <button
                className="btn ghost small-btn"
                onClick={() => void dismissEnvWarning(true)}
                title={t('common.dontShowAgainTip')}
              >{t('common.dontShowAgain')}</button>
              <button
                className="icon-btn"
                onClick={() => void dismissEnvWarning(false)}
                title={t('common.closeThisTime')}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          </div>
        ) : null}
        {view === 'settings' ? (
          <SettingsView
            games={boot.games}
            settings={boot.settings}
            initialTab={settingsTab}
            initialUpdateCheck={lastUpdateCheck}
            onSave={saveSettings}
            onNotify={notify}
            onAddCustomGame={() => {
              setEditingCustomGame(null)
              setCustomGameModalOpen(true)
            }}
            onEditCustomGame={(game) => {
              setEditingCustomGame(game)
              setCustomGameModalOpen(true)
            }}
            onDeleteCustomGame={handleDeleteCustomGame}
          />
        ) : view === 'character' && selected ? (
          <CharacterView
            game={snapshot.game}
            engine={getEffectiveGameEngine(snapshot.game, snapshot.settings)}
            character={selected}
            mods={mods}
            loading={modsLoading}
            query={modQuery}
            onQuery={setModQuery}
            sort={boot.settings.ui.sortMods}
            onSort={changeModSort}
            onBack={() => setView('library')}
            onToggle={toggleMod}
            selectMode={selected.selectMode ?? boot.settings.ui.modSelectMode}
            onSelectMode={changeModSelectMode}
            onSetMods={setModsEnabled}
            onOpen={openModFolder}
            onDelete={requestDeleteMod}
            onDeleteMods={requestDeleteMods}
            onImport={() => void runImport('files')}
            onImportFolder={() => void runImport('folder')}
            onEdit={() => setEditing(selected)}
            onCover={changeCover}
            onOpenCharacterFolder={openCharacterFolder}
            onAutoCategorize={handleAutoCategorizeUeMods}
            games={boot.games}
            settings={boot.settings}
            rosterMap={boot.rosterMap}
            currentCharacters={snapshot.characters}
            onMoveMod={handleMoveMod}
            onReorderMods={reorderMods}
            onRefresh={() =>
              void (async () => {
                const snap = await refreshSnapshot(snapshot.game.id)
                await syncSelected(snap)
              })()
            }
            auditItems={
              auditReport && auditReport.gameId === snapshot.game.id
                ? auditReport.items.filter(
                    (item) =>
                      (item.severity === 'high' || item.severity === 'warning') &&
                      item.locations.some((loc) => loc.characterFolder === selected.folder)
                  )
                : []
            }
            onOpenConflictAudit={(folder, category) => openConflictAudit(folder, category)}
            onNotify={notify}
          />
        ) : (
          <LibraryView
            auroraRoot={boot.settings.auroraRoot}
            game={snapshot.game}
            snapshot={snapshot}
            query={charQuery}
            onQuery={setCharQuery}
            sort={boot.settings.ui.sortCharacters}
            onSort={changeCharacterSort}
            filter={boot.settings.ui.characterFilter}
            onFilter={changeCharacterFilter}
            onOpenCharacter={openCharacter}
            onImport={() => void runImport('files')}
            onImportFolder={() => void runImport('folder')}
            onRefresh={() => void refreshSnapshot(snapshot.game.id)}
            onOpenSettings={(targetTab) => { setSettingsTab(targetTab ?? 'games'); setView('settings'); }}
            onLaunchGame={() => void launchConfigured('game')}
            onLaunchLoader={(mode) => void launchConfigured('loader', false, mode ?? 'quick')}
            onReorderCharacters={reorderCharacters}
            onAdd={() => setCreating(true)}
            onOpenRosterPresets={() => setShowRosterPresets(true)}
            onOpenConflictAudit={(characterFolder, category) =>
              openConflictAudit(characterFolder, category)
            }
            conflictByCharacter={conflictByCharacter}
            globalConflictSeverity={globalConflictSeverity}
            activeConflictCount={activeConflictCount}
            isConfiguredFilterActive={boot.settings.onlyShowConfiguredGames}
            onDisableConfiguredFilter={() => void toggleOnlyShowConfigured()}
            onNormalizeFolders={handleNormalizeFolders}
          />
        )}
      </main>

      {pendingLaunch && snapshot && auditReport ? (
        <Modal
          title={t('audit.launchGuardTitle')}
          onClose={() => setPendingLaunch(null)}
          width={560}
          footer={
            <>
              <label className="check-row" style={{ padding: 0 }}>
                <input
                  type="checkbox"
                  checked={suppressLaunchConflictWarn}
                  onChange={(event) => setSuppressLaunchConflictWarn(event.target.checked)}
                />
                <span>{t('audit.launchGuardDontAskSession')}</span>
              </label>
              <div className="grow" />
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setPendingLaunch(null)
                  openConflictAudit(undefined, 'render')
                }}
              >
                <Icon name="info" size={14} />
                {t('audit.launchGuardViewDetails')}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setPendingLaunch(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  const target = pendingLaunch
                  setPendingLaunch(null)
                  void launchConfigured(target.kind, true, target.loaderMode ?? 'quick')
                }}
              >
                <Icon name="external" size={14} />
                {t('audit.launchGuardContinue')}
              </button>
            </>
          }
        >
          <p className="muted" style={{ marginTop: 0 }}>
            {t('audit.launchGuardSummary', {
              high: launchBlockingAuditItems.filter((item) => item.severity === 'high').length,
              warning: launchBlockingAuditItems.filter((item) => item.severity === 'warning').length
            })}
          </p>
          <ul className="launch-guard-list">
            {launchBlockingAuditItems.slice(0, 5).map((item) => (
              <li key={item.id}>
                <span className={`tag sev-${item.severity}`} style={{ marginRight: 8 }}>
                  {item.severity === 'high'
                    ? t('audit.severityHigh')
                    : t('audit.severityWarning')}
                </span>
                {item.message}
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}

      {customGameModalOpen && boot ? (
        <AddCustomGameModal
          initialGame={editingCustomGame}
          initialSettings={editingCustomGame ? boot.settings.games[editingCustomGame.id] : null}
          existingGameIds={boot.games.map((g) => g.id)}
          onClose={() => {
            setCustomGameModalOpen(false)
            setEditingCustomGame(null)
          }}
          onSuccess={handleCustomGameSuccess}
          onDelete={editingCustomGame?.isCustom ? handleDeleteCustomGame : undefined}
        />
      ) : null}

      {showRosterPresets && snapshot ? (
        <RosterPresetModal
          game={snapshot.game}
          snapshot={snapshot}
          onClose={() => setShowRosterPresets(false)}
          onNotify={notify}
        />
      ) : null}
      {showConflictAudit && snapshot ? (
        <ConflictAuditModal
          game={snapshot.game}
          initialCategory={auditModalFilter?.category ?? 'all'}
          initialCharacterFolder={auditModalFilter?.characterFolder ?? null}
          onClose={() => setShowConflictAudit(false)}
          onNotify={notify}
          onMutated={() => void refreshSnapshot(snapshot.game.id)}
          onReportLoaded={setAuditReport}
        />
      ) : null}
      {editing ? (
        <EditCharacterModal
          character={editing}
          onClose={() => setEditing(null)}
          onSave={saveCharacterMeta}
          onReset={resetCharacterMeta}
          onSaveCover={saveCharacterCoverData}
          onRemoveCover={removeCharacterCover}
        />
      ) : null}

      {creating && snapshot ? (
        <CreateCharacterModal
          game={snapshot.game}
          existingFolders={snapshot.characters.map((character) => character.folder)}
          onClose={() => setCreating(false)}
          onCreate={createCharacter}
        />
      ) : null}

      {passwordPrompt ? (
        <ImportPasswordModal
          items={passwordPrompt.items}
          submitting={busy}
          canSkip={
            passwordPrompt.paths.length > passwordPrompt.items.length
          }
          onCancel={() => {
            const stale = passwordPrompt.paths
            setPasswordPrompt(null)
            void cleanupStagedDrops(stale)
          }}
          onSkipAll={() => {
            const encryptedPaths = passwordPrompt.items.map((item) => item.sourcePath)
            const encryptedSet = new Set(encryptedPaths)
            const remaining = passwordPrompt.paths.filter((p) => !encryptedSet.has(p))
            const targetChar = passwordPrompt.targetCharacter
            const pwds = passwordPrompt.passwords
            setPasswordPrompt(null)
            void cleanupStagedDrops(encryptedPaths)
            if (remaining.length > 0) {
              void openImportPreview(remaining, targetChar, pwds)
            }
          }}
          onSubmit={async (newPasswords) => {
            const merged = { ...passwordPrompt.passwords, ...newPasswords }
            await openImportPreview(
              passwordPrompt.paths,
              passwordPrompt.targetCharacter,
              merged
            )
          }}
        />
      ) : null}

      {pendingDelete ? (
        <Modal
          title={t('common.confirmDeleteTitle')}
          onClose={() => {
            if (!deletingMods) setPendingDelete(null)
          }}
          width={420}
          footer={
            <>
              <button
                className="btn ghost"
                onClick={() => setPendingDelete(null)}
                disabled={deletingMods}
              >
                {t('common.cancel')}
              </button>
              <button
                className="btn danger"
                onClick={() => void confirmDeleteMods()}
                disabled={deletingMods}
              >
                <Icon name="trash" size={14} />
                {deletingMods ? t('common.deleting') : t('common.moveToRecycleBin')}
              </button>
            </>
          }
        >
          <div className="danger-confirm-dialog">
            <p>
              {pendingDelete.mods.length === 1
                ? t('common.confirmDeleteMod', { name: pendingDelete.mods[0].name })
                : t('common.confirmDeleteBatchMod', { count: pendingDelete.mods.length })}
            </p>
            {pendingDelete.mods.length > 1 ? (
              <div className="delete-preview-list">
                {pendingDelete.mods.map((m) => (
                  <div key={m.folderName} className="delete-preview-item">
                    {m.name}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {parsedImport && snapshot ? (
        <ImportPreviewModal
          game={snapshot.game}
          games={boot.games}
          settings={boot.settings}
          parsed={parsedImport.result}
          characters={snapshot.characters}
          rosterMap={boot.rosterMap}
          targetCharacter={parsedImport.targetCharacter}
          onCancel={() => void cancelParsedImport()}
          onCommit={commitParsedImport}
        />
      ) : null}

      {(() => {
        const isUpdateOffer = Boolean(
          availableUpdate && availableUpdate.hasUpdate && availableUpdate.latestVersion
        )
        const activeOffer = isUpdateOffer ? availableUpdate : null
        if (!activeOffer && !updatedNotice) return null
        const isSuccess = !activeOffer
        const isReinstalled = Boolean(updatedNotice && updatedNotice.from === updatedNotice.to)
        return (
          <aside
            className={`update-float-toast${isSuccess ? ' is-success' : ''}${updateToastFading ? ' is-fading' : ''}`}
            role="status"
            aria-live="polite"
            onMouseEnter={() => {
              setUpdateToastHovered(true)
              setUpdateToastFading(false)
            }}
            onMouseLeave={() => setUpdateToastHovered(false)}
          >
            <div className="update-float-head">
              <div className="update-float-title">
                <Icon name={isSuccess ? 'check' : 'download'} size={16} />
                <strong>
                  {activeOffer
                    ? t('settings.about.updateToastTitle', { version: activeOffer.latestVersion! })
                    : isReinstalled
                      ? t('settings.about.reinstalledSuccessTitle', { version: updatedNotice!.to })
                      : t('settings.about.updatedSuccessTitle', { version: updatedNotice!.to })}
                </strong>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={closeUpdateToast}
                title={t('common.close')}
                aria-label={t('common.close')}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
            <p className="update-float-desc">
              {activeOffer
                ? t('settings.about.updateToastDesc', { current: activeOffer.currentVersion })
                : isReinstalled
                  ? t('settings.about.reinstalledSuccessDesc', { version: updatedNotice!.to })
                  : t('settings.about.updatedSuccessDesc', { from: updatedNotice!.from })}
            </p>
            {activeOffer ? (
              <div className="update-float-foot">
                <label className="update-float-skip">
                  <input
                    type="checkbox"
                    checked={skipThisUpdate}
                    onChange={(e) => void toggleSkipUpdateVersion(e.target.checked)}
                  />
                  <span>{t('settings.about.skipVersionLabel')}</span>
                </label>
                <button
                  type="button"
                  className="btn primary small-btn"
                  onClick={() => {
                    setSettingsTab('about')
                    setView('settings')
                    closeUpdateToast()
                  }}
                >
                  {t('settings.about.openAboutUpdate')}
                </button>
              </div>
            ) : null}
          </aside>
        )
      })()}

      {toast ? <div className={`toast ${toast.kind}`}>{toast.text}</div> : null}

      {busy ? (
        <div className="busy-overlay">
          <div className="spinner" />
          <span>{t('common.loading')}</span>
        </div>
      ) : null}
    </div>
  )
}
