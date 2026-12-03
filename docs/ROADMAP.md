# ModDeck Roadmap & Backlog

[简体中文 (ROADMAP.zh-CN.md)](ROADMAP.zh-CN.md) | [Changelog](../CHANGELOG.md)

This document serves as the persistent in-repo tracker for upcoming versions, architectural improvements, small feature ideas, and bug notes after ModDeck `v3.0.0`. For public bug/feature threads, also check [GitHub Issues](https://github.com/yuzhoujun/ModDeck/issues).

---

## Completed Milestones (Archive Summary)

### v3.0.0 — Tauri 2 + Rust Migration (Released 2026-11-19)

- Replaced Electron and Chromium with Tauri 2, Rust, and Windows WebView2 across all core features (~3.5 MB portable ZIP), while archiving Electron `v2.5.0` on branch `legacy/electron`.
- Added native archive/charset handling, INI hotkey type diagnostics (`hold` / modifier-only / mouse), import upgrade target selection, WebView2 runtime preflight, and bilingual Route A documentation.

### v3.0.1 — Windows Installer & Legacy Data Cleanup (Released 2026-11-19)

- Added Windows NSIS installer (`ModDeck-3.0.1-win-x64-setup.exe`) with registry-backed upgrade path resolution (`HKCU\Software\yuzhoujun\ModDeck`) and optional deletion of `%APPDATA%\ModDeck\` + WebView2 data when opting into "Delete app data" on uninstall.
- Added startup and `Settings -> Storage & Backups` detection with one-click safe cleanup for obsolete Electron v2 caches/helpers (`Cache`, `GPUCache`, `GrShaderCache`, `bin/ModDeckKeyHelper-v2.*`, `mod-presets.json`, legacy logs) while preserving all user presets, covers, settings, and backups.

### v3.1.0 — Per-Game Roster Presets, Mirrored Updater & Loader Rule Toggles (Released 2026-11-23)

- Split `%APPDATA%\ModDeck\roster-presets.json` into per-game files under `%APPDATA%\ModDeck\presets\<gameId>\roster-presets.json` with automatic startup/read migration and legacy `.moddeck-bundle` import merging.
- Added 4-tier mirrored online update checks (`github-api`, `github-web` / `github-atom`, mirror Atom / `raw-fallback`, channel-guarded `jsDelivr`), non-blocking bottom-right update & post-update floating toasts (`ignoredUpdateVersion`, `--updated-from`), interactive NSIS upgrade wizard finish options, and localized Markdown release note rendering.
- Added direct `d3dx.ini` toggles (`exclude_recursive = DISABLED*`, `cache_shaders = 1 / 0`), redesigned Environment game cards, separated ModDeck-only ignore directories (`EFMI-MCP`, `_*`, `.*`, custom), bundled `languages/` in NSIS installers (`#4`), and fixed 0-variable mod `d3dx_user.ini` cross-mod leaks (`#5`).

### v3.2.0 — Conflict Audit, Orthogonal Indicators, Discrete Category Modes & Global Tooltips (Current Release, 2026-12-03)

- **Import & Backup UX (`#6`, `#7`, `#9`)**: Added WebView2 `webkitGetAsEntry` folder drag-and-drop staging + multi-folder dialog selection, case-insensitive `DISABLED_`-normalized same-name conflict detection with state-preserving overwrite backups, in-batch duplicate target guards, and direct **Open Backup Folder** shortcuts in **Storage & Backups**.
- **Orthogonal Main-View Conflict Indicators & Pre-Launch Guard (`#8`)**: Split main library alerts into card borders (intra-category render/FX conflicts), corner status dots (cross-category/global render/register warnings; only `high` pulses), and non-intrusive keyboard badges (with unguarded hotkey source attribution), paired with click-to-audit filtering, **With conflicts** filter, direct `.ini` file quick-open, and pre-launch confirmation for active render/plugin conflicts.
- **Static INI Audit Upgrades & Per-Category Discrete Select Mode (`#10`)**: Added consolidated `IniParams` (`x100..x255`) & `[Present]` guard checks, small-index `handling = skip` & EFMI legacy/version advisories, oversized `.dds` (`> 32 MiB`) metadata hints, filter-aware `.txt` export + path-sanitized Markdown summary copy, and per-category discrete Single/Multi mode stored in `characters.json` and synced between the Main Window and Quick Overlay.
- **Global `<GlobalTooltip />`, Per-Game `d3dx.ini` Auto-Detection & Updater Enhancements**: Mounted a root-level dark glassmorphic tooltip portal across all three windows; auto-detected per-game `reload_config` + managed `settings_auto_save_interval` per game inside **Settings -> Environment** (with **Sync all games** & clickable `Root:` shortcuts); and added strict **Receive pre-release updates** channel linkage, **Reinstall Latest / Stable** support, and sanitized HTML-to-Markdown release notes extraction for `releases.atom` fallbacks.

---

## Exploratory Backlog & Ideas Scratchpad

> Add new bugs, small UX polish notes, or future ideas directly below as bullet items so nothing gets lost between development cycles.

### Core Engine & Compatibility

- **Complex `[CommandList]` / Float Slider Variant Support**: Explore lightweight AST/expression evaluation for non-discrete sliders and interdependent conditional variable chains in 3DMigoto `.ini` files.
- **Live Verification Beyond Endfield (EFMI)**: Collect community verification feedback and per-game quirks for Wuthering Waves (WWMI), Honkai: Star Rail (SRMI), Zenless Zone Zero (ZZMI), and Neverness to Everness (NEMI).
- **Pure-Rust DDS Inspection/Preview (On-Demand)**: Evaluate `ddsfile` + `image_dds` only if direct `.dds` preview conversion becomes necessary, keeping binary size minimal in the meantime.
- **Offline Dictionary & Portrait Maintenance**: Reference external asset pipelines such as `EndfieldStudio` when updating `roster.json` names/covers offline without adding unpacker code into the client.

### Small Polish & Bug Notes

- *(Append minor bug notes or UI ideas here anytime.)*
