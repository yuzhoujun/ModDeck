# ModDeck

[![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078D4?logo=windows&logoColor=white)](#5-system-requirements--compatibility)
[![Stack](https://img.shields.io/badge/Arch-Tauri%202%20%7C%20Rust%20%7C%20React%20%7C%20TypeScript-FFC131?logo=tauri&logoColor=white)](docs/ARCHITECTURE.md)
[![Mode](https://img.shields.io/badge/Mode-Local--First-8B5CF6)](docs/ARCHITECTURE.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![CI](https://github.com/yuzhoujun/ModDeck/actions/workflows/ci.yml/badge.svg)](https://github.com/yuzhoujun/ModDeck/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yuzhoujun/ModDeck?label=release&cacheSeconds=300)](https://github.com/yuzhoujun/ModDeck/releases/latest)

[简体中文文档 (README.zh-CN.md)](README.zh-CN.md) | [v2 -> v3 Migration Guide](docs/MIGRATION_V2_TO_V3.md)

An open-source, Local-First Windows **multi-engine** mod manager and in-game floating overlay built with Tauri 2 and Rust for **3DMigoto / XXMI** and **UE4/UE5 Pak (Aurora)** games.

ModDeck manages game `Mods` / `AuroraMods` directories directly on disk: `DISABLED_` / `.pak.disabled` toggling, smart multi-engine archive imports, single-mod variant presets (XXMI), dual-pool roster schemes, offline UE5 IoStore `.utoc`/`.ucas` Blueprint hotkey extraction & SPF `mod.ini` parsing, cross-engine conflict auditing, and a topmost quick overlay. Direct3D hooking and game loading remain solely within **XXMI** or **Aurora**—ModDeck **never bundles third-party loaders, never injects DLLs, never hooks game memory, and never modifies game executables**.

---

## 1. Download & Quick Start

> [!IMPORTANT]
> **Prerequisites & Zero-Bundling Scope**:
> ModDeck manages mods and presets; **it does not bundle or redistribute XXMI, Aurora, or Everlight binaries**. Please install your required loader separately first:
> - **3DMigoto / XXMI games**: [SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher)
> - **UE4/UE5 Pak games (Silver Palace / Neverness to Everness)**: [Daturaxoxo/Aurora](https://github.com/Daturaxoxo/Aurora/)

1. Download the **Windows Installer** (`ModDeck-<version>-win-x64-setup.exe`) or the **Portable ZIP** (`ModDeck-<version>-win-x64.zip`) from [GitHub Releases](https://github.com/yuzhoujun/ModDeck/releases/latest).
2. Run the installer or extract the full ZIP into a writable folder (requires Microsoft Edge WebView2 Runtime, pre-installed on Windows 11 and updated Windows 10).
3. Launch `ModDeck.exe` and open **Settings -> Games & Paths** to run **One-Click Auto-Detect** (reads both `XXMI Launcher Config.json`, `%APPDATA%\Aurora\UserData\config.json`, and Windows Registry entries), or pick directories manually.
4. Open **Settings -> Engines & Environment** to verify **3DMigoto / XXMI** (`d3dx.ini` rules, `ShaderCache`, `reload_config`) and **UE Paks / Aurora** (`Everlight` readiness, `csn_rem` / `uid_rem` addon toggles, `Binaries\Win64` conflicts) side-by-side:

   ![Engines & Environment Checks](docs/screenshots/settings-env.en.webp)

---

## 2. Core Features

### 1. Multi-Engine Mod Library & Aurora Interoperability

- **Disk-Level Truth Across Two Engines**:
  - **XXMI / 3DMigoto**: `DISABLED_` prefix toggling with file-lock fallback onto internal `.ini` files.
  - **UE4/UE5 Paks / Aurora**: `.pak` ↔ `.pak.disabled` suffix toggling (leaving `.ucas`/`.utoc` intact so ModDeck and Aurora stay 100% in sync), full support for both flat `AuroraMods/<Mod>/` (shown under virtual `_uncategorized` with one-click **Auto-Categorize**) and grouped `AU GRP - <Character>/` folders, plus one-click **Unify folder language**.
- **Dual-Engine Switching (`Mode 1`)**: Games supporting both engines (e.g. **Wuthering Waves** and custom games) expose a compact engine dropdown with isolated per-engine `engineProfiles`.
- **Three-Channel Orthogonal Conflict Indicators**: Card borders highlight intra-category conflicts (high/warning), top-right status dots flag cross-category collisions, and yellow/blue keyboard badges distinguish intra-category hotkey collisions from cross-category conflict sources—all clickable to open the filtered Conflict Audit view.
- **Character Avatar Pack (`.zip`) Import**: Import cropped community/local avatar packs under **Settings -> Import & Scan**, or simply drag a ModDeck cover pack `.zip` directly into the main window (standalone or mixed alongside mods). Detected packs pin to a single-line row at the top of the import workbench using a default non-overwrite scheme for configured games only, with a **Customize** button for interactive tier (`original` / `hd` / `smooth`) and per-character checkbox selection (automatically recognizing `AU GRP - ` prefixes without touching game files).
- **Custom Context Menu & Same-Engine Move**: Native WebView2 context menu replaced with a clean single-mod menu supporting quick move across categories or same-engine games.

| XXMI / 3DMigoto Library (EFMI) | UE Pak / Aurora Library (Silver Palace) |
| :---: | :---: |
| ![XXMI Mod Library](docs/screenshots/library-xxmi.en.webp) | ![UE Pak Mod Library](docs/screenshots/library-ue.en.webp) |

### 2. Smart Multi-Game Import Workbench

- **Payload Classification**: Detects `xxmi`, `ue-pak`, `asi` (blocked with safe placement guidance), and `unknown` payloads across `.zip`, `.7z`, `.rar`, and dragged folders, with multi-charset header repair and encrypted archive password prompts.
- **Per-Item Target Assignment & Nested Wrapper Stripping**: Assign target game and character per package inside a mixed batch; strips `MOD\` / `AuroraMods\` wrapper layers while preserving top-level `mod.json`, `mod.ini`, preview images, and README docs.
- **Safety Checks**: Flags missing IoStore `.ucas`/`.utoc` companions, duplicate in-batch destinations, and `DISABLED_*` overwrite preservation with automatic overwrite backups.

### 3. Mod Details, Variant Presets & Offline UE5 Hotkeys

- **XXMI Variant Presets Engine**: Captures discrete `persist` variables from `d3dx_user.ini` with factory `Default` baseline synthesis, `[Present]` one-frame bridge injection, async `F10 & Save`, and `.moddeck-ignore` filtering.
- **Offline Zero-Injection UE5 Blueprint Hotkey Extractor & SPF `mod.ini` Support**: Reads unencrypted UE5 IoStore `.utoc`/`.ucas` Zen Package `FNameMap` tables offline (no injection!) to extract exact `EKeys` bindings from Blueprints containing input APIs; prioritizes declarative SPF `mod.ini` bindings when present, displays `mod.json` metadata, and previews bundled `.txt`/`.md` docs.
- **Category Conflict Banner & Row Tags**: Both XXMI and UE Pak category views display expandable inline conflict banners with a direct **Conflict Audit** jump button and prioritized row tags (`Hash Overlap`, `Asset Overlap`, `Duplicate Pak`, `Chunk Conflict`, `Legacy .llc`, `Hotkey Conflict`, `Plugin Overlap`, `Multi-Pak`).

![UE Pak Character View & Mod Details](docs/screenshots/details-ue.en.webp)

### 4. Deep Conflict Audit (XXMI + UE5 IoStore + Plugins)

- **XXMI Audit**: Hash overlaps, duplicate/mutually-exclusive FX plugins (`RabbitFX`, `CrossIBClassifier.ini`, `KatFXMatcap`), `[ShaderRegex]`, `[ShaderOverride]`, `IniParams` (`x100..x255`) global register contention, `[Present]` guards, small-index `handling = skip` advisories, oversized `.dds` (`> 32 MiB`) checks, and tiered `[Key*]` collisions.
- **UE Pak / Aurora Audit**: Layer 1 (duplicate `.pak`, non-zero `pakchunk`, missing IoStore trio, `.pak.llc` leftovers, multi-pak coexistence, `Binaries\Win64` conflicts) + Layer 2 (unencrypted `.pak` & enabled UE5 `.utoc` `.uasset`/`.umap` asset path overlaps, ignoring `.pak.disabled`) + **Exact `SPF.asi` / `spf.ini` vs Aurora Addon Overlap** + **Generic Functional-Bucket Heuristic** (anti-dithering, Hide UID, ReShade, OptiScaler) + **UE Hotkey Collision Audit** (utility-category collisions promoted to `warning` with blue keyboard badge).
- **Filter-Aware Export**: Standardized `intra` / `cross` / `env` scopes across both engines, direct `.ini` quick-open, `ShaderCache` cleanup (30s TTL cached stats), filter-aware `.txt` export, and path-sanitized Markdown diagnostic summary copy.

![Global Conflict Audit Modal](docs/screenshots/conflict-audit.en.webp)

### 5. Dual-Pool Roster Schemes & Three-Tier Launch

- **Character + Utility Pools**: Per-game `presets/<gameId>/roster-presets.json` keeps global UI/utility mods isolated from character skins, with per-category Single/Multi persistence and `.moddeck-scheme.json` sharing.
- **Three-Tier Launch**: Launch Game directly, Quick Start Loader (`XXMI --nogui --xxmi <CODE>` or `Aurora --quick-start` after atomically syncing `selected_game` in Aurora `config.json`), or Open Loader GUI.

### 6. In-Game Quick Overlay & Sidecar Window

- **Global Summon (`Alt+\`) & Tray Support**: Dismiss with `Escape`, auto-sync `onlyShowConfiguredGames` filter, and lazy-refresh while hidden to eliminate background I/O overhead.
- **Engine-Aware Controls**: XXMI games show `F10` reload and live variant presets; Aurora games provide `F9` toggle visibility + `F10` reload, plus offline-extracted Blueprint / SPF hotkeys (click to send via Win32 `SendInput`), metadata, and in-overlay doc preview in the adjacent `overlay-detail` window.

![In-Game Quick Overlay & Sidecar](docs/screenshots/overlay.en.webp)

### 7. Async Performance & Offline-First Updater

- **Non-Blocking Async Architecture (`v4.0.0`)**: Heavy disk commands (`bootstrap`, `scan_game`, `get_mods`, `get_mod_details_cmd`, `toggle_mod_cmd`, `audit_game_conflicts`, `clear_shader_cache`) run asynchronously on `spawn_blocking` threads, paired with debounced signature-gated conflict audits, self-mutation event suppression, single-pass `.utoc` parsing, and 30s `ShaderCache` caching.
- **Offline-First Updater**: Disabled by default. Supports GitHub Releases / Atom / CDN mirrors, opt-in **Receive pre-release updates**, and target-aware **Reinstall Latest / Stable / Pre-release** actions.

---

## 3. UE Engine Scope & Technical Boundaries

> [!NOTE]
> **Non-Pak Native Plugins (`.asi` / Proxy `.dll` — e.g., Anti-Dithering, `SPF.asi`, `winmm.dll`, ReShade / OptiScaler)**:
> - **Not Auto-Installed**: ModDeck only manages asset mod folders (`Mods` / `AuroraMods`) and **never writes executable binaries into game `Binaries\Win64` or loader directories**.
> - **Blocked With Guidance on Import**: When dragging or importing `.asi` / proxy `.dll` packages, ModDeck automatically detects and **blocks** them from being extracted into `AuroraMods`, showing inline guidance (enable built-in Aurora Addons such as `csn_rem` / `uid_rem`, or place manually into `Binaries\Win64` / Aurora Modules).
> - **Read-Only Audit Included**: ModDeck still checks these plugins read-only inside **Engines & Environment** and **Conflict Audit** (`SPF.asi` vs Aurora addons, `Binaries\Win64` proxy conflicts, and functional-bucket overlaps).

> [!NOTE]
> **Why ModDeck v4.0.0 Does Not Include UE Runtime Blueprint Variant Presets**:
> - **No Injection Policy**: Reading and writing live UMG/Blueprint widget states in memory requires injecting a DLL/Hook (e.g., UE4SS / Lua bridge), which violates ModDeck's zero-injection, zero-hook safety commitment.
> - **Offline Hotkeys vs Runtime State**: Offline hotkey extraction works purely by reading static `.utoc`/`.ucas` Zen `FNameMap` metadata (zero injection). By contrast, interactive UE outfit menus observed in games like *Silver Palace* often persist state via mod-specific Unreal `SaveGame` (`.sav`) slots whose names, paths, and schemas vary per author without a shared standard. Therefore, `v4.0.0` focuses on **offline hotkey extraction + Aurora `F9`/`F10` + whole-roster schemes**.

---

## 4. Built-In Game Directory (8 Games)

| Game | ID | Default Engine | Supported Engines | Loader | Status |
| --- | --- | --- | --- | --- | --- |
| **Arknights: Endfield** | `endfield` | `xxmi` | `xxmi` | `EFMI` | Verified in live sessions |
| **Wuthering Waves** | `wuthering-waves` | `xxmi` | `xxmi`, `ue-pak` | `WWMI` / UE Pak | Dual-engine switching ready |
| **Zenless Zone Zero** | `zzz` | `xxmi` | `xxmi` | `ZZMI` | Ready (standard XXMI layout) |
| **Honkai: Star Rail** | `honkai-star-rail` | `xxmi` | `xxmi` | `SRMI` | Ready (standard XXMI layout) |
| **Genshin Impact** | `genshin-impact` | `xxmi` | `xxmi` | `GIMI` | Added in v4.0.0 |
| **Honkai Impact 3rd** | `honkai-impact-3` | `xxmi` | `xxmi` | `HIMI` | Added in v4.0.0 |
| **Silver Palace** | `silver-palace` | `ue-pak` | `ue-pak` | `Aurora` | Verified in live sessions |
| **Neverness to Everness** | `neverness-to-everness` | `ue-pak` | `ue-pak` | `Aurora` | Ready (pure UE Pak / Aurora) |

Custom games also support switching between **3DMigoto / XXMI** and **UE Paks**.

---

## 5. System Requirements & Compatibility

- **OS**: Windows 10 / Windows 11 64-bit (`x64`).
- **WebView2**: Microsoft Edge WebView2 Runtime (built into Windows 11 and modern Windows 10).
- **Local-First & Offline**: All settings, covers, presets, and backups reside in `%APPDATA%\ModDeck\` (fallback: `ModDeck-data\` beside `ModDeck.exe`). Zero telemetry.

---

## 6. Building from Source & Automated Screenshots

```bash
git clone https://github.com/yuzhoujun/ModDeck.git
cd ModDeck
npm install

npm run typecheck
npm run i18n:check
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:screenshots      # Zero-intrusion IPC mock + headless Edge 2x WebP captures
npm run package:portable
npm run package:installer
```

See [docs/BUILD.md](docs/BUILD.md) for full build prerequisites.

---

## 7. Changelog

- Current development log: [CHANGELOG.md](CHANGELOG.md) ([简体中文](CHANGELOG.zh-CN.md))
- v1.0.0 - v2.5.0 Electron archive: [docs/CHANGELOG_V2_ARCHIVE.md](docs/CHANGELOG_V2_ARCHIVE.md)

---

## 8. Security, Disclaimer & Contributing

- **Non-Invasive File Tool**: ModDeck only reads/writes mod folders, `.ini`/`.json` metadata, and dispatches foreground scan-code keystrokes. It never injects DLLs or modifies game binaries.
- **Issues-Only Contribution Policy**: Bug reports, feature requests, and character dictionary additions are welcome via [GitHub Issues](https://github.com/yuzhoujun/ModDeck/issues). External code PRs are not accepted; see [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md).
- **License**: [MIT License](LICENSE) — initiated and maintained by **yuzhoujun**, with technical assistance from DeepSeek and Gemini.

---

## 9. Related Repositories & Credits

- **XXMI / 3DMigoto Prerequisite**: [SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher) — Loader platform foundation for GI, HSR, WW, ZZZ, HI3, and EFMI.
- **UE4/UE5 Pak Ecosystem Prerequisite**: [Daturaxoxo/Aurora: Lightweight Mod Manager and Mod Platform for Anime Games.](https://github.com/Daturaxoxo/Aurora) — External UE Pak / Everlight loader whose `.pak` ↔ `.pak.disabled` and `AU GRP - ` conventions ModDeck interoperates with directly (not bundled).
- **Conflict Audit Reference**: [BakaMai/EFMI-Conflict-Auditor](https://github.com/BakaMai/EFMI-Conflict-Auditor) — Referenced for `IniParams` contention, `[Present]` guards, small-index `handling = skip` advisories, and EFMI diagnostics.
- **Silver Palace Plugin Reference**: [ssice-a/SPF](https://github.com/ssice-a/SPF) — Referenced for declarative `mod.ini` hotkey parsing and `[Runtime]` overlap checks against Aurora addons (not bundled).
