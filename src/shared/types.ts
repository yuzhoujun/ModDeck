export type GameId =
  | 'wuthering-waves'
  | 'honkai-star-rail'
  | 'zzz'
  | 'endfield'
  | 'genshin-impact'
  | 'honkai-impact-3'
  | 'silver-palace'
  | 'neverness-to-everness'
  | (string & {})

export type ModEngine = 'xxmi' | 'ue-pak'

export type CharacterKind = 'character' | 'utility'

export const VIRTUAL_UNCATEGORIZED_FOLDER = '_uncategorized'

export interface EnginePathConfig {
  modsPath: string
  gamePath?: string
  loaderPath?: string
  launchArgs?: string
}

export interface AuroraModMeta {
  version?: string
  author?: string
  supportLink?: string
}

export interface GameDef {
  id: GameId
  name: string
  nameEn?: string
  shortName: string
  shortNameEn?: string
  loader: string
  defaultEngine?: ModEngine
  supportedEngines?: ModEngine[]
  auroraGameKey?: string
  defaultModsSubpath?: string
  exeHint?: string
  accent?: string
  isCustom?: boolean
  locales?: Record<string, { name?: string; shortName?: string }>
}

export interface GameSettings {
  modsPath: string
  gamePath?: string
  loaderPath?: string
  launchArgs?: string
  engine?: ModEngine
  engineProfiles?: Record<string, EnginePathConfig>
}

export function getEffectiveGameEngine(game: GameDef, settings?: GameSettings | null): ModEngine {
  const req = settings?.engine
  if (req === 'ue-pak' || req === 'xxmi') {
    if (!game.supportedEngines?.length || game.supportedEngines.includes(req)) {
      return req
    }
  }
  return game.defaultEngine === 'ue-pak' ? 'ue-pak' : 'xxmi'
}

export function getEffectiveLoaderLabel(game: GameDef, engine: ModEngine): string {
  if (engine === 'ue-pak') {
    if (game.auroraGameKey) return 'Aurora'
    const upper = (game.loader || '').trim().toUpperCase()
    if (['XXMI', '3DMIGOTO', 'WWMI', 'SRMI', 'ZZMI', 'EFMI', 'GIMI', 'HIMI', 'UE PAK'].includes(upper)) {
      return 'UE Paks'
    }
    return game.loader || 'UE Paks'
  }
  const lower = (game.loader || '').trim().toLowerCase()
  if (lower === 'aurora' || lower === 'ue paks' || lower === 'ue pak') {
    if (game.id === 'wuthering-waves') return 'WWMI'
    return '3DMigoto'
  }
  return game.loader || '3DMigoto'
}

export interface UiSettings {
  language: 'auto' | 'zh-CN' | 'en-US' | 'en' | (string & {})
  sortCharacters: 'custom' | 'name' | 'count'
  sortMods: 'name' | 'recent' | 'enabled' | 'custom'
  showHidden: boolean
  characterFilter: 'all' | 'withMods' | 'empty' | 'characters' | 'utility' | 'conflicts'
  overlayHotkey: string
  reloadHotkey: string
  overlayPinned: boolean
  modSelectMode: 'single' | 'multi'
  allowHotkeySend: boolean
  envCheckEnabled: boolean
  envCheckNeverPrompt: boolean
  autoReloadF10: boolean
  autoReloadModToggle: boolean
  autoReloadModPreset: boolean
  autoReloadRosterPreset: boolean
  autoSyncBeforeSavePreset?: boolean
  variableIgnoreRules?: string[]
  ignoredModDirs?: string[]
  updateMirrorMode?: 'direct' | 'ghfast' | 'ghproxy' | 'custom' | string
  updateCustomMirror?: string
  autoCheckUpdates?: boolean
  includePrereleases?: boolean
  ignoredUpdateVersion?: string
  postReloadSyncDelay?: number
  recentModCount: number
  closeBehavior: 'quit' | 'minimize'
}

export interface RecentMod {
  gameId: GameId
  characterFolder: string
  modFolder: string
  name: string
  at: number
}

export type EnvironmentStatus = 'ok' | 'missing-line' | 'missing-file' | 'no-root'

export interface EnvironmentShaderCacheInfo {
  enabledInIni: boolean | null
  dirExists: boolean
  fileCount: number
  totalBytes: number
}

export interface EnvironmentShaderFixesInfo {
  dirExists: boolean
  fileCount: number
  sampleFiles: string[]
}

export interface EnvironmentCheck {
  gameId: GameId
  modsPath: string
  root: string
  d3dxPath: string
  status: EnvironmentStatus
  detail?: string
  shaderCache?: EnvironmentShaderCacheInfo
  shaderFixes?: EnvironmentShaderFixesInfo
  autoSaveInterval?: number
  reloadConfigKey?: string
  reloadConfigDisplay?: string
  loaderVersion?: string
  engine?: ModEngine
  auroraExe?: string
  everlightReady?: boolean
  auroraAddons?: AuroraAddonStatus[]
  conflictingWin64Files?: string[]
}

export interface AuroraAddonStatus {
  key: string
  label: string
  enabled: boolean
}

export interface SyncAutoSaveIntervalResult {
  ok: boolean
  updatedCount: number
  skippedCount: number
  error?: string
}

export interface ClearShaderCacheResult {
  ok: boolean
  deletedFiles?: number
  freedBytes?: number
  error?: string
}

export interface ImportSettings {
  mode?: 'copy' | 'move'
  deleteArchiveAfter: boolean
  overwriteExisting: boolean
  rosterRemoteUrl?: string
}

export interface Settings {
  schemaVersion: number
  activeGameId: GameId
  xxmiRoot?: string
  auroraRoot?: string
  games: Record<string, GameSettings>
  customGames?: GameDef[]
  hiddenGameIds?: string[]
  onlyShowConfiguredGames?: boolean
  ui: UiSettings
  import: ImportSettings
  characterOrders: Record<string, string[]>
  modOrders: Record<string, string[]>
  recentMods: RecentMod[]
}

export interface CharacterMeta {
  displayName?: string
  aliases?: string[]
  canonicalEnName?: string
  coverFile?: string
  order?: number
  hidden?: boolean
  note?: string
  kind?: CharacterKind
  selectMode?: 'single' | 'multi'
}

export interface MetadataStore {
  schemaVersion: 1
  games: Record<string, Record<string, CharacterMeta>>
  /** 每个游戏第一次扫描的时间；用于区分“已有角色”和“后来新增的角色”。 */
  rosterInitialized?: Record<string, number>
}

export interface CharacterInfo {
  folder: string
  displayName: string
  aliases: string[]
  canonicalEnName?: string
  canonicalZhName?: string
  modCount: number
  enabledCount: number
  hiddenCount: number
  hasCover: boolean
  coverUrl: string | null
  known: boolean
  order: number
  kind: CharacterKind
  selectMode?: 'single' | 'multi'
  isVirtual?: boolean
}

export interface ModInfo {
  characterFolder: string
  folderName: string
  name: string
  enabled: boolean
  hasIni: boolean
  previewUrl: string | null
  updatedAt: number
  fileCount?: number
  modKind?: ModEngine
  pakFiles?: string[]
  pakMissingCompanions?: boolean
  modMeta?: AuroraModMeta
  requiresRestart?: boolean
}

export interface ModHotkey {
  section: string
  key: string
  keyType?: string
  hintKind?: 'hold' | 'mouse' | 'modifier-hold'
  sourceFile?: string
  line?: number
}

export interface CreateCharacterInput {
  folder: string
  displayName?: string
  aliases?: string[]
  kind?: CharacterKind
  coverDataUrl?: string
}

export interface OverlayDetailRequest {
  gameId: GameId
  characterFolder: string
  modFolder: string
}

export interface ModDetails {
  characterFolder: string
  folderName: string
  name: string
  path: string
  enabled: boolean
  fileCount: number
  sizeBytes: number
  updatedAt: number
  iniFiles: string[]
  hotkeys: ModHotkey[]
  previewUrl: string | null
  modKind?: ModEngine
  pakFiles?: string[]
  pakMissingCompanions?: boolean
  modMeta?: AuroraModMeta
  docFiles?: string[]
  requiresRestart?: boolean
}

export interface GameSnapshot {
  game: GameDef
  settings: GameSettings
  characters: CharacterInfo[]
  totalMods: number
  enabledMods: number
  modsPathExists: boolean
}

export interface RosterSyncStatus {
  remoteUrl: string
  updatedAt?: string
  gameCounts: Record<GameId, number>
  hasRemoteCache: boolean
}

export interface RosterSyncResult {
  ok: boolean
  updatedAt?: string
  addedOrUpdated?: number
  createdFoldersCount?: number
  error?: string
  status?: RosterSyncStatus
}

export interface Bootstrap {
  pendingPresetCount?: number
  settings: Settings
  games: GameDef[]
  snapshot: GameSnapshot | null
  appVersion: string
  justUpdatedFrom?: string
  rosterMap?: Record<GameId, string[]>
  customLocales?: Record<string, Record<string, any>>
}

export interface ImportRequest {
  gameId: GameId
  archivePaths?: string[]
  folderPaths?: string[]
  targetCharacter?: string
  passwords?: Record<string, string>
}

export interface CandidateGameMatch {
  gameId: GameId
  characterFolder: string
  matchReason: string
  score: number
  matched: boolean
  configured: boolean
  engineCompatible: boolean
  protagonistGenderAmbiguous?: boolean
}

export interface ImportCandidate {
  id: string
  sourcePath: string
  sourceName: string
  modName: string
  extractedDir: string
  suggestedCharacter: string
  matchReason?: string
  hasIni: boolean
  payloadKind?: 'xxmi' | 'ue-pak' | 'asi' | 'unknown'
  pakFiles?: string[]
  pakMissingCompanions?: boolean
  engineMismatch?: boolean
  recommendedGameId?: string
  protagonistGenderAmbiguous?: boolean
  gameMatches?: CandidateGameMatch[]
}

export interface AutoCategorizeMove {
  modName: string
  targetCharacter: string
}

export interface AutoCategorizeResult {
  ok: boolean
  movedCount: number
  skippedCount: number
  moves: AutoCategorizeMove[]
  error?: string
}

export interface CharacterFolderRenameItem {
  from: string
  to: string
  merged: boolean
}

export interface NormalizeCharacterFoldersResult {
  ok: boolean
  renamedCount: number
  mergedCount: number
  skippedCount: number
  renames: CharacterFolderRenameItem[]
  error?: string
}

export interface MoveModResult {
  ok: boolean
  newFolderName?: string
  error?: string
}

export interface ModDocReadResult {
  ok: boolean
  fileName: string
  content: string
  truncated: boolean
  error?: string
}

export interface ImportParseRequest {
  gameId: GameId
  paths: string[]
  targetCharacter?: string
  passwords?: Record<string, string>
}

export interface ImportParseError {
  source: string
  message: string
  sourcePath?: string
  code?: 'PASSWORD_REQUIRED' | 'WRONG_PASSWORD' | string
}

export interface ImportParseResult {
  sessionId: string
  candidates: ImportCandidate[]
  errors: ImportParseError[]
  coverPacks?: CoverPackPreviewResult[]
}

export interface ImportCommitItem {
  id: string
  gameId?: GameId
  characterFolder: string
  modName?: string
  overwriteTarget?: string
}

export interface ImportCommitRequest {
  sessionId: string
  gameId: GameId
  items: ImportCommitItem[]
}

export interface ImportResultItem {
  source: string
  ok: boolean
  message?: string
  characters?: string[]
  mods?: string[]
}

export interface ImportResult {
  items: ImportResultItem[]
  importedMods: number
  createdCharacters: string[]
  affectedGames?: GameId[]
}

export interface SettingsPatch {
  activeGameId?: GameId
  xxmiRoot?: string
  auroraRoot?: string
  games?: Record<string, Partial<GameSettings>>
  customGames?: GameDef[]
  hiddenGameIds?: string[]
  onlyShowConfiguredGames?: boolean
  ui?: Partial<UiSettings>
  import?: Partial<ImportSettings>
}

export interface AutoDetectPathsResult {
  ok: boolean
  xxmiRoot?: string
  auroraRoot?: string
  detectedGames: GameId[]
  missingLoaders?: Array<'xxmi' | 'aurora' | string>
  settings?: Settings
  error?: string
}

export interface AppInfo {
  version: string
  electron: string
  node: string
  chrome: string
  platform: string
  userData: string
}

export interface ToggleResult {
  ok: boolean
  reloaded?: boolean
  requiresRestart?: boolean
  error?: string
}

export interface SaveModPresetOptions {
  syncF10?: boolean
}

export interface SaveModPresetResult extends ToggleResult {
  syncedF10?: boolean
  possibleStale?: boolean
  staleReason?: 'unsynced-game-running' | 'pending-queue' | 'f10-timeout'
  duplicatePresetId?: string
}

export interface InstallModeInfo {
  mode: 'installer' | 'portable' | string
  installDir?: string
  exeDir: string
  canSelfUpdate: boolean
}

export interface UpdateCheckResult {
  ok: boolean
  currentVersion: string
  latestVersion?: string
  hasUpdate: boolean
  releaseUrl?: string
  releaseNotes?: string
  assetName?: string
  assetUrl?: string
  mirroredAssetUrl?: string
  assetSize?: number
  publishedAt?: string
  installMode: 'installer' | 'portable' | string
  sourceUsed?: string
  error?: string
}

export interface UpdateInstallResult {
  ok: boolean
  mode: string
  launched: boolean
  message?: string
  downloadedPath?: string
  error?: string
}

export interface D3dxSyncStatus {
  exists: boolean
  filePath?: string
  mtimeMs: number
  autoSaveInterval: number
  gameRunning: boolean
  pendingCount: number
}

export interface IniVariableInfo {
  key: string
  name: string
  defaultValue: string
  persist: boolean
  ignored: boolean
  ignoreSource?: 'builtin' | 'global' | 'local'
  sourceFile: string
  drivenByKeys: string[]
  usedInSections: string[]
  linkedVars: string[]
}

export interface IniCommandDependency {
  triggerSection: string
  targetSection: string
  relation: 'run' | 'condition' | 'write'
  variables: string[]
}

export interface IniHashDeclaration {
  hash: string
  kind: 'texture' | 'shader' | 'other'
  section: string
  file: string
}

export interface OversizedDdsFile {
  file: string
  sizeBytes: number
}

export interface ModStaticAnalysis {
  variables: IniVariableInfo[]
  dependencies: IniCommandDependency[]
  hashes: IniHashDeclaration[]
  nonPersistControlVars: string[]
  localIgnoreRules: string[]
  hasLocalIgnoreFile: boolean
  oversizedDdsFiles?: OversizedDdsFile[]
}

export type ConflictSeverity = 'high' | 'warning' | 'info'

export interface CharacterHashConflict {
  hash: string
  kind: 'texture' | 'shader' | 'other'
  severity?: ConflictSeverity
  mods: Array<{
    folderName: string
    name: string
    sections: string[]
    files: string[]
    lines?: number[]
  }>
}

export type AuditRuleCategory =
  | 'shader-override'
  | 'embedded-shader-regex'
  | 'duplicate-fx-plugin'
  | 'mutually-exclusive-fx'
  | 'hash-collision'
  | 'hotkey-collision'
  | 'iniparams-contention'
  | 'small-index-skip'
  | 'efmi-advisory'
  | 'oversized-dds'
  | 'shader-fixes'
  | 'shader-cache'
  | 'pak-asset-collision'
  | 'pak-filename-collision'
  | 'pak-missing-companions'
  | 'pak-chunk-collision'
  | 'pak-legacy-llc'
  | 'pak-category-multi'
  | 'ue-plugin-overlap'
  | 'ue-env-conflict'

export interface ConflictAuditModLocation {
  characterFolder: string
  folderName: string
  name: string
  file: string
  line: number
  section?: string
  snippet?: string
  unguarded?: boolean
}

export interface GameConflictAuditItem {
  id: string
  severity: ConflictSeverity
  category: AuditRuleCategory
  scope?: 'intra' | 'cross' | 'env'
  hotkey?: string
  register?: string
  message: string
  detail?: string
  hash?: string
  filterIndex?: string
  locations: ConflictAuditModLocation[]
}

export interface CharacterConflictSummary {
  borderSeverity?: 'high' | 'warning'
  intraRenderHighCount: number
  intraRenderWarnCount: number
  crossRenderSeverity?: 'high' | 'warning'
  crossRenderHighCount: number
  crossRenderWarnCount: number
  crossRenderNonRegCount: number
  crossRegisterCount: number
  crossRenderSamples: string[]
  hotkeyScope?: 'intra' | 'cross'
  intraHotkeyCount: number
  crossHotkeyCount: number
  hotkeyKeys: string[]
  hasAny: boolean
}

export interface GameConflictAuditReport {
  gameId: GameId
  modsPath: string
  scannedAt: number
  scannedMods: number
  scannedIniFiles: number
  environment?: EnvironmentCheck
  items: GameConflictAuditItem[]
  summary: {
    high: number
    warning: number
    info: number
  }
}

export interface SimpleResult {
  ok: boolean
  error?: string
  path?: string
}

export interface ModVariantPreset {
  id: string
  name: string
  modName: string
  characterFolder: string
  activeIniFiles: string[]
  variables?: Record<string, string> // 3DMigoto/XXMI 变量快照（如 "$\endmin\clothcolor": "1"）
  isActive?: boolean
  isPending?: boolean
  updatedAt: number
}

export interface SaveModPresetInput {
  name: string
  activeIniFiles?: string[]
  variables?: Record<string, string>
}

export interface ModAssignmentItem {
  modName: string // 纯净名（不带 DISABLED_）
  presetId?: string // 绑定的单 Mod 变体预设 id（如 '__default__' 或 自定义预设 id）
}

export interface CharacterModAssignment {
  modName?: string // 兼容旧版单一 Mod 纯净名
  presetId?: string // 兼容旧版单一预设 id
  mods?: ModAssignmentItem[] // 新版支持多 Mod 配置列表（单选或多选）
}

export function getAssignmentModItems(
  assignment?: CharacterModAssignment | null
): ModAssignmentItem[] {
  if (!assignment) return []
  if (Array.isArray(assignment.mods) && assignment.mods.length > 0) {
    return assignment.mods.filter((m) => !!m.modName)
  }
  if (assignment.modName) {
    return [{ modName: assignment.modName, presetId: assignment.presetId }]
  }
  return []
}

export interface RosterPreset {
  id: string
  name: string
  gameId: GameId
  updatedAt: number
  assignments: Record<string, CharacterModAssignment> // key: characterFolder
}

export interface SaveRosterPresetInput {
  name: string
  assignments: Record<string, CharacterModAssignment>
}

/**
 * 单 Mod 预设导出/导入文件结构 (*.moddeck-preset.json)
 */
export interface ModPresetExportFile {
  moddeckFileType: 'mod-preset'
  version: 1
  gameId: GameId
  characterFolder: string
  modName: string
  exportedAt: number
  presets: Array<{
    name: string
    activeIniFiles: string[]
    variables: Record<string, string>
  }>
}

/**
 * 全角色池方案导出/导入文件结构 (*.moddeck-scheme.json)
 * 增强携带预设名称、变体变量与 ini 映射，确保跨设备导入时可自动匹配并恢复变体
 */
export interface RosterPresetExportFile {
  moddeckFileType: 'roster-scheme'
  version: 1
  gameId: GameId
  exportedAt: number
  scheme: {
    name: string
    gameId: GameId
    assignments: Record<
      string,
      {
        mods: Array<{
          modName: string
          presetId?: string
          presetName?: string
          presetVariables?: Record<string, string>
          presetActiveInis?: string[]
        }>
      }
    >
  }
}

/**
 * 方案导入检查与匹配预览报告
 */
export interface RosterSchemeImportInspection {
  ok: boolean
  error?: string
  schemeName?: string
  sourceGameId?: GameId
  targetGameId?: GameId
  totalCharacters: number
  matchedCharacters: number
  totalMods: number
  matchedMods: number
  missingCharacters: string[]
  missingMods: Array<{ characterFolder: string; modName: string }>
  matchedItems: Array<{ characterFolder: string; modName: string; presetName?: string }>
  rawExport?: RosterPresetExportFile
}

export interface ExportPresetResult {
  ok: boolean
  error?: string
  filePath?: string
  count?: number
}

export interface ImportPresetsResult {
  ok: boolean
  error?: string
  count?: number
  names?: string[]
}

export interface ImportRosterResult {
  ok: boolean
  error?: string
  schemeId?: string
  schemeName?: string
}

export interface StorageCategoryStat {
  key: 'config' | 'covers' | 'backups' | 'logs'
  fileCount: number
  totalBytes: number
}

export interface ModBackupEntry {
  id: string
  timestampDir: string
  createdAt: number
  gameId: GameId
  characterFolder: string
  modName: string
  totalBytes: number
  fileCount: number
  backupPath: string
  targetExists: boolean
}

export interface StorageOverview {
  dataDir: string
  totalBytes: number
  categories: StorageCategoryStat[]
  backups: ModBackupEntry[]
}

export interface ConfigBundleManifest {
  moddeckFileType: 'config-bundle'
  version: 1
  appVersion: string
  exportedAt: number
  stats: {
    customGames: number
    characterMeta: number
    coverFiles: number
    modPresetFiles: number
    rosterPresets: number
    languageFiles: number
  }
}

export interface ConfigBundleInspection {
  ok: boolean
  error?: string
  filePath?: string
  manifest?: ConfigBundleManifest
}

export interface ImportConfigBundleOptions {
  preserveExistingPaths: boolean
}

export interface ImportConfigBundleResult {
  ok: boolean
  error?: string
  snapshotDir?: string
  restored?: {
    customGames: number
    characterMeta: number
    coverFiles: number
    modPresetFiles: number
    rosterPresets: number
    languageFiles: number
  }
}

export interface ImportCoverPackResult {
  ok: boolean
  matchedCount: number
  skippedCount: number
  unmatchedCount: number
  gamesAffected: string[]
  skippedUnconfiguredGames?: string[]
  error?: string
}

export type CoverPackTier = 'original' | 'hd' | 'smooth'

export interface CoverPackTierVariant {
  tier: CoverPackTier | string
  zipPath: string
  fileSize: number
}

export interface CoverPackPreviewItem {
  id: string
  gameId: string
  folder: string
  displayName: string
  enName: string
  hasExistingCover: boolean
  selectedSkin?: string
  skinCount: number
  qualityScore: number
  previewDataUrl?: string
  availableTiers: CoverPackTierVariant[]
}

export interface CoverPackPreviewResult {
  ok: boolean
  zipPath: string
  packName?: string
  availableTiers: string[]
  items: CoverPackPreviewItem[]
  unmatchedCount: number
  skippedUnconfiguredGames?: string[]
  error?: string
}

export interface CoverPackCommitItem {
  gameId: string
  folder: string
  zipPath: string
}

/**
 * 判断是否为非独立角色的功能/工具/UI/世界等系统级分类目录
 */
export function isUtilityCategory(char: { displayName?: string; folder?: string; kind?: string }): boolean {
  if (char.kind === 'utility') return true
  const testStr = `${char.displayName || ''} ${char.folder || ''}`
  return /(?:UI|界面|功能|工具|其他|其它|世界|大世界|NPC|武器|Weapon|Glider|Vehicle|Others?|Tools?|Function|OpenWorld)/i.test(testStr)
}
