import { useEffect, useMemo, useState } from 'react'
import type {
  CandidateGameMatch,
  CharacterInfo,
  CoverPackCommitItem,
  CoverPackPreviewResult,
  CoverPackTier,
  GameDef,
  ImportCandidate,
  ImportCommitItem,
  ImportParseResult,
  ModInfo,
  Settings
} from '../../../shared/types'
import { CoverPackImportModal } from './CoverPackImportModal'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { useI18n, getLocaleCharacterName, getLocaleGameShortName } from '../i18n'

export interface CoverPackImportPlan {
  zipPath: string
  packName?: string
  enabled: boolean
  selections: CoverPackCommitItem[]
  tier: CoverPackTier
  selectedIds: string[]
  customized: boolean
}

function defaultCoverPackTier(pack: CoverPackPreviewResult): CoverPackTier {
  if (pack.availableTiers.includes('hd')) return 'hd'
  return (pack.availableTiers[0] as CoverPackTier | undefined) ?? 'hd'
}

function buildDefaultCoverPackSelections(
  pack: CoverPackPreviewResult,
  preferred: CoverPackTier
): { selectedIds: string[]; selections: CoverPackCommitItem[] } {
  const order: CoverPackTier[] =
    preferred === 'original'
      ? ['original', 'hd', 'smooth']
      : preferred === 'smooth'
        ? ['smooth', 'hd', 'original']
        : ['hd', 'smooth', 'original']
  const selectedIds: string[] = []
  const selections: CoverPackCommitItem[] = []
  for (const item of pack.items) {
    if (item.hasExistingCover) continue
    let variant = item.availableTiers[0]
    for (const tk of order) {
      const m = item.availableTiers.find((v) => v.tier === tk)
      if (m) {
        variant = m
        break
      }
    }
    if (!variant) continue
    selectedIds.push(item.id)
    selections.push({ gameId: item.gameId, folder: item.folder, zipPath: variant.zipPath })
  }
  return { selectedIds, selections }
}

const KEEP_BOTH_VALUE = '__keep_both__'

function stripDisabledPrefix(name: string): string {
  return name.replace(/^disabled_/i, '').trim()
}

function defaultOtherForCharacters(chars: CharacterInfo[]): string {
  return chars.some((c) => c.folder === 'Others') ? 'Others' : '其他'
}

interface CandidateEval {
  isAsi: boolean
  assignedMatch?: CandidateGameMatch
  isEngineMismatch: boolean
  isTargetUnconfigured: boolean
  isBlocked: boolean
  compatibleMatches: CandidateGameMatch[]
  otherMatchedGames: CandidateGameMatch[]
  bestAlternative?: CandidateGameMatch
  isCrossGameWarn: boolean
}

function evaluateCandidate(
  candidate: ImportCandidate,
  assignedGameId: string,
  initialGameId: string,
  hasTargetCharacter: boolean
): CandidateEval {
  const isAsi = candidate.payloadKind === 'asi'
  const matches = candidate.gameMatches ?? []
  const assignedMatch = matches.find((m) => m.gameId === assignedGameId)
  const isEngineMismatch =
    !isAsi &&
    Boolean(
      assignedMatch
        ? !assignedMatch.engineCompatible
        : assignedGameId === initialGameId && candidate.engineMismatch
    )
  const isTargetUnconfigured = !isAsi && Boolean(assignedMatch && !assignedMatch.configured)
  const isBlocked = isAsi || isEngineMismatch || isTargetUnconfigured
  const compatibleMatches = matches.filter((m) => m.engineCompatible)
  const otherMatchedGames = compatibleMatches.filter(
    (m) => m.gameId !== assignedGameId && m.matched
  )
  const currentMatched =
    (hasTargetCharacter && assignedGameId === initialGameId) || Boolean(assignedMatch?.matched)

  const bestAlternative = isEngineMismatch
    ? (compatibleMatches.find((m) => m.gameId !== assignedGameId && m.matched && m.configured) ??
      compatibleMatches.find((m) => m.gameId !== assignedGameId && m.configured) ??
      compatibleMatches.find((m) => m.gameId !== assignedGameId))
    : !isBlocked && !currentMatched
      ? (otherMatchedGames.find((m) => m.configured) ?? otherMatchedGames[0])
      : undefined

  const isCrossGameWarn =
    !isBlocked && !hasTargetCharacter && !currentMatched && otherMatchedGames.length > 0

  return {
    isAsi,
    assignedMatch,
    isEngineMismatch,
    isTargetUnconfigured,
    isBlocked,
    compatibleMatches,
    otherMatchedGames,
    bestAlternative,
    isCrossGameWarn
  }
}

export function ImportPreviewModal({
  game,
  games = [],
  settings,
  parsed,
  characters,
  rosterMap,
  targetCharacter,
  onCancel,
  onCommit
}: {
  game: GameDef
  games?: GameDef[]
  settings: Settings
  parsed: ImportParseResult
  characters: CharacterInfo[]
  rosterMap?: Record<string, string[]>
  targetCharacter?: string
  onCancel: () => void
  onCommit: (items: ImportCommitItem[], coverPackPlans: CoverPackImportPlan[]) => Promise<void>
}) {
  const { t, effectiveLocale } = useI18n()
  const hasTargetCharacter = Boolean(targetCharacter && targetCharacter.trim())
  const detectedCoverPacks = parsed.coverPacks ?? []
  const [coverPackPlans, setCoverPackPlans] = useState<CoverPackImportPlan[]>(() =>
    detectedCoverPacks.map((pack) => {
      const tier = defaultCoverPackTier(pack)
      const { selectedIds, selections } = buildDefaultCoverPackSelections(pack, tier)
      return {
        zipPath: pack.zipPath,
        packName: pack.packName,
        enabled: true,
        selections,
        tier,
        selectedIds,
        customized: false
      }
    })
  )
  const [editingCoverPackIdx, setEditingCoverPackIdx] = useState<number | null>(null)

  const gamesById = useMemo(() => {
    const map = new Map<string, GameDef>()
    for (const g of games) map.set(g.id, g)
    if (!map.has(game.id)) map.set(game.id, game)
    return map
  }, [game, games])

  const [charactersByGame, setCharactersByGame] = useState<Record<string, CharacterInfo[]>>(() => ({
    [game.id]: characters
  }))

  const [gameAssignments, setGameAssignments] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const candidate of parsed.candidates) {
      map[candidate.id] = game.id
    }
    return map
  })

  const defaultOtherFolder = useMemo(
    () => defaultOtherForCharacters(characters),
    [characters]
  )

  const [charAssignments, setCharAssignments] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const candidate of parsed.candidates) {
      map[candidate.id] = targetCharacter || candidate.suggestedCharacter || defaultOtherFolder
    }
    return map
  })

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    for (const candidate of parsed.candidates) {
      const ev = evaluateCandidate(candidate, game.id, game.id, hasTargetCharacter)
      if (!ev.isBlocked) initial.add(candidate.id)
    }
    return initial
  })

  const [modNames, setModNames] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const candidate of parsed.candidates) {
      map[candidate.id] = candidate.modName
    }
    return map
  })

  const [overwriteTargets, setOverwriteTargets] = useState<Record<string, string>>({})
  const [manualOverwriteChoices, setManualOverwriteChoices] = useState<Set<string>>(
    () => new Set()
  )
  const [confirmedGenderIds, setConfirmedGenderIds] = useState<Set<string>>(
    () => new Set()
  )
  const [modsByChar, setModsByChar] = useState<Record<string, ModInfo[]>>({})
  const [submitting, setSubmitting] = useState(false)

  // Lazily load character lists when any candidate switches to another configured game
  useEffect(() => {
    const neededGameIds = new Set<string>()
    for (const candidate of parsed.candidates) {
      const gid = gameAssignments[candidate.id] || game.id
      if (charactersByGame[gid]) continue
      const modsPath = settings.games[gid]?.modsPath?.trim()
      if (modsPath) neededGameIds.add(gid)
    }
    if (neededGameIds.size === 0) return
    let cancelled = false
    for (const gid of neededGameIds) {
      void window.moddeck
        .scanGame(gid)
        .then((snap) => {
          if (!cancelled) {
            setCharactersByGame((prev) =>
              prev[gid] ? prev : { ...prev, [gid]: snap?.characters ?? [] }
            )
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCharactersByGame((prev) => (prev[gid] ? prev : { ...prev, [gid]: [] }))
          }
        })
    }
    return () => {
      cancelled = true
    }
  }, [charactersByGame, game.id, gameAssignments, parsed.candidates, settings.games])

  // Lazily load existing mods per (gameId, characterFolder) for same-name / upgrade detection
  useEffect(() => {
    const toLoad: Array<{ gid: string; folder: string; key: string }> = []
    const seen = new Set<string>()
    for (const candidate of parsed.candidates) {
      if (candidate.payloadKind === 'asi') continue
      const gid = gameAssignments[candidate.id] || game.id
      const gChars = charactersByGame[gid]
      if (!gChars) continue
      const assigned = charAssignments[candidate.id] || defaultOtherForCharacters(gChars)
      if (!gChars.some((c) => c.folder === assigned)) continue
      const key = `${gid}::${assigned}`
      if (!modsByChar[key] && !seen.has(key)) {
        seen.add(key)
        toLoad.push({ gid, folder: assigned, key })
      }
    }
    if (toLoad.length === 0) return
    let cancelled = false
    for (const item of toLoad) {
      void window.moddeck
        .getMods(item.gid, item.folder)
        .then((list) => {
          if (!cancelled) {
            setModsByChar((prev) => (prev[item.key] ? prev : { ...prev, [item.key]: list }))
          }
        })
        .catch(() => {
          if (!cancelled) {
            setModsByChar((prev) => (prev[item.key] ? prev : { ...prev, [item.key]: [] }))
          }
        })
    }
    return () => {
      cancelled = true
    }
  }, [charAssignments, charactersByGame, game.id, gameAssignments, modsByChar, parsed.candidates])

  // Auto-match existing mod for overwrite target
  useEffect(() => {
    setOverwriteTargets((current) => {
      let changed = false
      const next = { ...current }
      for (const candidate of parsed.candidates) {
        if (manualOverwriteChoices.has(candidate.id)) continue
        const gid = gameAssignments[candidate.id] || game.id
        const gChars = charactersByGame[gid] ?? []
        const assigned = charAssignments[candidate.id] || defaultOtherForCharacters(gChars)
        const existingMods = modsByChar[`${gid}::${assigned}`]
        if (!existingMods) continue
        const bareTarget = stripDisabledPrefix(
          (modNames[candidate.id] ?? candidate.modName).trim()
        ).toLowerCase()
        const match = bareTarget
          ? existingMods.find(
              (m) => stripDisabledPrefix(m.folderName).toLowerCase() === bareTarget
            )
          : undefined
        const autoVal = match ? match.folderName : ''
        if ((next[candidate.id] || '') !== autoVal) {
          if (autoVal) next[candidate.id] = autoVal
          else delete next[candidate.id]
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [
    charAssignments,
    charactersByGame,
    game.id,
    gameAssignments,
    manualOverwriteChoices,
    modNames,
    modsByChar,
    parsed.candidates
  ])

  const evaluations = useMemo(() => {
    const map = new Map<string, CandidateEval>()
    for (const candidate of parsed.candidates) {
      const gid = gameAssignments[candidate.id] || game.id
      map.set(candidate.id, evaluateCandidate(candidate, gid, game.id, hasTargetCharacter))
    }
    return map
  }, [game.id, gameAssignments, hasTargetCharacter, parsed.candidates])

  const selectableCandidates = useMemo(
    () => parsed.candidates.filter((c) => !evaluations.get(c.id)?.isBlocked),
    [evaluations, parsed.candidates]
  )

  const batchConflictIds = useMemo(() => {
    const groups = new Map<string, string[]>()
    for (const candidate of parsed.candidates) {
      if (!selectedIds.has(candidate.id)) continue
      if (evaluations.get(candidate.id)?.isBlocked) continue
      const gid = gameAssignments[candidate.id] || game.id
      const gChars = charactersByGame[gid] ?? []
      const selectedTarget = overwriteTargets[candidate.id]?.trim() || ''
      if (selectedTarget === KEEP_BOTH_VALUE) continue
      const charKey = (charAssignments[candidate.id] || defaultOtherForCharacters(gChars))
        .trim()
        .toLowerCase()
      const bareName = stripDisabledPrefix(
        selectedTarget || (modNames[candidate.id] ?? candidate.modName).trim()
      ).toLowerCase()
      if (!bareName) continue
      const key = `${gid}::${charKey}::${bareName}`
      const list = groups.get(key)
      if (list) list.push(candidate.id)
      else groups.set(key, [candidate.id])
    }
    const conflicts = new Set<string>()
    for (const ids of groups.values()) {
      if (ids.length >= 2) {
        for (const id of ids) conflicts.add(id)
      }
    }
    return conflicts
  }, [
    charAssignments,
    charactersByGame,
    evaluations,
    game.id,
    gameAssignments,
    modNames,
    overwriteTargets,
    parsed.candidates,
    selectedIds
  ])

  const otherLabel = t('common.other')

  function buildCharOptions(gid: string, extraFolders: string[] = []) {
    const gChars = charactersByGame[gid] ?? []
    const fallbackOther = defaultOtherForCharacters(gChars)
    const options = new Map<string, { folder: string; label: string; isExisting: boolean }>()

    for (const char of gChars) {
      const localizedName = getLocaleCharacterName(char, effectiveLocale)
      options.set(char.folder, {
        folder: char.folder,
        label: localizedName !== char.folder ? `${localizedName} (${char.folder})` : localizedName,
        isExisting: true
      })
    }

    if (!options.has('其他') && !options.has('Others')) {
      options.set(fallbackOther, {
        folder: fallbackOther,
        label: t('importModal.newFolderSuffix', { name: otherLabel }),
        isExisting: false
      })
    }

    for (const folder of extraFolders) {
      if (!folder || options.has(folder)) continue
      const isOther = folder === '其他' || folder === 'Others'
      options.set(folder, {
        folder,
        label: t('importModal.newFolderSuffix', { name: isOther ? otherLabel : folder }),
        isExisting: false
      })
    }

    for (const name of rosterMap?.[gid] ?? []) {
      if (!options.has(name)) {
        const isOther = name === '其他' || name === 'Others'
        options.set(name, {
          folder: name,
          label: t('importModal.newFolderSuffix', { name: isOther ? otherLabel : name }),
          isExisting: false
        })
      }
    }

    const all = Array.from(options.values())
    return {
      existing: all.filter((opt) => opt.isExisting),
      fresh: all.filter((opt) => !opt.isExisting),
      fallbackOther
    }
  }

  function getGameLabel(gid: string): string {
    const g = gamesById.get(gid)
    return g ? getLocaleGameShortName(g, effectiveLocale) : gid
  }

  const configuredGameIds = useMemo(() => {
    const ids: string[] = []
    for (const g of games) {
      if (settings.games[g.id]?.modsPath?.trim()) ids.push(g.id)
    }
    return ids
  }, [games, settings.games])

  const allChecked =
    selectableCandidates.length > 0 &&
    selectableCandidates.every((c) => selectedIds.has(c.id))

  function toggleAll() {
    if (allChecked) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(selectableCandidates.map((c) => c.id)))
    }
  }

  function toggleOne(id: string) {
    if (evaluations.get(id)?.isBlocked) return
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function switchCandidateGame(candidateId: string, nextGameId: string) {
    const candidate = parsed.candidates.find((c) => c.id === candidateId)
    if (!candidate) return
    const nextMatch = candidate.gameMatches?.find((m) => m.gameId === nextGameId)
    const fallbackChars = charactersByGame[nextGameId] ?? []
    const nextChar =
      nextMatch?.characterFolder || defaultOtherForCharacters(fallbackChars)

    setGameAssignments((current) => ({ ...current, [candidateId]: nextGameId }))
    setCharAssignments((current) => ({ ...current, [candidateId]: nextChar }))
    setOverwriteTargets((current) => {
      if (!(candidateId in current)) return current
      const next = { ...current }
      delete next[candidateId]
      return next
    })
    setManualOverwriteChoices((current) => {
      if (!current.has(candidateId)) return current
      const next = new Set(current)
      next.delete(candidateId)
      return next
    })
    setConfirmedGenderIds((current) => {
      if (!current.has(candidateId)) return current
      const next = new Set(current)
      next.delete(candidateId)
      return next
    })
    setSelectedIds((current) => {
      const next = new Set(current)
      const nextBlocked =
        candidate.payloadKind === 'asi' ||
        !nextMatch ||
        !nextMatch.engineCompatible ||
        !nextMatch.configured
      if (nextBlocked) next.delete(candidateId)
      else next.add(candidateId)
      return next
    })
  }

  function setAllCompatibleToGame(targetGameId: string) {
    if (!targetGameId) return
    for (const candidate of parsed.candidates) {
      if (candidate.payloadKind === 'asi') continue
      const match = candidate.gameMatches?.find((m) => m.gameId === targetGameId)
      if (match && match.engineCompatible && match.configured) {
        switchCandidateGame(candidate.id, targetGameId)
      }
    }
  }

  const checkedTargetGames = useMemo(() => {
    const set = new Set<string>()
    for (const candidate of parsed.candidates) {
      if (!selectedIds.has(candidate.id)) continue
      set.add(gameAssignments[candidate.id] || game.id)
    }
    return set
  }, [game.id, gameAssignments, parsed.candidates, selectedIds])

  const batchCharGameId =
    checkedTargetGames.size === 1 ? Array.from(checkedTargetGames)[0] : undefined
  const batchCharOptions = batchCharGameId ? buildCharOptions(batchCharGameId) : undefined

  function setAllCharacter(folder: string) {
    if (!folder || !batchCharGameId) return
    setCharAssignments((current) => {
      const next = { ...current }
      for (const candidate of parsed.candidates) {
        if (
          selectedIds.has(candidate.id) &&
          (gameAssignments[candidate.id] || game.id) === batchCharGameId
        ) {
          next[candidate.id] = folder
        }
      }
      return next
    })
    setOverwriteTargets((current) => {
      const next = { ...current }
      for (const candidate of parsed.candidates) {
        if (
          selectedIds.has(candidate.id) &&
          (gameAssignments[candidate.id] || game.id) === batchCharGameId
        ) {
          delete next[candidate.id]
        }
      }
      return next
    })
    setManualOverwriteChoices((current) => {
      const next = new Set(current)
      for (const candidate of parsed.candidates) {
        if (
          selectedIds.has(candidate.id) &&
          (gameAssignments[candidate.id] || game.id) === batchCharGameId
        ) {
          next.delete(candidate.id)
        }
      }
      return next
    })
  }

  async function handleConfirm() {
    const validSelected = parsed.candidates.filter(
      (candidate) => selectedIds.has(candidate.id) && !evaluations.get(candidate.id)?.isBlocked
    )
    const activeCoverPlans = coverPackPlans.filter((p) => p.enabled)
    if (validSelected.length === 0 && activeCoverPlans.length === 0) return
    setSubmitting(true)
    try {
      const items: ImportCommitItem[] = validSelected.map((candidate) => {
        const gid = gameAssignments[candidate.id] || game.id
        const gChars = charactersByGame[gid] ?? []
        const customName = (modNames[candidate.id] ?? candidate.modName).trim()
        const rawTarget = overwriteTargets[candidate.id]?.trim()
        const overwriteTarget =
          rawTarget && rawTarget !== KEEP_BOTH_VALUE ? rawTarget : undefined
        return {
          id: candidate.id,
          gameId: gid,
          characterFolder: charAssignments[candidate.id] || defaultOtherForCharacters(gChars),
          modName: customName || candidate.modName,
          ...(overwriteTarget ? { overwriteTarget } : {})
        }
      })
      await onCommit(items, activeCoverPlans)
    } finally {
      setSubmitting(false)
    }
  }

  function formatMatchReason(reason: string | undefined): string {
    if (!reason) return ''
    if (reason === '当前角色页' || reason === 'Current character page' || reason === 'Current character view') {
      return t('importModal.matchCurrentPage')
    }
    if (
      reason === '未匹配（默认其他）' ||
      reason === 'Unmatched (Default to Other)' ||
      reason === 'Unmatched (default Others)'
    ) {
      return t('importModal.matchUnmatched')
    }
    const matchZh = reason.match(/^匹配「(.+)」$/)
    if (matchZh) return t('importModal.matchMatched', { name: matchZh[1] })
    const matchEn = reason.match(/^Matched "(.+)"$/)
    if (matchEn) return t('importModal.matchMatched', { name: matchEn[1] })
    return reason
  }

  const targetCharInfo = targetCharacter
    ? characters.find((c) => c.folder === targetCharacter)
    : undefined
  const targetDisplayName = targetCharInfo
    ? getLocaleCharacterName(targetCharInfo, effectiveLocale)
    : targetCharacter

  const modalTitle = targetDisplayName
    ? t('importModal.titleTarget', { character: targetDisplayName })
    : t('importModal.titleWorkbench')

  const validSelectedCount = parsed.candidates.filter(
    (c) => selectedIds.has(c.id) && !evaluations.get(c.id)?.isBlocked
  ).length
  const enabledCoverPackCount = coverPackPlans.filter((p) => p.enabled).length
  const totalActionCount = validSelectedCount + enabledCoverPackCount
  const editingPack =
    editingCoverPackIdx !== null ? detectedCoverPacks[editingCoverPackIdx] ?? null : null
  const editingPlan =
    editingCoverPackIdx !== null ? coverPackPlans[editingCoverPackIdx] ?? null : null

  function coverTierLabel(tier: CoverPackTier): string {
    if (tier === 'original') return t('settings.storage.coverPackTierOriginal')
    if (tier === 'smooth') return t('settings.storage.coverPackTierSmooth')
    return t('settings.storage.coverPackTierHd')
  }

  return (
    <>
    <Modal
      title={modalTitle}
      onClose={() => {
        if (!submitting) onCancel()
      }}
      width={760}
      footer={
        <>
          <span className="muted small">
            {parsed.candidates.length > 0
              ? t('importModal.selectedCount', {
                  selected: validSelectedCount,
                  total: parsed.candidates.length
                })
              : null}
            {enabledCoverPackCount > 0 ? (
              <span style={{ marginLeft: parsed.candidates.length > 0 ? 10 : 0 }}>
                {t('importModal.coverPackFooterSummary', { count: enabledCoverPackCount })}
              </span>
            ) : null}
            {batchConflictIds.size > 0 ? (
              <span className="error-text" style={{ marginLeft: 10 }}>
                {t('importModal.batchConflictHint')}
              </span>
            ) : null}
          </span>
          <div className="grow" />
          <button className="btn ghost" onClick={onCancel} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button
            className="btn primary"
            onClick={() => void handleConfirm()}
            disabled={submitting || totalActionCount === 0 || batchConflictIds.size > 0}
          >
            <Icon name="check" size={15} />
            {submitting
              ? t('importModal.importing')
              : parsed.candidates.length === 0 && enabledCoverPackCount > 0
                ? t('importModal.coverPackOnlyImportBtn', { count: enabledCoverPackCount })
                : t('importModal.importButton', { count: validSelectedCount })}
          </button>
        </>
      }
    >
      {detectedCoverPacks.length > 0 ? (
        <div className="import-cover-pack-stack">
          {detectedCoverPacks.map((pack, idx) => {
            const plan = coverPackPlans[idx]
            if (!plan) return null
            const label = pack.packName || t('importModal.coverPackDefaultName')
            const summaryText = plan.customized
              ? t('importModal.coverPackCustomSummary', {
                  count: plan.selections.length,
                  tier: coverTierLabel(plan.tier)
                })
              : t('importModal.coverPackDefaultSummary', {
                  count: plan.selections.length
                })
            return (
              <div
                key={`${pack.zipPath}-${idx}`}
                className={`import-cover-pack-bar${plan.enabled ? ' is-enabled' : ''}`}
              >
                <label className="import-cover-pack-toggle">
                  <input
                    type="checkbox"
                    checked={plan.enabled}
                    disabled={submitting}
                    onChange={(e) => {
                      const nextEnabled = e.target.checked
                      setCoverPackPlans((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, enabled: nextEnabled } : p))
                      )
                    }}
                  />
                  <Icon name="image" size={14} />
                  <span className="import-cover-pack-name" title={label}>
                    {label}
                  </span>
                </label>
                <span className="import-cover-pack-summary">{summaryText}</span>
                <button
                  type="button"
                  className="btn ghost tiny-btn"
                  disabled={submitting}
                  onClick={() => setEditingCoverPackIdx(idx)}
                >
                  {t('importModal.coverPackCustomizeBtn')}
                </button>
              </div>
            )
          })}
        </div>
      ) : null}

      {parsed.candidates.length > 0 ? (
      <div className="import-parse-head">
        <label className="check-row" style={{ padding: 0 }}>
          <input
            type="checkbox"
            checked={allChecked}
            onChange={toggleAll}
            disabled={selectableCandidates.length === 0 || submitting}
          />
          <span>{t('importModal.selectAll')}</span>
        </label>
        <div className="grow" />
        {parsed.candidates.length > 1 && configuredGameIds.length >= 2 ? (
          <div className="row" style={{ gap: 6 }}>
            <span className="muted small">{t('importModal.batchSetGame')}</span>
            <select
              className="select compact-select"
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) {
                  setAllCompatibleToGame(event.target.value)
                  event.target.value = ''
                }
              }}
              disabled={submitting}
            >
              <option value="">{t('importModal.selectTargetGame')}</option>
              {configuredGameIds.map((gid) => (
                <option key={gid} value={gid}>
                  {getGameLabel(gid)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {parsed.candidates.length > 1 ? (
          <div className="row" style={{ gap: 6 }}>
            <span className="muted small">{t('importModal.batchSetTo')}</span>
            <select
              className="select compact-select"
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) {
                  setAllCharacter(event.target.value)
                  event.target.value = ''
                }
              }}
              title={
                !batchCharGameId && checkedTargetGames.size > 1
                  ? t('importModal.batchCharMultiGameTip')
                  : undefined
              }
              disabled={submitting || !batchCharOptions}
            >
              <option value="">{t('importModal.selectTargetCharacter')}</option>
              {batchCharOptions && batchCharOptions.existing.length > 0 ? (
                <optgroup label={t('importModal.existingFoldersGroup')}>
                  {batchCharOptions.existing.map((opt) => (
                    <option key={opt.folder} value={opt.folder}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {batchCharOptions && batchCharOptions.fresh.length > 0 ? (
                <optgroup label={t('importModal.newFoldersGroup')}>
                  {batchCharOptions.fresh.map((opt) => (
                    <option key={opt.folder} value={opt.folder}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </div>
        ) : null}
      </div>
      ) : null}

      {parsed.errors.length > 0 ? (
        <div className="import-parse-errors">
          {parsed.errors.map((err, idx) => (
            <div key={idx} className="error-text">
              {err.source}: {err.message}
            </div>
          ))}
        </div>
      ) : null}

      {parsed.candidates.length === 0 && detectedCoverPacks.length === 0 ? (
        <div className="empty-panel" style={{ marginTop: 12, padding: '28px 16px' }}>
          <p className="muted">{t('importModal.emptyCandidates')}</p>
        </div>
      ) : parsed.candidates.length === 0 ? null : (
        <div className="import-candidate-list">
          {parsed.candidates.map((candidate) => {
            const gid = gameAssignments[candidate.id] || game.id
            const ev = evaluations.get(candidate.id)!
            const checked = !ev.isBlocked && selectedIds.has(candidate.id)
            const isUePak = candidate.payloadKind === 'ue-pak'
            const gChars = charactersByGame[gid] ?? []
            const charOptions = buildCharOptions(gid, [
              ev.assignedMatch?.characterFolder || '',
              gid === game.id ? candidate.suggestedCharacter : ''
            ])
            const assigned = charAssignments[candidate.id] || charOptions.fallbackOther
            const existingMods = modsByChar[`${gid}::${assigned}`] ?? []
            const selectedOverwrite = overwriteTargets[candidate.id] || ''
            const isKeepBoth = selectedOverwrite === KEEP_BOTH_VALUE
            const activeReplaceTarget = !isKeepBoth && selectedOverwrite ? selectedOverwrite : ''
            const bareTarget = stripDisabledPrefix(
              (modNames[candidate.id] ?? candidate.modName).trim()
            ).toLowerCase()
            const sameNameMatch = bareTarget
              ? existingMods.find(
                  (m) => stripDisabledPrefix(m.folderName).toLowerCase() === bareTarget
                )
              : undefined

            const recommendedMatches = ev.compatibleMatches.filter(
              (m) => m.matched || (ev.isEngineMismatch && ev.bestAlternative?.gameId === m.gameId)
            )
            const recommendedIds = new Set(recommendedMatches.map((m) => m.gameId))
            const regularCompatible = ev.compatibleMatches.filter(
              (m) => !recommendedIds.has(m.gameId)
            )

            const blockedTip = ev.isAsi
              ? t('importModal.blockedAsiTip')
              : ev.isEngineMismatch
                ? t('importModal.blockedMismatchTip')
                : t('importModal.blockedUnconfiguredTip')

            const reasonText =
              hasTargetCharacter && gid === game.id
                ? t('importModal.matchCurrentPage')
                : formatMatchReason(
                    ev.assignedMatch?.matchReason ??
                      (gid === game.id ? candidate.matchReason : undefined)
                  )

            const altExtraCount = Math.max(0, ev.otherMatchedGames.length - 1)
            const bestAlt = ev.bestAlternative

            return (
              <div
                key={candidate.id}
                className={`import-candidate-row${checked ? ' is-checked' : ''}${ev.isBlocked ? ' is-blocked' : ''}${ev.isCrossGameWarn ? ' is-warn-match' : ''}`}
              >
                {ev.isBlocked ? (
                  <span className="import-status-icon is-danger" title={blockedTip}>
                    <Icon name="info" size={12} />
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    className="mod-check"
                    checked={checked}
                    onChange={() => toggleOne(candidate.id)}
                    disabled={submitting}
                  />
                )}
                <div
                  className="import-candidate-main"
                  onClick={() => {
                    if (!submitting && !ev.isBlocked) toggleOne(candidate.id)
                  }}
                >
                  <div className="import-candidate-top">
                    <div className="import-candidate-title">
                      <strong>{candidate.modName}</strong>
                      {isUePak ? (
                        <span className="tag payload-ue">UE Pak</span>
                      ) : ev.isAsi ? (
                        <span className="tag sev-high">{t('importModal.payloadAsiBadge')}</span>
                      ) : candidate.payloadKind === 'xxmi' ? (
                        <span className="tag payload-xxmi">3DMigoto</span>
                      ) : null}
                      {batchConflictIds.has(candidate.id) ? (
                        <span className="tag sev-high">{t('importModal.batchConflictBadge')}</span>
                      ) : null}
                      {sameNameMatch && !ev.isBlocked ? (
                        <span className="tag warn">
                          {isKeepBoth
                            ? t('importModal.sameNameKeepNewBadge')
                            : t('importModal.sameNameDetected')}
                        </span>
                      ) : null}
                      {activeReplaceTarget && !ev.isBlocked ? (
                        <span className="tag warn">
                          {t('importModal.upgradeTargetBadge', { target: activeReplaceTarget })}
                        </span>
                      ) : null}
                      {isUePak && candidate.pakMissingCompanions ? (
                        <span className="tag warn" title={t('character.missingCompanionsTip')}>
                          {t('character.missingCompanionsTag')}
                        </span>
                      ) : null}
                      {!isUePak && !ev.isAsi && !candidate.hasIni ? (
                        <span className="tag warn" title={t('importModal.noIniTooltip')}>
                          {t('importModal.noIni')}
                        </span>
                      ) : null}
                    </div>

                    {!ev.isAsi ? (
                      <div
                        className="import-dest-selects"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <select
                          className="select compact-select import-game-select"
                          value={gid}
                          onChange={(event) => switchCandidateGame(candidate.id, event.target.value)}
                          disabled={submitting}
                          title={t('importModal.selectGameTooltip')}
                        >
                          {ev.isEngineMismatch ? (
                            <optgroup label={t('importModal.incompatibleGameGroup')}>
                              <option value={gid} disabled>
                                {`${getGameLabel(gid)} ${t('importModal.mismatchSuffix')}`}
                              </option>
                            </optgroup>
                          ) : null}
                          {recommendedMatches.length > 0 ? (
                            <optgroup label={t('importModal.recommendedGamesGroup')}>
                              {recommendedMatches.map((m) => (
                                <option
                                  key={m.gameId}
                                  value={m.gameId}
                                  className="opt-recommended"
                                  disabled={!m.configured}
                                >
                                  {`★ ${getGameLabel(m.gameId)}${
                                    m.matched ? ` · ${m.characterFolder}` : ''
                                  }${!m.configured ? ` ${t('importModal.unconfiguredSuffix')}` : ''}`}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {regularCompatible.length > 0 ? (
                            <optgroup label={t('importModal.compatibleGamesGroup')}>
                              {regularCompatible.map((m) => (
                                <option
                                  key={m.gameId}
                                  value={m.gameId}
                                  disabled={!m.configured}
                                >
                                  {`${getGameLabel(m.gameId)}${
                                    !m.configured ? ` ${t('importModal.unconfiguredSuffix')}` : ''
                                  }`}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>

                        <select
                          className={`select compact-select import-char-select${
                            !hasTargetCharacter &&
                            !ev.isBlocked &&
                            !confirmedGenderIds.has(candidate.id) &&
                            Boolean(
                              ev.assignedMatch
                                ? ev.assignedMatch.protagonistGenderAmbiguous
                                : gid === game.id && candidate.protagonistGenderAmbiguous
                            )
                              ? ' is-gender-ambiguous'
                              : ''
                          }`}
                          value={assigned}
                          onChange={(event) => {
                            const nextChar = event.target.value
                            setCharAssignments((current) => ({
                              ...current,
                              [candidate.id]: nextChar
                            }))
                            setConfirmedGenderIds((current) => {
                              const next = new Set(current)
                              next.add(candidate.id)
                              return next
                            })
                            setOverwriteTargets((current) => {
                              const next = { ...current }
                              delete next[candidate.id]
                              return next
                            })
                            setManualOverwriteChoices((current) => {
                              if (!current.has(candidate.id)) return current
                              const next = new Set(current)
                              next.delete(candidate.id)
                              return next
                            })
                          }}
                          disabled={submitting || ev.isEngineMismatch || ev.isTargetUnconfigured}
                          title={
                            !hasTargetCharacter &&
                            !ev.isBlocked &&
                            !confirmedGenderIds.has(candidate.id) &&
                            Boolean(
                              ev.assignedMatch
                                ? ev.assignedMatch.protagonistGenderAmbiguous
                                : gid === game.id && candidate.protagonistGenderAmbiguous
                            )
                              ? t('importModal.confirmProtagonistGenderTip')
                              : t('importModal.selectCharTooltip')
                          }
                        >
                          {charOptions.existing.length > 0 ? (
                            <optgroup label={t('importModal.existingFoldersGroup')}>
                              {charOptions.existing.map((opt) => (
                                <option key={opt.folder} value={opt.folder}>
                                  {opt.label}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {charOptions.fresh.length > 0 ? (
                            <optgroup label={t('importModal.newFoldersGroup')}>
                              {charOptions.fresh.map((opt) => (
                                <option key={opt.folder} value={opt.folder}>
                                  {opt.label}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>
                      </div>
                    ) : null}
                  </div>

                  <div className="import-candidate-sub">
                    <span>
                      {t('importModal.sourcePrefix')}
                      {candidate.sourceName}
                    </span>
                    {reasonText && !ev.isAsi ? <span> · {reasonText}</span> : null}
                  </div>

                  {ev.isAsi ? (
                    <div
                      className="import-inline-alert is-danger"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="import-alert-text">
                        <Icon name="info" size={13} />
                        <span>{t('importModal.asiBlockedTip')}</span>
                      </span>
                    </div>
                  ) : ev.isEngineMismatch ? (
                    <div
                      className="import-inline-alert is-danger"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="import-alert-text">
                        <span>
                          {t('importModal.engineMismatchShort', {
                            payload: isUePak ? 'UE Pak' : '3DMigoto',
                            game: getGameLabel(gid)
                          })}
                        </span>
                      </span>
                      <div className="import-alert-actions">
                        {altExtraCount > 0 ? (
                          <span className="import-more-matches">
                            {t('importModal.moreMatchesCount', { count: altExtraCount })}
                          </span>
                        ) : null}
                        {bestAlt && bestAlt.configured ? (
                          <button
                            type="button"
                            className="import-quick-switch-btn"
                            onClick={() => switchCandidateGame(candidate.id, bestAlt.gameId)}
                          >
                            {bestAlt.matched
                              ? t('importModal.quickSwitchTargetWithChar', {
                                  game: getGameLabel(bestAlt.gameId),
                                  character: bestAlt.characterFolder
                                })
                              : t('importModal.quickSwitchTarget', {
                                  game: getGameLabel(bestAlt.gameId)
                                })}
                          </button>
                        ) : bestAlt ? (
                          <span className="muted small">
                            {t('importModal.engineMismatchUnconfiguredHint', {
                              game: getGameLabel(bestAlt.gameId)
                            })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : ev.isCrossGameWarn && bestAlt ? (
                    <div
                      className="import-inline-alert is-warn"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="import-alert-text">
                        <Icon name="info" size={13} />
                        <span>{t('importModal.crossGameMatchTip')}</span>
                      </span>
                      <div className="import-alert-actions">
                        {altExtraCount > 0 ? (
                          <span className="import-more-matches">
                            {t('importModal.moreMatchesCount', { count: altExtraCount })}
                          </span>
                        ) : null}
                        {bestAlt.configured ? (
                          <button
                            type="button"
                            className="import-quick-switch-btn"
                            onClick={() => switchCandidateGame(candidate.id, bestAlt.gameId)}
                          >
                            {t('importModal.quickSwitchTargetWithChar', {
                              game: getGameLabel(bestAlt.gameId),
                              character: bestAlt.characterFolder
                            })}
                          </button>
                        ) : (
                          <span className="muted small">
                            {t('importModal.engineMismatchUnconfiguredHint', {
                              game: getGameLabel(bestAlt.gameId)
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : null}

                  {!ev.isAsi ? (
                    <div
                      className="import-candidate-controls"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <input
                        className="input small-input import-name-input"
                        value={modNames[candidate.id] ?? candidate.modName}
                        onChange={(event) =>
                          setModNames((current) => ({
                            ...current,
                            [candidate.id]: event.target.value
                          }))
                        }
                        placeholder={t('importModal.targetNamePlaceholder')}
                        title={t('importModal.targetNameTooltip')}
                        disabled={submitting || ev.isEngineMismatch || ev.isTargetUnconfigured}
                      />
                      <select
                        className="select compact-select import-upgrade-select"
                        value={selectedOverwrite}
                        onChange={(event) => {
                          const value = event.target.value
                          setManualOverwriteChoices((current) => {
                            const next = new Set(current)
                            next.add(candidate.id)
                            return next
                          })
                          setOverwriteTargets((current) => ({
                            ...current,
                            [candidate.id]: value
                          }))
                        }}
                        title={t('importModal.upgradeTargetTooltip')}
                        disabled={
                          submitting ||
                          ev.isEngineMismatch ||
                          ev.isTargetUnconfigured ||
                          existingMods.length === 0 ||
                          !gChars.some((c) => c.folder === assigned)
                        }
                      >
                        <option value="">
                          {existingMods.length > 0
                            ? t('importModal.upgradeTargetAuto')
                            : t('importModal.upgradeTargetNoExisting')}
                        </option>
                        {existingMods.length > 0 ? (
                          <option value={KEEP_BOTH_VALUE}>{t('importModal.keepBothOption')}</option>
                        ) : null}
                        {existingMods.map((mod) => (
                          <option key={mod.folderName} value={mod.folderName}>
                            {t('importModal.upgradeTargetOption', {
                              name: mod.name,
                              status: mod.enabled ? t('common.enabled') : t('common.disabled')
                            })}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Modal>
    {editingPack && editingPlan && editingCoverPackIdx !== null ? (
      <CoverPackImportModal
        preview={editingPack}
        games={games}
        busy={submitting}
        initialSelectedIds={editingPlan.selectedIds}
        initialTier={editingPlan.tier}
        confirmLabel={t('importModal.coverPackApplyDraft')}
        onClose={() => setEditingCoverPackIdx(null)}
        onConfirm={async (selections, meta) => {
          setCoverPackPlans((prev) =>
            prev.map((p, i) =>
              i === editingCoverPackIdx
                ? {
                    ...p,
                    enabled: selections.length > 0,
                    selections,
                    selectedIds: meta.selectedIds,
                    tier: meta.tier,
                    customized: true
                  }
                : p
            )
          )
          setEditingCoverPackIdx(null)
        }}
      />
    ) : null}
    </>
  )
}
