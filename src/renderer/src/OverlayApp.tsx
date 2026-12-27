import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  Bootstrap,
  CharacterInfo,
  GameId,
  GameSnapshot,
  ModInfo,
  RecentMod,
  RosterPreset,
  UiSettings
} from '../../shared/types'
import { getEffectiveGameEngine, isUtilityCategory } from '../../shared/types'
import { Icon } from './components/Icon'
import { ScrollTitle } from './components/ScrollTitle'
import { errorMessage } from './utils'
import { useI18n, getLocaleCharacterName, getLocaleGameName } from './i18n'

type CharacterFilter = UiSettings['characterFilter']

// UE Pak / Aurora overlay detail side window now displays offline-extracted Blueprint hotkeys
// (click-to-send), mod.json metadata, and bundled readme/doc previews (no XXMI presets or mod.ini).
const ENABLE_UE_OVERLAY_DETAIL_WINDOW = true

export function OverlayApp() {
  const { t, effectiveLocale } = useI18n()
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null)
  const [selected, setSelected] = useState('')
  const [mods, setMods] = useState<ModInfo[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CharacterFilter>('all')
  const [recent, setRecent] = useState<RecentMod[]>([])
  const [pinned, setPinned] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirtyWhenHiddenRef = useRef(false)
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rosterPresets, setRosterPresets] = useState<RosterPreset[]>([])
  const [showPresetDrawer, setShowPresetDrawer] = useState(false)
  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [showBenchmark, setShowBenchmark] = useState(false)
  const [benchmarkStatus, setBenchmarkStatus] = useState<'idle' | 'running' | 'finished'>('idle')
  const [benchmarkElapsed, setBenchmarkElapsed] = useState(0)
  const benchmarkTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const benchmarkStartRef = useRef<number>(0)
  const [overlayHotkey, setOverlayHotkey] = useState<string>('Alt+\\')

  useEffect(() => {
    return () => {
      if (benchmarkTimerRef.current) clearInterval(benchmarkTimerRef.current)
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const isUePak = snapshot
    ? getEffectiveGameEngine(snapshot.game, snapshot.settings) === 'ue-pak'
    : false
  const isAuroraGame = isUePak && Boolean(snapshot?.game.auroraGameKey)

  function showNotice(text: string) {
    setNotice(text)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(null), 2600)
  }


  useEffect(() => {
    if (!snapshot) return
    let active = true
    window.moddeck
      .getRosterPresets(snapshot.game.id)
      .then((res) => {
        if (active) setRosterPresets(res)
      })
      .catch(() => undefined)

    window.moddeck
      .getPendingPresetCount(snapshot.game.id)
      .then((cnt) => {
        if (active) setPendingCount(cnt)
      })
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [snapshot?.game.id])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await window.moddeck.bootstrap()
        if (cancelled) return
        setBoot(data)
        if (typeof data.pendingPresetCount === 'number') {
          setPendingCount(data.pendingPresetCount)
        }
        setSnapshot(data.snapshot)
        setFilter(data.settings.ui.characterFilter)
        setPinned(data.settings.ui.overlayPinned)
        if (data.settings.ui.overlayHotkey) setOverlayHotkey(data.settings.ui.overlayHotkey)
        setRecent(data.settings.recentMods)
        const characters = data.snapshot?.characters ?? []
        const initialFilter = data.settings.ui.characterFilter
        const candidates = characters.filter((character) => {
          if (initialFilter === 'withMods') return character.modCount > 0
          if (initialFilter === 'empty') return character.modCount === 0
          return true
        })
        const first = candidates.find((character) => character.modCount > 0) ?? candidates[0]
        if (first) {
          setSelected(first.folder)
          setMods(await window.moddeck.getMods(data.snapshot!.game.id, first.folder))
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onFocus = () => {
      window.moddeck.getOverlayHotkey().then((k) => {
        if (k) setOverlayHotkey(k)
      }).catch(() => undefined)
      window.moddeck.getPendingPresetCount(snapshot?.game.id).then(setPendingCount).catch(() => undefined)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        target?.blur()
        return
      }
      e.preventDefault()
      void window.moddeck.overlayHide()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (loading) return
    let active = true

    const runSync = async () => {
      try {
        const data = await window.moddeck.bootstrap()
        if (!active || !data.snapshot) return
        setBoot(data)
        if (typeof data.pendingPresetCount === 'number') {
          setPendingCount(data.pendingPresetCount)
        }
        setSnapshot(data.snapshot)
        setFilter(data.settings.ui.characterFilter)
        setPinned(data.settings.ui.overlayPinned)
        setRecent(data.settings.recentMods)

        const chars = data.snapshot.characters
        const nextFilter = data.settings.ui.characterFilter
        const candidates = chars.filter((character) => {
          if (nextFilter === 'withMods') return character.modCount > 0
          if (nextFilter === 'empty') return character.modCount === 0
          return true
        })
        let targetFolder = selected
        if (!targetFolder || !chars.some((character) => character.folder === targetFolder)) {
          const first = candidates.find((character) => character.modCount > 0) ?? candidates[0]
          targetFolder = first?.folder ?? ''
          setSelected(targetFolder)
        }
        if (targetFolder) {
          const nextMods = await window.moddeck.getMods(data.snapshot.game.id, targetFolder)
          if (active) setMods(nextMods)
        } else {
          setMods([])
        }

        // 关键：实时同步全角色池方案列表
        try {
          const latestPresets = await window.moddeck.getRosterPresets(data.snapshot.game.id)
          if (active) setRosterPresets(latestPresets)
        } catch {
          // ignore
        }
      } catch {
        // ignore background sync errors
      }
    }

    const scheduleSync = () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current)
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = null
        if (active) void runSync()
      }, 150)
    }

    const unsubscribe = window.moddeck.onStateChanged((evt) => {
      if (typeof evt?.pendingPresetCount === 'number') {
        setPendingCount(evt.pendingPresetCount)
      }
      if (document.hidden) {
        dirtyWhenHiddenRef.current = true
        return
      }
      if (typeof evt?.pendingPresetCount !== 'number') {
        window.moddeck.getPendingPresetCount(snapshot?.game.id).then((count) => {
          if (active) setPendingCount(count)
        }).catch(() => undefined)
      }
      window.moddeck.getOverlayHotkey().then((k) => {
        if (k && active) setOverlayHotkey(k)
      }).catch(() => undefined)
      scheduleSync()
    })

    const onVisibilityOrFocus = () => {
      if (!document.hidden && dirtyWhenHiddenRef.current) {
        dirtyWhenHiddenRef.current = false
        window.moddeck.getOverlayHotkey().then((k) => {
          if (k && active) setOverlayHotkey(k)
        }).catch(() => undefined)
        scheduleSync()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityOrFocus)
    window.addEventListener('focus', onVisibilityOrFocus)

    return () => {
      active = false
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
      document.removeEventListener('visibilitychange', onVisibilityOrFocus)
      window.removeEventListener('focus', onVisibilityOrFocus)
      unsubscribe()
    }
  }, [loading, selected])

  const characters: CharacterInfo[] = snapshot?.characters ?? []
  const filteredCharacters = characters.filter((character) => {
    if (filter === 'withMods') return character.modCount > 0
    if (filter === 'empty') return character.modCount === 0
    if (filter === 'characters') return !isUtilityCategory(character)
    if (filter === 'utility') return isUtilityCategory(character)
    return true
  })
  const current = characters.find((character) => character.folder === selected) ?? null
  const selectMode: 'single' | 'multi' =
    current?.selectMode ?? boot?.settings.ui.modSelectMode ?? 'multi'
  async function applyPreset(preset: RosterPreset) {
    if (!snapshot) return
    try {
      const res = await window.moddeck.applyRosterPreset(snapshot.game.id, preset.id)
      if (res.ok) {
        setActivePresetId(preset.id)
        const count = await window.moddeck.getPendingPresetCount(snapshot.game.id).catch(() => 0)
        setPendingCount(count)
        if (selected) {
          const list = await window.moddeck.getMods(snapshot.game.id, selected)
          setMods(list)
        }
        if (res.requiresRestart || isUePak) {
          showNotice(
            isAuroraGame
              ? t('engine.auroraReloadToast')
              : t('engine.restartRequiredToast')
          )
        }
      } else {
        setError(res.error || t('preset.presetSwitchFailed'))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const visibleMods = useMemo(() => {
    const value = query.trim().toLowerCase()
    if (!value) return mods
    return mods.filter((mod) => mod.name.toLowerCase().includes(value))
  }, [mods, query])
  const recentForGame = recent
    .filter((item) => item.gameId === snapshot?.game.id)
    .slice(0, boot?.settings.ui.recentModCount ?? 8)

  async function selectCharacter(folder: string) {
    if (!snapshot) return
    setSelected(folder)
    setLoading(true)
    try {
      setMods(await window.moddeck.getMods(snapshot.game.id, folder))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function changeFilter(value: CharacterFilter) {
    setFilter(value)
    void window.moddeck.saveSettings({ ui: { characterFilter: value } })
    const next = characters.filter((character) => {
      if (value === 'withMods') return character.modCount > 0
      if (value === 'empty') return character.modCount === 0
      return true
    })
    if (next.length > 0 && !next.some((character) => character.folder === selected)) {
      await selectCharacter(next[0].folder)
    }
  }

  async function toggle(mod: ModInfo) {
    if (!snapshot) return
    const enable = !mod.enabled
    const original = mod.folderName
    const exclusive = selectMode === 'single' && enable
    setMods((list) =>
      list.map((item) =>
        item.folderName === original
          ? {
              ...item,
              enabled: enable,
              folderName: isUePak ? item.folderName : enable ? item.name : `DISABLED_${item.name}`
            }
          : item
      )
    )
    try {
      const result = await window.moddeck.toggleMod(
        snapshot.game.id,
        selected,
        original,
        enable,
        exclusive
      )
      if (!result.ok || exclusive) {
        if (!result.ok) setError(result.error || t('common.switchFailed'))
        setMods(await window.moddeck.getMods(snapshot.game.id, selected))
      }
      if (result.ok) {
        if (result.requiresRestart || isUePak) {
          showNotice(
            isAuroraGame
              ? t('engine.auroraReloadToast')
              : t('engine.restartRequiredToast')
          )
        }
        const count = await window.moddeck.getPendingPresetCount(snapshot.game.id).catch(() => 0)
        setPendingCount(count)
        const entry: RecentMod = {
          gameId: snapshot.game.id,
          characterFolder: selected,
          modFolder: enable ? mod.name : original,
          name: mod.name,
          at: Date.now()
        }
        setRecent((current) =>
          [
            entry,
            ...current.filter(
              (item) =>
                !(
                  item.gameId === entry.gameId &&
                  item.characterFolder === entry.characterFolder &&
                  item.name === entry.name
                )
            )
          ].slice(0, boot?.settings.ui.recentModCount ?? 8)
        )
      }
    } catch (err) {
      setError(errorMessage(err))
      setMods(await window.moddeck.getMods(snapshot.game.id, selected))
    }
  }

  async function openRecent(item: RecentMod) {
    if (!snapshot) return
    await selectCharacter(item.characterFolder)
    const list = await window.moddeck.getMods(snapshot.game.id, item.characterFolder)
    const mod = list.find((entry) => entry.name === item.name)
    if (!mod) {
      setError(t('overlay.modNotInFolder'))
      return
    }
    if (isUePak && !ENABLE_UE_OVERLAY_DETAIL_WINDOW) return
    void window.moddeck.showOverlayDetail({
      gameId: snapshot.game.id,
      characterFolder: item.characterFolder,
      modFolder: mod.folderName
    })
  }

  async function changeGame(gameId: GameId) {
    if (!snapshot || gameId === snapshot.game.id) return
    setLoading(true)
    setError(null)
    try {
      const next = await window.moddeck.switchGame(gameId)
      if (!next) {
        setError(t('overlay.cannotSwitchGame'))
        return
      }
      setSnapshot(next)
      setBoot((current) =>
        current
          ? { ...current, settings: { ...current.settings, activeGameId: gameId } }
          : current
      )
      setSelected('')
      setMods([])
      const candidates = next.characters.filter((character) => {
        if (filter === 'withMods') return character.modCount > 0
        if (filter === 'empty') return character.modCount === 0
        return true
      })
      const first = candidates.find((character) => character.modCount > 0) ?? candidates[0]
      if (first) {
        setSelected(first.folder)
        setMods(await window.moddeck.getMods(gameId, first.folder))
      }
      if (getEffectiveGameEngine(next.game, next.settings) === 'ue-pak' && !ENABLE_UE_OVERLAY_DETAIL_WINDOW) {
        void window.moddeck.hideOverlayDetail()
      }
      window.moddeck.getPendingPresetCount(gameId).then(setPendingCount).catch(() => undefined)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function setPinnedState(value: boolean) {
    setPinned(value)
    await window.moddeck.setOverlayPinned(value)
  }

  async function changeSelectMode(value: 'single' | 'multi') {
    if (!snapshot || !selected) return
    try {
      const snap = await window.moddeck.updateCharacterMeta(snapshot.game.id, selected, {
        selectMode: value
      })
      if (snap) {
        setSnapshot(snap)
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const visibleGames = useMemo(() => {
    const games = boot?.games ?? []
    const hidden = boot?.settings.hiddenGameIds ?? []
    const onlyConfigured = boot?.settings.onlyShowConfiguredGames ?? false
    return games.filter((game) => {
      if (snapshot?.game.id === game.id) return true
      if (hidden.includes(game.id)) return false
      if (onlyConfigured) {
        return Boolean(boot?.settings.games[game.id]?.modsPath?.trim())
      }
      return true
    })
  }, [boot, snapshot?.game.id])

  return (
    <div className="overlay-app">
      <header className="overlay-head">
        <div className="overlay-brand">
          <span className="brand-mark small">M</span>
          <div>
            <strong>ModDeck Quick</strong>
            <select
              className="overlay-game-select"
              value={snapshot?.game.id ?? ''}
              onChange={(event) => void changeGame(event.target.value as GameId)}
              title={t('overlay.switchGameTitle')}
            >
              {!snapshot ? <option value="">{t('overlay.noGameConfigured')}</option> : null}
              {visibleGames.map((game) => (
                <option key={game.id} value={game.id}>
                  {getLocaleGameName(game, effectiveLocale)} · {game.loader}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overlay-head-actions">
          <button
            className={`icon-btn${pinned ? ' is-active' : ''}`}
            onClick={() => void setPinnedState(!pinned)}
            title={pinned ? t('overlay.unpinTooltip') : t('overlay.pinOnTopTooltip')}
          >
            <Icon name={pinned ? 'pin' : 'pinOff'} size={16} />
          </button>
          <button className="icon-btn" onClick={() => window.moddeck.toggleOverlay()} title={t('common.close')}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>

      {error ? <div className="overlay-error">{error}</div> : null}

      <div className="overlay-toolbar">
        <select
          className="select"
          value={selected}
          onChange={(event) => void selectCharacter(event.target.value)}
        >
          {filteredCharacters.length === 0 ? <option value="">{t('overlay.noMatchingChar')}</option> : null}
          {filteredCharacters.map((character) => (
            <option key={character.folder} value={character.folder}>
              {getLocaleCharacterName(character, effectiveLocale)} ({character.modCount})
            </option>
          ))}
        </select>
        <select
          className="select compact-select"
          value={filter}
          onChange={(event) => void changeFilter(event.target.value as CharacterFilter)}
          title={t('overlay.filterCategoryTooltip')}
        >
          <option value="all">{t('overlay.filterAll')}</option>
          <option value="characters">{t('overlay.filterCharacters')}</option>
          <option value="utility">{t('overlay.filterUtility')}</option>
          <option value="withMods">{t('overlay.filterWithMods')}</option>
          <option value="empty">{t('overlay.filterEmpty')}</option>
        </select>
        <div className="search compact">
          <Icon name="search" size={15} />
          <input
            className="input"
            placeholder={t('overlay.searchPlaceholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      <div className="overlay-modebar">
        <div className="segmented compact">
          <button
            className={selectMode === 'single' ? 'active' : ''}
            disabled={!selected}
            title={t('character.singleModTooltip')}
            onClick={() => void changeSelectMode('single')}
          >
            {t('preset.single')}
          </button>
          <button
            className={selectMode === 'multi' ? 'active' : ''}
            disabled={!selected}
            title={t('character.multiModTooltip')}
            onClick={() => void changeSelectMode('multi')}
          >
            {t('preset.multi')}
          </button>
        </div>
      </div>

      {recentForGame.length > 0 ? (
        <div className="overlay-recent">
          <span className="muted small">{t('overlay.recent')}</span>
          <div className="overlay-recent-list">
            {recentForGame.map((item) => (
              <button
                key={`${item.characterFolder}:${item.modFolder}`}
                className="recent-chip"
                onClick={() => void openRecent(item)}
                title={`${item.characterFolder} / ${item.name}`}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="overlay-list">
        {loading ? (
          <div className="overlay-empty">
            <div className="spinner" />
            <span>{t('common.loading')}</span>
          </div>
        ) : visibleMods.length === 0 ? (
          <div className="overlay-empty">
            <Icon name="box" size={24} />
            <span>{current ? t('overlay.emptyModForChar') : t('overlay.emptyCharList')}</span>
          </div>
        ) : (
          visibleMods.map((mod) => (
            <div
              className={`overlay-mod${mod.enabled ? ' on' : ''}`}
              key={mod.folderName}
              onClick={() => {
                if (!snapshot || !selected) return
                if (isUePak && !ENABLE_UE_OVERLAY_DETAIL_WINDOW) return
                void window.moddeck.showOverlayDetail({
                  gameId: snapshot.game.id,
                  characterFolder: selected,
                  modFolder: mod.folderName
                })
              }}
              title={t('overlay.clickToViewHotkeysTooltip')}
            >
              <div className="overlay-mod-main">
                <ScrollTitle text={mod.name} className="overlay-mod-name" />
                <div className="overlay-mod-sub">{mod.enabled ? t('mod.enabled') : t('mod.disabled')}</div>
              </div>
              <button
                className={`switch${mod.enabled ? ' on' : ''}`}
                onClick={(event) => {
                  event.stopPropagation()
                  void toggle(mod)
                }}
                role="switch"
                aria-checked={mod.enabled}
                aria-label={mod.enabled ? t('common.disable') : t('common.enable')}
              >
                <span />
              </button>
            </div>
          ))
        )}
      </div>

      {showPresetDrawer ? (
        <div className="overlay-preset-drawer">
          <div className="overlay-preset-head">
            <strong>{t('overlay.schemesDrawerTitle')}</strong>
            <button className="icon-btn" onClick={() => setShowPresetDrawer(false)}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <div className="overlay-preset-list">
            {rosterPresets.length === 0 ? (
              <div className="muted small" style={{ padding: '8px 12px' }}>
                {t('overlay.noSchemesHint')}
              </div>
            ) : (
              rosterPresets.map((p) => {
                const isActive = activePresetId === p.id
                return (
                  <button
                    key={p.id}
                    className={`overlay-preset-item${isActive ? ' is-active' : ''}`}
                    onClick={() => void applyPreset(p)}
                  >
                    <span className="preset-dot" />
                    <span className="overlay-preset-name">{p.name}</span>
                    <span className="muted small">
                      {t('overlay.schemeStats', { chars: Object.keys(p.assignments).length, mods: Object.values(p.assignments).reduce((acc, a) => acc + (a?.mods?.length ? a.mods.length : (a?.modName ? 1 : 0)), 0) })}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}

      {showBenchmark ? (
        <div className="overlay-preset-drawer" style={{ maxHeight: '280px' }}>
          <div className="overlay-preset-head">
            <strong>⏱️ {t('overlay.benchmarkDrawerTitle')}</strong>
            <button className="icon-btn" onClick={() => setShowBenchmark(false)}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {benchmarkStatus === 'idle' ? (
              <>
                <div className="muted small" style={{ lineHeight: 1.5 }}>
                  {t('overlay.benchmarkDrawerDesc')}
                </div>
                <div style={{ fontSize: '12px', background: 'rgba(255,255,255,0.04)', padding: '8px 10px', borderRadius: '4px' }}>
                  {t('overlay.benchmarkDrawerTip')}
                </div>
                <button
                  className="btn primary small-btn"
                  style={{ alignSelf: 'flex-end', marginTop: '4px' }}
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
                  {t('overlay.benchmarkStartBtn')}
                </button>
              </>
            ) : benchmarkStatus === 'running' ? (
              <div style={{ textAlign: 'center', padding: '10px 0' }}>
                <div className="muted small" style={{ marginBottom: '6px' }}>
                  {t('overlay.benchmarkRunningMsg')}
                </div>
                <div style={{ fontSize: '36px', fontWeight: 700, fontFamily: 'monospace', color: 'var(--accent, #6366f1)' }}>
                  {benchmarkElapsed.toFixed(1)}s
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%', height: '36px', marginTop: '10px', fontWeight: 600 }}
                  onClick={() => {
                    if (benchmarkTimerRef.current) clearInterval(benchmarkTimerRef.current)
                    benchmarkTimerRef.current = null
                    const duration = Math.max(0.1, (Date.now() - benchmarkStartRef.current) / 1000)
                    setBenchmarkElapsed(duration)
                    setBenchmarkStatus('finished')
                  }}
                >
                  {t('overlay.benchmarkStopBtn')}
                </button>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '6px 0' }}>
                <div className="muted small">{t('overlay.benchmarkMeasuredLabel')}</div>
                <div style={{ fontSize: '26px', fontWeight: 700, fontFamily: 'monospace', margin: '4px 0' }}>
                  {benchmarkElapsed.toFixed(2)} {t('common.secondsUnit')}
                </div>
                <div style={{ fontSize: '13px', margin: '8px 0', padding: '8px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px' }}>
                  {t('overlay.benchmarkRecDelayLabel')}<strong style={{ color: 'var(--accent, #6366f1)' }}>{Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2))} {t('common.secondsUnit')}</strong>
                  <span className="muted small" style={{ display: 'block', marginTop: '2px' }}>
                    {t('overlay.benchmarkRecMargin')}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '10px' }}>
                  <button
                    className="btn ghost small-btn"
                    onClick={() => {
                      setBenchmarkStatus('idle')
                      setBenchmarkElapsed(0)
                    }}
                  >
                    {t('overlay.benchmarkRestartBtn')}
                  </button>
                  <button
                    className="btn primary small-btn"
                    onClick={async () => {
                      const rec = Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2))
                      await window.moddeck.saveSettings({ ui: { postReloadSyncDelay: rec } })
                      setShowBenchmark(false)
                    }}
                  >
                    {t('overlay.benchmarkApplyBtn', { seconds: Math.min(25, Math.max(2, Math.round((benchmarkElapsed + 1.5) * 2) / 2)) })}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
      <footer className="overlay-foot">
        {notice ? <div className="overlay-cold-badge" style={{ marginBottom: 4, width: '100%', textAlign: 'center' }}>{notice}</div> : null}
        <div className="overlay-foot-actions">
          <button
            className={`btn ghost small-btn${showPresetDrawer ? ' active' : ''}`}
            onClick={() => {
              setShowPresetDrawer(!showPresetDrawer)
              if (!showPresetDrawer && snapshot) {
                window.moddeck.getRosterPresets(snapshot.game.id).then(setRosterPresets).catch(() => undefined)
              }
              setShowBenchmark(false)
            }}
            title={t('overlay.quickSwitchSchemeTooltip')}
          >
            {t('overlay.schemesBtn', { count: rosterPresets.length })}
          </button>
          {isUePak && !isAuroraGame ? (
            <span className="overlay-cold-badge" title={t('engine.restartRequiredToast')}>
              {t('overlay.ueRestartHint')}
            </span>
          ) : isAuroraGame ? (
            <>
              <button
                className="btn ghost small-btn"
                onClick={() => {
                  void (async () => {
                    const result = await window.moddeck.sendAuroraToggleF9()
                    if (!result.ok) {
                      setError(result.error || t('overlay.auroraToggleFailed'))
                    } else {
                      showNotice(t('overlay.auroraToggleSent'))
                    }
                  })()
                }}
                title={t('overlay.auroraToggleTooltip')}
              >
                {t('overlay.auroraToggleBtn')}
              </button>
              <button
                className="btn ghost small-btn"
                onClick={() => {
                  void (async () => {
                    const result = await window.moddeck.reloadF10()
                    if (!result.ok) {
                      setError(result.error || t('overlay.reloadFailed'))
                    } else {
                      showNotice(t('overlay.auroraReloadSent'))
                    }
                  })()
                }}
                title={t('overlay.auroraReloadTooltip')}
              >
                {t('overlay.auroraReloadBtn')}
              </button>
            </>
          ) : (
            <>
              <button
                className={`btn ghost small-btn${showBenchmark ? ' active' : ''}`}
                onClick={() => {
                  setShowBenchmark(!showBenchmark)
                  setBenchmarkStatus('idle')
                  setBenchmarkElapsed(0)
                  setShowPresetDrawer(false)
                }}
                title={t('overlay.benchmarkOverlayTooltip')}
              >
                {t('overlay.benchmarkBtn')}
              </button>
              <button
                className={`btn ghost small-btn${pendingCount > 0 ? ' btn-pending-pulse' : ''}`}
                onClick={() => {
                  void (async () => {
                    const result = await window.moddeck.reloadF10()
                    if (!result.ok) {
                      setError(result.error || t('overlay.reloadFailed'))
                    } else {
                      const count = await window.moddeck.getPendingPresetCount(snapshot?.game.id).catch(() => 0)
                      setPendingCount(count)
                    }
                  })()
                }}
                title={pendingCount > 0 ? t('overlay.pendingCountHint', { count: pendingCount }) : t('overlay.reloadWithF10Tooltip', { hotkey: boot?.settings.ui.reloadHotkey || 'F10' })}
              >
                {pendingCount > 0 ? t('overlay.applyNowBtn', { count: pendingCount }) : t('overlay.reloadBtn', { hotkey: boot?.settings.ui.reloadHotkey || 'F10' })}
              </button>
            </>
          )}
          <button
            className="btn ghost small-btn"
            onClick={() => window.moddeck.overlayOpenManager()}
            title={t('overlay.openManagerTooltip')}
          >
            {t('overlay.openManagerBtn')}
          </button>
        </div>
        <div className="overlay-hint-bar">
          <kbd className="overlay-kbd">{overlayHotkey || t('overlay.unboundHotkey')}</kbd>
          <span className="overlay-hint-action">{t('overlay.hotkeyToggleAction')}</span>
          <span className="overlay-hint-dot">·</span>
          <kbd className="overlay-kbd">Esc</kbd>
          <span className="overlay-hint-action">{t('overlay.hotkeyHideAction')}</span>
        </div>
      </footer>
    </div>
  )
}
