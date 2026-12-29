# Changelog

[简体中文 (CHANGELOG.zh-CN.md)](CHANGELOG.zh-CN.md) | [v1.0.0 - v2.5.0 Archive](docs/CHANGELOG_V2_ARCHIVE.md)

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning 2.0.0](https://semver.org/).

## [Unreleased]

## [4.0.0] - 2026-12-29

### Added

- **Multi-Engine Architecture (`schemaVersion: 4`)**: Added `ModEngine` (`xxmi` / `ue-pak`) abstraction with independent per-engine `engineProfiles` (seamless v3 migration) and expanded the built-in catalog to **8 games** (`EFMI`, dual-engine `WWMI`, `ZZMI`, `SRMI`, `GIMI`, `HIMI`, `Silver Palace`, and pure UE Pak `Neverness to Everness`) plus dual-engine custom games.
- **UE4/UE5 Pak & Aurora Interoperability (`ue_pak.rs`)**: `.pak` ↔ `.pak.disabled` toggling (leaving `.ucas`/`.utoc` intact), flat (`_uncategorized` with one-click **Auto-Categorize**) and grouped (`AU GRP - <Character>/`) folder compatibility, one-click **Unify folder language**, `mod.json` metadata & `.txt`/`.md` doc preview, and three-tier launch with atomic `selected_game` sync before `Aurora --quick-start`.
- **Smart Multi-Game Import Workbench & Chunked Streaming**: Payload signature detection (`xxmi`, `ue-pak`, `asi` blocked with guidance, `unknown`), per-item target game/character dropdowns in mixed batches, wrapper stripping (`MOD\` / `AuroraMods\`) preserving upper-level metadata/docs, IoStore trio completeness checks, and **8 MiB chunked file-drop streaming (up to 4 GiB)** to prevent WebView2 OOM crashes on large archives.
- **Offline Zero-Injection UE5 Blueprint Hotkey Extractor & SPF `mod.ini` Parser**: Pure-Rust offline parser for unencrypted `.utoc`/`.ucas` Zen Package `FNameMap` tables paired with authoritative SPF `mod.ini` parsing, wired into both `ModDetailsPanel` and the restored UE Pak `overlay-detail` side window.
- **Aurora Quick Overlay Hotkeys**: Added `F9` toggle visibility and `F10` reload controls for Aurora games and synced `onlyShowConfiguredGames` filtering into `OverlayApp`.
- **UE5 `.utoc` Asset Collision & Plugin Overlap Audit**: Layer 1 structural checks (duplicate `.pak`, non-zero `pakchunk`, missing IoStore trio, `.pak.llc` leftovers, multi-pak coexistence, `Binaries\Win64` proxy conflicts) + Layer 2 unencrypted `.pak` & enabled `.utoc` `.uasset`/`.umap` path overlaps (ignoring `.pak.disabled`) + exact `SPF.asi`/`spf.ini` vs Aurora addon overlap detection + generic functional-bucket overlap heuristic + UE hotkey collision audit (utility-category collisions promoted to `warning` with blue keyboard badge).
- **Character Avatar Pack Import & Direct Drag-and-Drop**: Placed under **Settings -> Import & Scan** with direct main-window drag-and-drop detection (`"format": "moddeck-cover-pack"` or valid v1/v2 manifest, standalone or mixed alongside mods). Offers a pinned top bar with default non-overwrite import for configured games only, plus an interactive **CoverPackImportModal** featuring 3 quality tiers (`original` / `hd` / `smooth`), multi-skin auto-ranking, per-game collapsible cards with sticky headers and independent quick-selection controls, and `AU GRP - ` prefix matching (never modifying game files).
- **8-Game Protagonist Roster Completion & Neutral-Alias Guard**: Completed separated male/female protagonist entries across all 8 built-in games (`Aether`/`Lumine`, `Caelus`/`Stelle`, `Wise`/`Belle`, `Hugin`/`Wuning`, `Male Rover`/`Female Rover`, `Endministrator (M)`/`(F)`, `Zero (M)`/`(F)`, `Dreamseeker`) and excluded shared neutral aliases (`Traveler`, `Trailblazer`, `Rover`, `Detective`, `Zero`, `Endministrator`) from cross-gender merging.
- **Custom Context Menu & Same-Engine Move**: Disabled WebView2 default context menu and added single-mod custom menu + same-engine cross-category / cross-game move (`move_mod`).
- **Zero-Intrusion 2× Screenshot Pipeline**: Added `scripts/screenshots/` (IPC mock sandbox + headless built-in Edge @2× Retina) generating bilingual WebP screenshots (`npm run docs:screenshots`) without touching production code or bundle size.
- **Settings Redesign**: Reorganized Settings into 6 vertical sections with split loader / collapsible preset / custom game cards, compact `onlyShowConfiguredGames` toggle, and dual-engine `3DMigoto / XXMI` + `UE Paks / Aurora` environment cards.

### Changed

- **Unified Conflict Visual Language Across Both Engines**: Standardized UE conflict `scope` values to `"intra"` / `"cross"` / `"env"`, added UE category-view expandable conflict banners & semantic row tags, synced the **Conflict Audit** button onto XXMI category banners, distinguished yellow/blue keyboard badge tooltips, refined collapsible hotkey group labels for UE, and refined updater reinstall button labels (`Latest` / `Stable` / `Pre-release`).
- **Full-Stack Performance Optimization**: Converted heavy disk-I/O Tauri commands (`bootstrap`, `scan_game`, `get_mods`, `get_mod_details_cmd`, `toggle_mod_cmd`, `scan_character_hash_conflicts`, `audit_game_conflicts`, `clear_shader_cache`) to `async fn` + `spawn_blocking`, eliminated self-triggered double refresh storms on mod toggle, added 350ms debounced signature-gated conflict audits with stale-response discarding, added a 30s TTL cache for `ShaderCache` stats, reused single-pass `UtocIndex` parsing in `ue_pak.rs`, and deferred hidden `OverlayApp` refreshes until visible.

### Fixed

- **CoverPackImportModal Scrolling**: Fixed flexbox shrinking/clipping (`flex-shrink: 0` without `overflow: hidden` on `.cover-pack-group`) so large multi-game packs scroll smoothly with opaque sticky headers.

### Removed

- Removed legacy Electron v2 residual cleanup banner, card, IPC, and obsolete `docs/ModDeck.*.png` screenshots (replaced by `docs/screenshots/*.webp`).

## [3.2.0] - 2026-12-03

### Added

- **Non-API `releases.atom` Release Notes Fallback (`updater.rs`)**: Extracted and sanitized `<content type="html">` bilingual Markdown notes (plus `<updated>` timestamp) directly from `github-atom` and `mirror-atom` update feeds so **Settings -> About** continues rendering formatted release notes even when `api.github.com` is rate-limited or unreachable.
- **README Section 9 (Related Repositories & Credits) & Repo Cleanup**: Documented [SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher) and [BakaMai/EFMI-Conflict-Auditor](https://github.com/BakaMai/EFMI-Conflict-Auditor) in bilingual READMEs and removed the orphaned `docs/image/` directory.
- **Per-Category Discrete Single/Multi Select Mode (`#10`)**: Stored `selectMode` (`'single' | 'multi'`) independently per character/utility category inside `characters.json` (synced seamlessly between the Main Window category view and Quick Overlay, falling back to `ui.modSelectMode` for untouched categories).
- **Global `<GlobalTooltip />` Dark Portal Layer**: Added a root-level `<GlobalTooltip />` interceptor across all three windows (`App`, `OverlayApp`, `OverlayDetailApp`) that replaces native OS `title` tooltips with ModDeck's dark glassmorphic tooltip portal, suppresses parent/ancestor tooltip duplication (eliminating double popovers on character cards and badges), supports instant tooltip triggers (`data-tooltip-instant="true"`), and clamps placement within the viewport.
- **Updater Pre-Release Opt-In & One-Click Reinstall (`Settings -> About`)**: Added a persistent **Receive pre-release updates** checkbox (default off; strictly determines whether update checks and **Reinstall Latest** / **Reinstall Stable** pull from `{Stable}` or `{Stable + Pre-release}`) and a one-click reinstall action reusing the download, verification, and in-place upgrade pipeline.
- **Cross-Mod `IniParams` (`x100..x255`) Write Contention & `[Present]` Guard Checks**: Parsed `[Present]` -> `CommandList*` call chains and section read/write accesses across global `x/y/z/w 100..255` registers to flag unguarded `[Present]` writes missing `$object_detected`/`$active` guards (consolidated per mod) and cross-mod register contention grouped by identical participating mod sets (`high` same-character, `warning` unguarded/post-CustomShader cross-character, `info` guarded shared templates), with a new **Variables & Registers** category filter pill in **Conflict Audit**.
- **Small-Index `handling = skip` & EFMI Architecture Advisories**: Surfaced low-noise `info` advisories for `[TextureOverride*]` sections using `handling = skip` with `match_index_count <= 24` and no `$` variable guard, and scoped legacy symbol (`CrossIBClassifier`, `record_bones_cs`, `redirect_cb1_cs`) plus `$required_efmi_version` vs installed loader version checks specifically to Arknights: Endfield / EFMI.
- **Oversized `.dds` Texture (`> 32 MiB`) Loading Hint & Sanitized Markdown Summary Copy**: Added zero-dependency file-size checks for oversized `.dds` textures in both **Mod Details -> Static Diagnostics** and **Conflict Audit**, plus a **Copy Diagnostic Summary** button (`format_conflict_audit_markdown`) generating compact, path-sanitized Markdown without exposing local disk paths.
- **Orthogonal Main-View Conflict Indicators & Click-to-Audit Filtering (`#8`)**: Separated card borders (intra-category render/FX conflicts), corner status dots (cross-category/global render conflicts; only `high` pulses while `warning` stays static), and non-intrusive keyboard badges (hotkey collisions without tinting card borders); clicking a corner badge opens the Conflict Audit modal pre-filtered to that category and issue type (`render` or `hotkeys`), and the library filter dropdown now includes a **With conflicts** option.
- **Direct `.ini` File Quick-Open (`open_mod_ini_file`)**: Added one-click buttons in **Conflict Audit** locations and **Mod Details** (both hotkey bindings with file/line metadata and `.ini` file chips) to open the target `.ini` file directly in the system default editor, with strict mod-directory boundary and extension validation.
- **Auto-Detected Per-Game `d3dx.ini` Reload Key & Environment Sync (`Settings -> Environment`)**: Read `reload_config` and `settings_auto_save_interval` directly from each configured game's `d3dx.ini`, automatically send the active game's detected reload key when triggering reloads, surface cross-game `reload_config` mismatches, and manage `settings_auto_save_interval` per game (with one-click **Sync all games**) inside **Settings -> Environment** instead of the global **Advanced** tab.
- **Pre-Launch Conflict Guard (`#8`)**: Added background conflict scans on library/mod state changes plus a toolbar Conflict Audit count badge (and off-filter indicator) and a pre-launch confirmation dialog listing top active render/plugin conflicts with "Don't ask again this session".
- **Tiered Hotkey Collision Audit & Modal Category Filters**: Extended `audit_game_mods_conflicts` to normalize `[Key*]` bindings and classify same-character collisions and unguarded global collisions as `warning`, while grouping `$active`/`condition`-guarded cross-character key reuse into a collapsible `info` group; added **All / Render & Plugins / Hotkeys** category filter pills to `ConflictAuditModal`.
- **Import Batch Duplicate Target Guard**: Highlighted multiple checked items targeting the same character mod folder within a single import batch and prevented accidental self-overwriting until renamed, switched to "Import as new (keep existing)", or unchecked.
- **Mod Overwrite Backup Directory Shortcuts (`#9`)**: Added an **Open Backup Folder** action to both the **Local Data & Storage** overview and the **Mod Overwrite Backup History** header (`open_path("backups")`), along with a per-backup **Open Backup Directory** button (`open_backup_folder`) to open each snapshot directly in Explorer.
- **Built-In Roster Refresh & Comma-Separated Aliases**: Updated [roster.json](roster.json) (`2026-11-25`) with verified official CN/EN entries across all five built-in games (including `Typhoeus` / `Tiphlos`), exposed `"aliases"` across all entries, and added comma-delimited string/array alias parsing (`deserialize_roster_aliases`).

### Changed

- **Filter-Aware Conflict Audit Export & Scoped Severity Counts**: Scoped **Conflict Audit** severity pill counts to the active character filter and made both **Export TXT Report** and **Copy Diagnostic Summary** export the currently visible filtered subset when any filter is active.
- **Environment Card Root Pill & Sync Button Visibility**: Made the top-right `Root:` path badge in **Settings -> Environment** directly clickable to open the importer root in Explorer (removing the redundant bottom folder button), and kept **Sync all games** visible alongside each game's `settings_auto_save_interval` selector (disabled with an explanatory tooltip when fewer than two games have `d3dx.ini` configured).
- **Pre-Launch Guard Scope & Quick Overlay Clear Button**: Limited pre-launch confirmation prompts to `high`/`warning` render or FX plugin conflicts (pure hotkey collisions no longer block game/loader launch), and changed the **Quick Overlay** hotkey reset-to-empty button from `"Disabled"` to `"Clear"` (disabled when already empty).

### Fixed

- **Conflict Dot Routing for Register Warnings & Unified Tooltip Rendering**: Tracked cross-category render vs `IniParams` register counts separately per character card so clicking the status dot navigates accurately to **Render & Plugins**, **Variables & Registers**, or **All** instead of landing on an empty tab; replaced temporary badge CSS `::after` popovers with `<GlobalTooltip />`.
- **English Fallback & Instant Conflict Badge Popovers**: Fixed `i18n` key lookup to fall back through the active built-in English dictionary before Simplified Chinese and switched character-card conflict badges to overflow-safe CSS hover/focus popovers so tooltips render reliably in English and Chinese.
- **Unguarded Cross-Character Hotkey Culprit Attribution (`#8`)**: Tracked per-mod `condition` / `$active` guard state inside `hotkey:global-unguarded:*` so main-view card badges only flag unguarded source categories rather than marking every condition-guarded bystander category, and badged missing-condition entries inside **Conflict Audit**.

- **Folder Drag-and-Drop & Multi-Folder Import Discoverability (`#6`)**: Added WebView2 `FileSystemDirectoryEntry` (`webkitGetAsEntry`) directory traversal and backend drop-session folder staging (`stage_dropped_folder_file`, capped at 2 GiB with cleanup on commit/discard) so dragging mod folders onto the main window works cleanly alongside archives without breaking internal card/mod drag sorting, and surfaced Ctrl/Shift multi-select guidance on the **Import Folder** menu item.
- **Same-Name Mod Conflict Detection & Disabled-State Preservation (`#7`)**: Auto-matched incoming candidates against existing character mods (stripping `DISABLED_` prefixes case-insensitively) in the Import Preview dialog with explicit conflict/keep-both options; ensured `unique_dir_name` checks bare names across enabled and disabled siblings, and preserved `DISABLED_` state when overwriting disabled mod directories after backing up the previous copy.

## [3.1.0] - 2026-11-23

### Added

- **Per-Game Roster Scheme Storage & Seamless Auto-Migration**: Split roster schemes from root `%APPDATA%\ModDeck\roster-presets.json` into per-game `%APPDATA%\ModDeck\presets\<gameId>\roster-presets.json` automatically on startup/access, while maintaining full backwards compatibility and per-item ID merging when importing legacy `.moddeck-bundle` archives.
- **Optional `d3dx.ini` Loader Rule Toggles (`Settings -> Environment`)**: Added direct toggles for `[Include]` `exclude_recursive = DISABLED*` and `[Rendering]` `cache_shaders = 1 / 0` in `d3dx.ini`, refactored game cards with color-coded rule rows + full root path headers, and separated **ModDeck Library & Audit Ignores** (`EFMI-MCP`, `_*`, `.*`, plus custom entries) into its own card so ModDeck filters and XXMI loader rules remain clearly distinguished.
- **Mirrored Online Update Check & One-Click Upgrade (`Settings -> About`)**: Added offline-first manual update checks (plus opt-in startup checks, off by default) with a 4-tier detection chain (`api.github.com` REST API -> rate-limit-free `github.com/releases/latest` redirect & `releases.atom` feed -> configured proxy mirror Atom / `raw.githubusercontent.com` -> channel-guarded `jsDelivr` CDN), mirror prefix selection (`Direct`, `ghfast.top`, `gh-proxy.org`, `Custom`), a non-blocking bottom-right floating update toast that triggers once per app launch with auto-fade, close button, and per-version skip persistence (`ignoredUpdateVersion`), distribution mode detection (`installer` vs `portable`), and one-click upgrades launching the interactive NSIS setup wizard (with finish-page launch and shortcut options) or portable in-place self-replacement with foreground relaunch and post-update confirmation toast, plus formatted release notes that auto-select the active Chinese/English section.

### Fixed

- **Fixed NSIS Installer Languages Folder Packaging (`#4`)**: Bundled `languages/*.json` beside `ModDeck.exe` in Windows NSIS installer packages via `tauri.conf.json` `bundle.resources`, matching the portable layout so **Open Languages Directory** opens populated built-in dictionaries directly while keeping `%APPDATA%\ModDeck\languages\` overrides functional.
- **Fixed Cross-Mod Variable Leak & Missing `__default__` Duplicate Guard on 0-Variable Mods (`#5`)**: Fixed `read_active_d3dx_user_variables` fallback branch ingesting unrelated `$\\mods\\...` entries from `d3dx_user.ini` when a mod declared zero `persist` variables (e.g. INI-toggle UI mods), which had caused saving a new preset on Default to bypass duplicate protection against `__default__`.
- **Localized `"Default"` Duplicate Error & Reserved Name Guard**: Fixed `save_mod_preset` returning hardcoded Chinese `"默认"` when matching `__default__` under non-Chinese UI locales, and rejected reserved default preset names (`Default`, `默认`, `默认 (初始)`) when creating custom mod presets.
- Aligned global conflict audit folder skipping in `ini_analysis` with `library` rules so internal bridge folders (such as `_ModDeck_Preset_Bridge`) and external tool sandboxes do not produce false conflict warnings.

## [3.0.1] - 2026-11-19

### Added

- **Windows NSIS Installer & Uninstaller (`ModDeck-<version>-win-x64-setup.exe`)**: Added native NSIS installer packaging alongside the portable ZIP (`npm run package:installer`), supporting English/Simplified Chinese OS language matching, registry install-path persistence for automatic in-place upgrade targeting (`RestorePreviousInstallLocation`), and custom uninstaller hooks (`src-tauri/windows/hooks.nsh`) that also remove `%APPDATA%\ModDeck\` when opting into "Delete app data".
- **Legacy Electron Data Detection & Cleanup**: Added `clean_legacy_electron_data` plus startup banner and **Settings -> Storage & Backups** card to detect and safely clear obsolete Electron v2 Chromium caches, `ModDeckKeyHelper-v2`, `mod-presets.json`, and v2 logs for upgrading portable and installer users without touching current presets, covers, settings, or backups.
- **In-Repo Roadmap & Backlog**: Added `docs/ROADMAP.md` and `docs/ROADMAP.zh-CN.md` to track upcoming releases (`v3.1.0` per-game roster scheme split & mirrored online updater) and open ideas.

### Fixed

- Updated runtime labels under **Settings -> About** (`App Framework` / `Backend Core`) to accurately reflect Tauri 2 + Rust instead of Electron / Node.js.

## [3.0.0] - 2026-11-19

### Added

- **Tauri 2 + Rust Backend Migration**: Replaced the Electron main process, Chromium runtime, and external `ModDeckKeyHelper` executable with a single native `ModDeck.exe` powered by Tauri 2, Rust, and system WebView2.
- **Native Archive & Encoding Engine**: Built-in Rust handlers for `.zip`, `.7z`, and `.rar` streaming extraction, multi-charset entry auto-repair (`UTF-8`, `CP437`, `GB18030`, `Big5`, `Shift-JIS`, `EUC-KR`), encrypted archive password prompts, and automatic cleanup of HTML5 drag-and-drop staging folders.
- **Import Target Editing & Manual Upgrade Selection**: Added inline target folder renaming and per-candidate existing mod replacement selection in `ImportPreviewModal`, supporting backups for matching disabled folders (`DISABLED_<name>`).
- **INI Hotkey Type Awareness**: Extended `.ini` hotkey extraction to parse `type` per section and label `type = hold`, modifier-only triggers (`CTRL ALT`), and mouse buttons (`VK_LBUTTON`) cleanly with non-clickable passive badges in both Mod Details and `overlay-detail`.
- **WebView2 Runtime Preflight Check**: Detects missing Evergreen WebView2 Runtime entries in the Windows Registry at startup and offers a localized prompt linking to Microsoft's official download page.
- **Native Windows Integrations**: Implemented Win32 `SendInput` hotkey simulation (including punctuation keys, `VK_*`, hex keys, and `no_*` modifier releases), `CreateToolhelp32Snapshot` game process detection, `ShellExecuteW` UAC launcher elevation fallback, `FindFirstChangeNotificationW` directory/file watchers (`Mods` and `d3dx_user.ini`), Recycle Bin deletion (`trash`), and a localized system tray icon.

### Changed

- **Portable Distribution Layout**: Portable builds now package a single `ModDeck.exe` alongside `languages/` dictionaries and `README.txt`, removing `ModDeck.cmd`, Electron runtime `.dll`/`.pak` files, and `--no-sandbox` workarounds while retaining full compatibility with `%APPDATA%\ModDeck\`.
- **Mod Details & Multi-Select UX**: Converted mod deletion confirmation to an in-app modal before trashing, added batch Select All / Clear / Delete in multi-select mode, moved variable/diagnostic details into a scrollable inspection modal, simplified mod card subtitles, updated the default Quick Overlay hotkey to `Alt+\`, and made Roster Scheme pool actions mouse-only (removing `Alt+U` / `Alt+R` bindings).
- **Documentation & CI Structure**: Adopted English primary docs (`README.md`, `CHANGELOG.md`, `docs/`) with Simplified Chinese mirrors (`README.zh-CN.md`, `CHANGELOG.zh-CN.md`), and updated GitHub CI workflows to run `typecheck`, `i18n:check`, `cargo test`, and `tauri build --no-bundle`.

### Fixed

- Fixed WebView2 startup initialization failure on accounts or folders with restrictive ACLs via automatic `EBWebView-recovery` fallback in `AppData\Local`.
- Fixed UI deadlock when opening the floating `overlay-detail` sidecar window on Windows by pre-initializing it in setup and moving creation/navigation off the synchronous UI thread.
- Fixed `open_path` resolving `"data"`, `"logs"`, `"languages"`, `"game"`, and `"loader"` targets properly (using `explorer.exe /select` for executable files).
- Fixed `set_overlay_hotkey` and `set_reload_hotkey` to reject conflicting assignments with the reload hotkey.
- Fixed unreadable pale background on dirty `.roster-mod-preset-select` dropdown menus in WebView2.

### Removed

- Removed legacy Electron source (`src/main`, `src/preload`), build/typecheck configs (`electron.vite.config.ts`, `tsconfig.node.json`, `scripts/prepare-smoke.mjs`), Electron/Chromium runtime dependencies (`electron`, `electron-builder`, `electron-vite`, `7zip-bin`, `node-unrar-js`), `ModDeck.cmd` wrapper, and external key-helper binaries from `main` (preserved on `legacy/electron`).
