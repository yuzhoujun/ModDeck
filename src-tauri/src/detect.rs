use crate::games::get_all_games;
use crate::models::{
    AuroraAddonStatus, AutoDetectPathsResult, ClearShaderCacheResult, EnvironmentCheck,
    EnvironmentShaderCacheInfo, EnvironmentShaderFixesInfo, GameDef, GameSettings, Settings,
    ENGINE_UE_PAK, ENGINE_XXMI,
};
use regex::Regex;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

static SHADER_CACHE_STATS: OnceLock<Mutex<HashMap<PathBuf, (Instant, bool, usize, u64)>>> =
    OnceLock::new();
const SHADER_CACHE_STATS_TTL: Duration = Duration::from_secs(30);

pub fn invalidate_shader_cache_stats(root: Option<&Path>) {
    if let Some(lock) = SHADER_CACHE_STATS.get() {
        if let Ok(mut map) = lock.lock() {
            match root {
                Some(r) => {
                    map.remove(&r.join("ShaderCache"));
                }
                None => map.clear(),
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct RegistryAppEntry {
    pub display_name: String,
    pub install_location: String,
    pub display_icon: String,
    pub uninstall_string: String,
}

fn clean_registry_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Strip surrounding quotes and trailing ",0" icon indices.
    let without_quotes = if let Some(rest) = trimmed.strip_prefix('"') {
        rest.split('"').next().unwrap_or("")
    } else {
        trimmed.split(',').next().unwrap_or("")
    };
    let candidate = without_quotes.trim();
    if candidate.is_empty() {
        None
    } else {
        Some(PathBuf::from(candidate))
    }
}

fn normalize_display_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    #[cfg(windows)]
    let normalized = trimmed.replace('/', "\\");
    #[cfg(not(windows))]
    let normalized = trimmed.to_string();

    if normalized.len() > 3 && normalized.ends_with('\\') {
        normalized.trim_end_matches('\\').to_string()
    } else {
        normalized
    }
}

fn is_resources_bin_dir(path: &Path) -> bool {
    let is_bin = path
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("bin"))
        .unwrap_or(false);
    let is_resources = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("resources"))
        .unwrap_or(false);
    is_bin && is_resources
}

/// Checks if a path points to or sits inside an XXMI Launcher installation root.
pub fn infer_xxmi_root_from_path(raw_path: &str) -> Option<String> {
    let trimmed = normalize_display_path(raw_path);
    if trimmed.is_empty() {
        return None;
    }
    let start = PathBuf::from(&trimmed);
    let base = if start.is_file() {
        start.parent()?.to_path_buf()
    } else {
        start
    };

    // Pass 1: walk ancestors preferring the true XXMI root markers.
    let mut cursor = base.clone();
    for _ in 0..8 {
        let has_config = cursor.join("XXMI Launcher Config.json").is_file();
        let has_bin_exe = cursor
            .join("Resources")
            .join("Bin")
            .join("XXMI Launcher.exe")
            .is_file();
        if has_config || has_bin_exe {
            return Some(normalize_display_path(&cursor.to_string_lossy()));
        }
        let Some(parent) = cursor.parent() else {
            break;
        };
        if parent == cursor {
            break;
        }
        cursor = parent.to_path_buf();
    }

    // Pass 2: fall back to direct XXMI Launcher.exe only when not inside Resources\Bin.
    let mut cursor = base;
    for _ in 0..8 {
        if !is_resources_bin_dir(&cursor) && cursor.join("XXMI Launcher.exe").is_file() {
            return Some(normalize_display_path(&cursor.to_string_lossy()));
        }
        let Some(parent) = cursor.parent() else {
            break;
        };
        if parent == cursor {
            break;
        }
        cursor = parent.to_path_buf();
    }
    None
}

pub fn effective_xxmi_root(settings: &Settings, game_id: Option<&str>) -> Option<String> {
    if let Some(root) = settings.xxmi_root.as_deref() {
        let trimmed = root.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
            return infer_xxmi_root_from_path(trimmed).or_else(|| Some(trimmed.to_string()));
        }
    }
    if let Some(gid) = game_id {
        if let Some(gs) = settings.games.get(gid) {
            if let Some(lp) = gs.loader_path.as_deref().and_then(infer_xxmi_root_from_path) {
                return Some(lp);
            }
            if let Some(mp) = infer_xxmi_root_from_path(&gs.mods_path) {
                return Some(mp);
            }
        }
    }
    for gs in settings.games.values() {
        if let Some(lp) = gs.loader_path.as_deref().and_then(infer_xxmi_root_from_path) {
            return Some(lp);
        }
        if let Some(mp) = infer_xxmi_root_from_path(&gs.mods_path) {
            return Some(mp);
        }
    }
    None
}

#[cfg(target_os = "windows")]
pub fn query_registry_apps() -> Vec<RegistryAppEntry> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    const SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    const WOW_SUBKEY: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";
    const KEYWORDS: [&str; 28] = [
        "xxmi",
        "aurora",
        "hypergryph",
        "gryphlink",
        "鹰角",
        "终末地",
        "endfield",
        "mihoyo",
        "hoyoplay",
        "米哈游",
        "绝区零",
        "星穹",
        "star rail",
        "genshin",
        "原神",
        "yuanshen",
        "honkai impact",
        "崩坏3",
        "bh3",
        "wuthering",
        "鸣潮",
        "库洛",
        "kuro",
        "silver palace",
        "silverpalace",
        "白银之城",
        "neverness",
        "异环",
    ];

    let roots: Vec<(winreg::HKEY, &str)> = vec![
        (HKEY_CURRENT_USER, SUBKEY),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, WOW_SUBKEY),
    ];

    let mut results = Vec::new();
    for (hive, path) in roots {
        let hkey = RegKey::predef(hive);
        let Ok(uninstall) = hkey.open_subkey_with_flags(path, KEY_READ) else {
            continue;
        };
        for name in uninstall.enum_keys().flatten() {
            let Ok(item) = uninstall.open_subkey_with_flags(&name, KEY_READ) else {
                continue;
            };
            let display_name: String = item.get_value("DisplayName").unwrap_or_default();
            let lower = display_name.to_lowercase();
            if display_name.is_empty()
                || (!KEYWORDS.iter().any(|kw| lower.contains(kw)) && !lower.contains("nte"))
            {
                continue;
            }
            let install_location: String = item.get_value("InstallLocation").unwrap_or_default();
            let display_icon: String = item.get_value("DisplayIcon").unwrap_or_default();
            let uninstall_string: String = item.get_value("UninstallString").unwrap_or_default();
            results.push(RegistryAppEntry {
                display_name,
                install_location,
                display_icon,
                uninstall_string,
            });
        }
    }
    results
}

#[cfg(not(target_os = "windows"))]
pub fn query_registry_apps() -> Vec<RegistryAppEntry> {
    Vec::new()
}

pub fn find_xxmi_launcher_exe(xxmi_root: &Path) -> Option<PathBuf> {
    let bin_exe = xxmi_root
        .join("Resources")
        .join("Bin")
        .join("XXMI Launcher.exe");
    if bin_exe.is_file() {
        return Some(bin_exe);
    }
    let root_exe = xxmi_root.join("XXMI Launcher.exe");
    if root_exe.is_file() {
        return Some(root_exe);
    }
    None
}

fn importer_code_for_game(game: &GameDef) -> Option<String> {
    if crate::games::normalize_engine(&game.default_engine) == crate::models::ENGINE_UE_PAK
        && !game.supported_engines.iter().any(|e| e == crate::models::ENGINE_XXMI)
    {
        return None;
    }
    match game.id.as_str() {
        "wuthering-waves" => Some("WWMI".to_string()),
        "honkai-star-rail" => Some("SRMI".to_string()),
        "zzz" => Some("ZZMI".to_string()),
        "endfield" => Some("EFMI".to_string()),
        "genshin-impact" => Some("GIMI".to_string()),
        "honkai-impact-3" => Some("HIMI".to_string()),
        _ => {
            let code = game
                .loader
                .split_whitespace()
                .next()
                .unwrap_or("")
                .trim();
            if code.is_empty() {
                None
            } else {
                Some(code.to_string())
            }
        }
    }
}

fn exe_candidates_for_game(game: &GameDef) -> Vec<String> {
    let mut out = Vec::new();
    match game.id.as_str() {
        "wuthering-waves" => {
            out.push("Client-Win64-Shipping.exe".to_string());
            out.push("Wuthering Waves.exe".to_string());
        }
        "honkai-star-rail" => out.push("StarRail.exe".to_string()),
        "zzz" => out.push("ZenlessZoneZero.exe".to_string()),
        "endfield" => out.push("Endfield.exe".to_string()),
        "genshin-impact" => {
            out.push("GenshinImpact.exe".to_string());
            out.push("YuanShen.exe".to_string());
        }
        "honkai-impact-3" => out.push("BH3.exe".to_string()),
        "silver-palace" => {
            out.push("SilverPalaceClient-Win64-Shipping.exe".to_string());
            out.push("SilverPalaceClient.exe".to_string());
        }
        "neverness-to-everness" => out.push("NTELauncher.exe".to_string()),
        _ => {}
    }
    if let Some(hint) = &game.exe_hint {
        let cleaned = hint.trim();
        if !cleaned.is_empty() && cleaned.to_lowercase().ends_with(".exe") {
            let file_name = Path::new(cleaned)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(cleaned)
                .to_string();
            if !out.contains(&file_name) {
                out.push(file_name);
            }
        }
    }
    out
}

pub fn launcher_exe_candidates() -> Vec<String> {
    [
        "Launcher.exe",
        "launcher.exe",
        "NTELauncher.exe",
        "GRYPHLINK.exe",
        "Gryphlink.exe",
        "HYP.exe",
        "KRLauncher.exe",
        "SilverPalaceLauncherCN.exe",
        "SilverPalaceLauncherGlobal.exe",
    ]
    .into_iter()
    .map(|s| s.to_string())
    .collect()
}

pub fn find_exe_in_dir(dir: &Path, exe_names: &[String]) -> Option<PathBuf> {
    find_exe_in_dir_depth(dir, exe_names, 2)
}

fn find_exe_in_dir_depth(dir: &Path, exe_names: &[String], depth: usize) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    for name in exe_names {
        if name.is_empty() {
            continue;
        }
        let direct = dir.join(name);
        if direct.is_file() {
            return Some(direct);
        }
    }
    if depth == 0 {
        return None;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return None;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let dir_name = entry.file_name().to_string_lossy().to_lowercase();
        if matches!(
            dir_name.as_str(),
            "_commonredist" | "directx" | "logs" | "cache" | "crashpad" | "temp" | "webcache" | "mods"
        ) {
            continue;
        }
        subdirs.push(path);
    }
    subdirs.sort();
    for subdir in subdirs {
        if let Some(found) = find_exe_in_dir_depth(&subdir, exe_names, depth - 1) {
            return Some(found);
        }
    }
    None
}

#[derive(Debug, Default)]
struct XxmiImporterHint {
    mods_path: Option<PathBuf>,
    game_folder: Option<PathBuf>,
    start_exe_path: Option<PathBuf>,
    launcher_folder: Option<PathBuf>,
    game_exe_names: Vec<String>,
    launcher_folder_files: Vec<String>,
}

fn read_str_field(obj: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(|v| v.as_str())
        .map(normalize_display_path)
        .filter(|s| !s.is_empty())
}

fn read_str_array(obj: &serde_json::Map<String, Value>, key: &str, out: &mut Vec<String>) {
    if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                if !out.iter().any(|x| x.eq_ignore_ascii_case(s)) {
                    out.push(s.to_string());
                }
            }
        }
    }
}

fn apply_importer_section(
    xxmi_root: &Path,
    obj: &serde_json::Map<String, Value>,
    hint: &mut XxmiImporterHint,
) {
    if hint.mods_path.is_none() {
        if let Some(folder_str) = read_str_field(obj, "importer_folder") {
            let p = PathBuf::from(&folder_str);
            let resolved = if p.is_absolute() {
                p
            } else {
                let direct = xxmi_root.join(&p);
                if direct.is_dir() {
                    direct
                } else {
                    xxmi_root.join("XXMI").join(&p)
                }
            };
            let mods = resolved.join("Mods");
            if mods.is_dir() {
                hint.mods_path = Some(PathBuf::from(normalize_display_path(&mods.to_string_lossy())));
            }
        }
    }
    if hint.start_exe_path.is_none() {
        if let Some(start_exe) = read_str_field(obj, "start_exe_path") {
            let p = PathBuf::from(start_exe);
            if p.is_file() {
                hint.start_exe_path = Some(p);
            }
        }
    }
    if hint.game_folder.is_none() {
        if let Some(game_folder) = read_str_field(obj, "game_folder") {
            let gf = PathBuf::from(game_folder);
            if gf.is_dir() {
                hint.game_folder = Some(gf);
            }
        }
    }
    if hint.launcher_folder.is_none() {
        if let Some(launcher_folder) = read_str_field(obj, "launcher_folder") {
            let lf = PathBuf::from(launcher_folder);
            if lf.is_dir() {
                hint.launcher_folder = Some(lf);
            }
        }
    }
    read_str_array(obj, "game_exe_names", &mut hint.game_exe_names);
    read_str_array(obj, "launcher_folder_files", &mut hint.launcher_folder_files);
}

fn read_xxmi_config_importers(xxmi_root: &Path) -> std::collections::HashMap<String, XxmiImporterHint> {
    let mut map = std::collections::HashMap::new();
    let cfg_path = xxmi_root.join("XXMI Launcher Config.json");
    let Ok(raw) = fs::read_to_string(&cfg_path) else {
        return map;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return map;
    };
    let Some(importers) = val.get("Importers").and_then(|v| v.as_object()) else {
        return map;
    };

    for (code, entry) in importers {
        let mut hint = XxmiImporterHint::default();
        if let Some(imp_obj) = entry.get("Importer").and_then(|v| v.as_object()) {
            apply_importer_section(xxmi_root, imp_obj, &mut hint);
        }
        if let Some(game_obj) = entry.get("Game").and_then(|v| v.as_object()) {
            apply_importer_section(xxmi_root, game_obj, &mut hint);
        }
        map.insert(code.to_uppercase(), hint);
    }

    map
}

fn find_mods_dir_for_importer(xxmi_root: &Path, code: &str) -> Option<PathBuf> {
    let candidates = [
        xxmi_root.join("XXMI").join(code).join("Mods"),
        xxmi_root.join(code).join("Mods"),
    ];
    candidates.into_iter().find(|p| p.is_dir())
}

fn collect_registry_dirs(apps: &[RegistryAppEntry], patterns: &[&str], game: Option<&GameDef>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for app in apps {
        let lower = app.display_name.to_lowercase();
        let mut matched = patterns.iter().any(|p| lower.contains(p));
        if !matched {
            if let Some(g) = game {
                matched = (!g.name.is_empty() && lower.contains(&g.name.to_lowercase()))
                    || (!g.short_name.is_empty() && lower.contains(&g.short_name.to_lowercase()));
            }
        }
        if !matched {
            continue;
        }
        if !app.install_location.trim().is_empty() {
            dirs.push(PathBuf::from(app.install_location.trim()));
        }
        if let Some(icon_path) = clean_registry_path(&app.display_icon) {
            if let Some(parent) = icon_path.parent() {
                dirs.push(parent.to_path_buf());
            }
        }
    }
    dirs
}

fn game_specific_registry_hints(apps: &[RegistryAppEntry], game: &GameDef) -> Vec<PathBuf> {
    let patterns: &[&str] = match game.id.as_str() {
        "wuthering-waves" => &["wuthering", "鸣潮", "wwmi"],
        "honkai-star-rail" => &["star rail", "星穹", "srmi"],
        "zzz" => &["zenless", "绝区零", "zzmi"],
        "endfield" => &["endfield", "终末地", "efmi"],
        "genshin-impact" => &["genshin", "原神", "yuanshen", "gimi"],
        "honkai-impact-3" => &["honkai impact", "崩坏3", "bh3", "himi"],
        "silver-palace" => &["silver palace", "silverpalace", "白银之城"],
        "neverness-to-everness" => &["neverness", "异环", "nte"],
        _ => &[],
    };
    collect_registry_dirs(apps, patterns, Some(game))
}

fn shared_launcher_registry_hints(apps: &[RegistryAppEntry], game: &GameDef) -> Vec<PathBuf> {
    let patterns: &[&str] = match game.id.as_str() {
        "honkai-star-rail" | "zzz" | "genshin-impact" | "honkai-impact-3" => {
            &["米哈游", "mihoyo", "hoyoplay"]
        }
        "wuthering-waves" => &["库洛", "kuro"],
        "endfield" => &["鹰角", "hypergryph", "gryphlink"],
        _ => &[],
    };
    if patterns.is_empty() {
        return Vec::new();
    }
    collect_registry_dirs(apps, patterns, None)
}

#[derive(Debug, Clone, Default)]
pub struct AuroraGameConfigInfo {
    pub game_path: Option<String>,
    pub addons: HashMap<String, bool>,
    pub custom_addons: Vec<String>,
    pub custom_addons_toggled: bool,
    pub injected_plugins: Vec<String>,
}

fn parse_aurora_string_or_enabled_list(val: Option<&Value>) -> Vec<String> {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                out.push(trimmed.to_string());
            }
        } else if let Some(obj) = item.as_object() {
            if obj.get("enabled").and_then(|v| v.as_bool()) == Some(false) {
                continue;
            }
            for key in ["path", "file", "name", "filename"] {
                if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
                    let trimmed = s.trim();
                    if !trimmed.is_empty() {
                        out.push(trimmed.to_string());
                        break;
                    }
                }
            }
        }
    }
    out
}

#[derive(Debug, Clone, Default)]
pub struct AuroraConfigInfo {
    pub app_location: Option<String>,
    pub games: HashMap<String, AuroraGameConfigInfo>,
}

pub fn read_aurora_config_from_path(path: &Path) -> Option<AuroraConfigInfo> {
    let bytes = fs::read(path).ok()?;
    let val: Value = serde_json::from_slice(&bytes).ok()?;
    let obj = val.as_object()?;

    let app_location = obj
        .get("app_location")
        .and_then(|v| v.as_str())
        .map(normalize_display_path)
        .filter(|s| !s.is_empty());

    let mut games = HashMap::new();
    if let Some(games_obj) = obj.get("games").and_then(|v| v.as_object()) {
        for (key, entry) in games_obj {
            let Some(g_obj) = entry.as_object() else {
                continue;
            };
            let game_path = g_obj
                .get("game_path")
                .and_then(|v| v.as_str())
                .map(normalize_display_path)
                .filter(|s| !s.is_empty());
            let mut addons = HashMap::new();
            for addon_key in ["csn_rem", "hud_control", "uid_rem", "optsc", "rshd", "interactive_map", "readable_dialogue"] {
                if let Some(b) = g_obj.get(addon_key).and_then(|v| v.as_bool()) {
                    addons.insert(addon_key.to_string(), b);
                }
            }
            let custom_addons = parse_aurora_string_or_enabled_list(g_obj.get("custom_addons"));
            let custom_addons_toggled = g_obj
                .get("custom_addons_toggled")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let injected_plugins =
                parse_aurora_string_or_enabled_list(g_obj.get("injected_plugins"));
            games.insert(
                key.to_ascii_lowercase(),
                AuroraGameConfigInfo {
                    game_path,
                    addons,
                    custom_addons,
                    custom_addons_toggled,
                    injected_plugins,
                },
            );
        }
    }

    Some(AuroraConfigInfo {
        app_location,
        games,
    })
}

pub fn read_aurora_config() -> Option<AuroraConfigInfo> {
    let appdata = std::env::var("APPDATA").ok()?;
    let cfg_path = PathBuf::from(appdata)
        .join("Aurora")
        .join("UserData")
        .join("config.json");
    read_aurora_config_from_path(&cfg_path)
}

/// Updates only `"selected_game"` in an existing Aurora `config.json` file atomically,
/// leaving all other fields intact and doing nothing if Aurora has not created the file yet.
pub fn set_aurora_selected_game_at_path(
    cfg_path: &Path,
    aurora_game_key: &str,
) -> Result<(), String> {
    let key = aurora_game_key.trim();
    if key.is_empty() || !cfg_path.is_file() {
        return Ok(());
    }
    let bytes = fs::read(cfg_path).map_err(|e| format!("Failed to read Aurora config: {e}"))?;
    let mut val: Value =
        serde_json::from_slice(&bytes).map_err(|e| format!("Invalid Aurora config JSON: {e}"))?;
    let Some(obj) = val.as_object_mut() else {
        return Err("Aurora config root must be a JSON object".to_string());
    };
    if obj.get("selected_game").and_then(|v| v.as_str()) == Some(key) {
        return Ok(());
    }
    obj.insert("selected_game".to_string(), Value::String(key.to_string()));
    let serialized = serde_json::to_string_pretty(&val)
        .map_err(|e| format!("Failed to serialize Aurora config: {e}"))?;
    let parent = cfg_path.parent().unwrap_or_else(|| Path::new("."));
    let tmp_path = parent.join(format!("config.json.moddeck-tmp-{}", std::process::id()));
    fs::write(&tmp_path, serialized)
        .map_err(|e| format!("Failed to write temp Aurora config: {e}"))?;
    if let Err(err) = fs::rename(&tmp_path, cfg_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to update Aurora config: {err}"));
    }
    Ok(())
}

pub fn set_aurora_selected_game(aurora_game_key: &str) -> Result<(), String> {
    let Ok(appdata) = std::env::var("APPDATA") else {
        return Ok(());
    };
    let cfg_path = PathBuf::from(appdata)
        .join("Aurora")
        .join("UserData")
        .join("config.json");
    set_aurora_selected_game_at_path(&cfg_path, aurora_game_key)
}

pub fn resolve_aurora_exe(raw_or_root: &str) -> Option<PathBuf> {
    let trimmed = normalize_display_path(raw_or_root);
    if trimmed.is_empty() {
        return None;
    }
    let p = PathBuf::from(&trimmed);
    if p.is_file() {
        let is_exe = p
            .file_name()
            .and_then(|s| s.to_str())
            .map(|n| n.eq_ignore_ascii_case("aurora.exe"))
            .unwrap_or(false);
        return if is_exe { Some(p) } else { None };
    }
    if p.is_dir() {
        let direct = p.join("Aurora.exe");
        if direct.is_file() {
            return Some(direct);
        }
    }
    None
}

fn aurora_root_from_exe(exe: &Path) -> String {
    normalize_display_path(
        &exe.parent()
            .unwrap_or(exe)
            .to_string_lossy(),
    )
}

fn infer_aurora_mods_dir(game_dir: &Path, aurora_key: &str) -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = match aurora_key {
        "sp" => vec![
            game_dir.join("SilverPalace").join("Content").join("Paks").join("AuroraMods"),
            game_dir.join("SilverPalace").join("Content").join("Paks").join("~mods"),
            game_dir.join("SilverPalace").join("Content").join("Paks"),
        ],
        "nte" => vec![
            game_dir.join("HT").join("Content").join("Paks").join("AuroraMods"),
            game_dir.join("HT").join("Content").join("Paks").join("~mods"),
            game_dir.join("HT").join("Content").join("Paks"),
        ],
        _ => vec![],
    };
    candidates.into_iter().find(|p| p.is_dir())
}

pub(crate) fn infer_win64_dir_for_ue(mods_path: &Path, game_path: Option<&str>, aurora_key: Option<&str>) -> Option<PathBuf> {
    // Typical layout: <GameRoot>/<Project>/Content/Paks/AuroraMods
    if let Some(paks_dir) = mods_path.parent() {
        if let Some(content_dir) = paks_dir.parent() {
            if let Some(project_dir) = content_dir.parent() {
                let candidate = project_dir.join("Binaries").join("Win64");
                if candidate.is_dir() {
                    return Some(candidate);
                }
            }
        }
    }
    // Or directly <GameRoot>/<Project>/Content/Paks
    if let Some(content_dir) = mods_path.parent() {
        if let Some(project_dir) = content_dir.parent() {
            let candidate = project_dir.join("Binaries").join("Win64");
            if candidate.is_dir() {
                return Some(candidate);
            }
        }
    }
    if let Some(gp) = game_path.map(str::trim).filter(|s| !s.is_empty()) {
        let gp_path = Path::new(gp);
        let dir = if gp_path.is_file() {
            gp_path.parent()?
        } else {
            gp_path
        };
        if dir
            .file_name()
            .and_then(|s| s.to_str())
            .map(|n| n.eq_ignore_ascii_case("win64"))
            .unwrap_or(false)
        {
            return Some(dir.to_path_buf());
        }
        let sub = match aurora_key {
            Some("sp") => vec![
                dir.join("SilverPalace").join("Binaries").join("Win64"),
                dir.join("Silver Palace").join("SilverPalace").join("Binaries").join("Win64"),
            ],
            Some("nte") => vec![
                dir.join("HT").join("Binaries").join("Win64"),
            ],
            _ => vec![],
        };
        if let Some(found) = sub.into_iter().find(|p| p.is_dir()) {
            return Some(found);
        }
    }
    None
}

fn aurora_addon_display_label(key: &str, is_en: bool) -> String {
    match (key, is_en) {
        ("csn_rem", true) => "Censorship Remover".to_string(),
        ("csn_rem", false) => "反虚化 (Censorship Remover)".to_string(),
        ("hud_control", true) => "HUD Control".to_string(),
        ("hud_control", false) => "HUD Control".to_string(),
        ("uid_rem", true) => "Hide UID".to_string(),
        ("uid_rem", false) => "隐藏 UID".to_string(),
        ("optsc", _) => "OptiScaler".to_string(),
        ("rshd", _) => "ReShade".to_string(),
        _ => key.to_string(),
    }
}

fn build_ue_environment_check(
    settings: &Settings,
    game_def: &GameDef,
    mods_path: &str,
    game_path: Option<&str>,
    loader_path: Option<&str>,
    aurora_cfg: Option<&AuroraConfigInfo>,
    is_en: bool,
) -> EnvironmentCheck {
    let mp = Path::new(mods_path);
    let exists = !mods_path.trim().is_empty() && mp.is_dir();

    let aurora_exe_path = loader_path
        .and_then(resolve_aurora_exe)
        .or_else(|| settings.aurora_root.as_deref().and_then(resolve_aurora_exe))
        .or_else(|| {
            aurora_cfg
                .and_then(|c| c.app_location.as_deref())
                .and_then(resolve_aurora_exe)
        });
    let aurora_exe = aurora_exe_path
        .as_deref()
        .map(|p| normalize_display_path(&p.to_string_lossy()));
    let aurora_root_dir = aurora_exe_path
        .as_deref()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .or_else(|| {
            settings
                .aurora_root
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
        });

    let mut everlight_ready: Option<bool> = None;
    let mut conflicting_win64_files: Vec<String> = Vec::new();
    let mut aurora_addons: Vec<AuroraAddonStatus> = Vec::new();

    if let Some(key) = game_def.aurora_game_key.as_deref() {
        let key_lower = key.to_ascii_lowercase();
        let payload_ready = aurora_root_dir
            .as_deref()
            .map(|r| r.join("Bin").join(&key_lower).join("Everlight.asi").is_file())
            .unwrap_or(false);
        let game_bound_in_aurora = aurora_cfg
            .and_then(|c| c.games.get(&key_lower))
            .and_then(|g| g.game_path.as_deref())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

        let win64 = infer_win64_dir_for_ue(mp, game_path, Some(key));
        let win64_live_asi = win64
            .as_deref()
            .map(|d| d.join("Everlight").join("Everlight.asi").is_file())
            .unwrap_or(false);
        let win64_has_log = win64
            .as_deref()
            .map(|d| d.join("Everlight.log").is_file())
            .unwrap_or(false);

        // Aurora automatically removes Binaries\Win64\Everlight and dbghelp.dll on game exit,
        // so treat persistent <AuroraRoot>\Bin\<key>\Everlight.asi + game binding (or log) as ready.
        if exists || win64.is_some() || aurora_exe.is_some() {
            everlight_ready = Some(
                (payload_ready && (game_bound_in_aurora || win64_has_log)) || win64_live_asi,
            );
        }

        // Always scan Binaries\Win64 for manual proxy DLL conflicts regardless of runtime dbghelp.dll state.
        if let Some(win64_dir) = win64.as_deref() {
            for suspect in ["winmm.dll", "sp-greendamn.asi"] {
                if win64_dir.join(suspect).is_file() {
                    conflicting_win64_files.push(suspect.to_string());
                }
            }
        }

        if let Some(cfg) = aurora_cfg {
            if let Some(g_cfg) = cfg.games.get(&key_lower) {
                for addon_key in ["csn_rem", "uid_rem"] {
                    if let Some(&enabled) = g_cfg.addons.get(addon_key) {
                        aurora_addons.push(AuroraAddonStatus {
                            key: addon_key.to_string(),
                            label: aurora_addon_display_label(addon_key, is_en),
                            enabled,
                        });
                    }
                }
            }
        }
    }

    EnvironmentCheck {
        game_id: game_def.id.clone(),
        root: if exists {
            normalize_display_path(&mp.to_string_lossy())
        } else {
            String::new()
        },
        mods_path: mods_path.to_string(),
        d3dx_path: String::new(),
        status: if exists {
            "ok".to_string()
        } else {
            "no-root".to_string()
        },
        detail: Some(if exists {
            if is_en {
                "UE Paks directory detected".to_string()
            } else {
                "已检测到 UE Paks 目录".to_string()
            }
        } else if is_en {
            "UE Paks directory is not configured".to_string()
        } else {
            "尚未配置 UE Paks 目录".to_string()
        }),
        shader_cache: None,
        shader_fixes: None,
        auto_save_interval: None,
        reload_config_key: None,
        reload_config_display: None,
        loader_version: None,
        engine: Some(ENGINE_UE_PAK.to_string()),
        aurora_exe,
        everlight_ready,
        aurora_addons,
        conflicting_win64_files,
    }
}

/// Detects XXMI root, Aurora root, per-game Mods folders, loader executables, and installed game binaries.
pub fn detect_xxmi_and_game_paths(
    settings: &Settings,
    explicit_xxmi_root: Option<&str>,
) -> AutoDetectPathsResult {
    detect_all_paths(settings, explicit_xxmi_root, None)
}

pub fn detect_all_paths(
    settings: &Settings,
    explicit_xxmi_root: Option<&str>,
    explicit_aurora_root: Option<&str>,
) -> AutoDetectPathsResult {
    let mut next_settings = settings.clone();
    let registry_apps = query_registry_apps();
    let aurora_cfg = read_aurora_config();

    // --- Resolve XXMI root ---
    let mut xxmi_candidates: Vec<PathBuf> = Vec::new();
    if let Some(raw) = explicit_xxmi_root.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(inferred) = infer_xxmi_root_from_path(raw) {
            xxmi_candidates.push(PathBuf::from(inferred));
        }
        xxmi_candidates.push(PathBuf::from(raw));
    }
    if let Some(eff) = effective_xxmi_root(&next_settings, None) {
        xxmi_candidates.push(PathBuf::from(eff));
    }
    for app in &registry_apps {
        if app.display_name.to_lowercase().contains("xxmi") {
            if !app.install_location.trim().is_empty() {
                xxmi_candidates.push(PathBuf::from(app.install_location.trim()));
            }
            for raw in [&app.display_icon, &app.uninstall_string] {
                if let Some(p) = clean_registry_path(raw) {
                    if let Some(inferred) = infer_xxmi_root_from_path(&p.to_string_lossy()) {
                        xxmi_candidates.push(PathBuf::from(inferred));
                    } else if let Some(parent) = p.parent() {
                        xxmi_candidates.push(parent.to_path_buf());
                    }
                }
            }
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        xxmi_candidates.push(PathBuf::from(appdata).join("XXMI Launcher"));
    }

    let resolved_xxmi_root = xxmi_candidates
        .iter()
        .filter(|p| p.is_dir())
        .find_map(|p| infer_xxmi_root_from_path(&p.to_string_lossy()).map(PathBuf::from))
        .or_else(|| xxmi_candidates.into_iter().find(|p| p.is_dir()));

    if let Some(root) = &resolved_xxmi_root {
        next_settings.xxmi_root = Some(normalize_display_path(&root.to_string_lossy()));
    }

    // --- Resolve Aurora exe / root ---
    let mut aurora_exe_candidates: Vec<PathBuf> = Vec::new();
    if let Some(raw) = explicit_aurora_root.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(exe) = resolve_aurora_exe(raw) {
            aurora_exe_candidates.push(exe);
        }
    }
    if let Some(raw) = next_settings.aurora_root.as_deref() {
        if let Some(exe) = resolve_aurora_exe(raw) {
            aurora_exe_candidates.push(exe);
        }
    }
    if let Some(raw) = aurora_cfg.as_ref().and_then(|c| c.app_location.as_deref()) {
        if let Some(exe) = resolve_aurora_exe(raw) {
            aurora_exe_candidates.push(exe);
        }
    }
    for app in &registry_apps {
        if app.display_name.to_lowercase().contains("aurora") {
            if !app.install_location.trim().is_empty() {
                if let Some(exe) = resolve_aurora_exe(app.install_location.trim()) {
                    aurora_exe_candidates.push(exe);
                }
            }
            for raw in [&app.display_icon, &app.uninstall_string] {
                if let Some(p) = clean_registry_path(raw) {
                    if let Some(exe) = resolve_aurora_exe(&p.to_string_lossy()) {
                        aurora_exe_candidates.push(exe);
                    } else if let Some(parent) = p.parent() {
                        if let Some(exe) = resolve_aurora_exe(&parent.to_string_lossy()) {
                            aurora_exe_candidates.push(exe);
                        }
                    }
                }
            }
        }
    }
    let resolved_aurora_exe = aurora_exe_candidates.into_iter().find(|p| p.is_file());
    let resolved_aurora_root_str = resolved_aurora_exe
        .as_deref()
        .map(aurora_root_from_exe);
    if let Some(root_str) = &resolved_aurora_root_str {
        next_settings.aurora_root = Some(root_str.clone());
    }

    let config_hints = resolved_xxmi_root
        .as_deref()
        .map(read_xxmi_config_importers)
        .unwrap_or_default();
    let default_loader = resolved_xxmi_root
        .as_deref()
        .and_then(find_xxmi_launcher_exe);

    let force_overwrite_xxmi = explicit_xxmi_root.is_some();
    let force_overwrite_aurora = explicit_aurora_root.is_some();
    let launcher_names = launcher_exe_candidates();
    let games = get_all_games(&next_settings);
    let mut detected_set = HashSet::new();
    let mut detected_games = Vec::new();
    let mut missing_loaders_set = HashSet::new();

    for game in &games {
        // --- Branch A: Aurora / UE-only games ---
        if let Some(aurora_key) = game.aurora_game_key.as_deref() {
            let cfg_game = aurora_cfg
                .as_ref()
                .and_then(|c| c.games.get(&aurora_key.to_ascii_lowercase()));
            let game_exe_names = exe_candidates_for_game(game);
            let mut launcher_plus_exe = launcher_names.clone();
            for n in &game_exe_names {
                if !launcher_plus_exe.iter().any(|x| x.eq_ignore_ascii_case(n)) {
                    launcher_plus_exe.push(n.clone());
                }
            }

            let cfg_dir = cfg_game
                .and_then(|g| g.game_path.as_deref())
                .map(PathBuf::from)
                .filter(|p| p.is_dir());
            let reg_dirs = game_specific_registry_hints(&registry_apps, game);
            let detected_game_dir = cfg_dir.or_else(|| reg_dirs.iter().find(|d| d.is_dir()).cloned());

            let detected_mods = detected_game_dir
                .as_deref()
                .and_then(|d| infer_aurora_mods_dir(d, aurora_key));

            let detected_game_exe = detected_game_dir
                .as_deref()
                .and_then(|dir| {
                    dir.parent()
                        .and_then(|p| find_exe_in_dir(p, &launcher_names))
                        .or_else(|| find_exe_in_dir(dir, &launcher_plus_exe))
                })
                .or_else(|| {
                    reg_dirs
                        .iter()
                        .find_map(|dir| find_exe_in_dir(dir, &launcher_plus_exe))
                });

            let gs = next_settings
                .games
                .entry(game.id.clone())
                .or_insert_with(GameSettings::default);

            let mut any_detected = false;
            if let Some(mods) = detected_mods {
                let mods_str = normalize_display_path(&mods.to_string_lossy());
                if force_overwrite_aurora || gs.mods_path.trim().is_empty() {
                    gs.mods_path = mods_str;
                }
                any_detected = true;
            }
            if let Some(game_exe) = detected_game_exe {
                let existing_valid = gs
                    .game_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| Path::new(s).is_file())
                    .unwrap_or(false);
                if !existing_valid {
                    gs.game_path = Some(normalize_display_path(&game_exe.to_string_lossy()));
                }
                any_detected = true;
                if resolved_aurora_exe.is_none() {
                    missing_loaders_set.insert("aurora".to_string());
                }
            }
            if any_detected && detected_set.insert(game.id.clone()) {
                detected_games.push(game.id.clone());
            }
            continue;
        }

        // --- Branch B: XXMI games (including dual-engine WuWa's WWMI side) ---
        let code = importer_code_for_game(game);
        let hint = code
            .as_deref()
            .and_then(|c| config_hints.get(&c.to_uppercase()));

        let detected_mods = hint.and_then(|h| h.mods_path.clone()).or_else(|| {
            resolved_xxmi_root
                .as_deref()
                .zip(code.as_deref())
                .and_then(|(root, c)| find_mods_dir_for_importer(root, c))
        });

        let mut game_exe_names = exe_candidates_for_game(game);
        if let Some(h) = hint {
            for name in &h.game_exe_names {
                if !game_exe_names.iter().any(|x| x.eq_ignore_ascii_case(name)) {
                    game_exe_names.push(name.clone());
                }
            }
        }
        let mut per_game_launchers = launcher_names.clone();
        if let Some(h) = hint {
            for name in &h.launcher_folder_files {
                if !per_game_launchers.iter().any(|x| x.eq_ignore_ascii_case(name)) {
                    per_game_launchers.push(name.clone());
                }
            }
        }
        let mut launcher_plus_exe = per_game_launchers.clone();
        for n in &game_exe_names {
            if !launcher_plus_exe.iter().any(|x| x.eq_ignore_ascii_case(n)) {
                launcher_plus_exe.push(n.clone());
            }
        }

        let specific_reg_dirs = game_specific_registry_hints(&registry_apps, game);
        let current_mods_nonempty = settings
            .games
            .get(&game.id)
            .map(|g| !g.mods_path.trim().is_empty())
            .unwrap_or(false);
        let has_active_game_or_mods = detected_mods.is_some()
            || current_mods_nonempty
            || !specific_reg_dirs.is_empty()
            || hint
                .and_then(|h| h.game_folder.as_deref())
                .map(|p| p.is_dir())
                .unwrap_or(false);

        let detected_game_exe = hint
            .and_then(|h| h.launcher_folder.as_deref())
            .and_then(|dir| find_exe_in_dir(dir, &launcher_plus_exe))
            .or_else(|| {
                hint.and_then(|h| h.game_folder.as_deref()).and_then(|gf| {
                    let parent1 = gf.parent();
                    let parent2 = parent1.and_then(|p| p.parent());
                    parent1
                        .and_then(|dir| find_exe_in_dir(dir, &per_game_launchers))
                        .or_else(|| {
                            parent2.and_then(|dir| find_exe_in_dir(dir, &per_game_launchers))
                        })
                })
            })
            .or_else(|| {
                specific_reg_dirs
                    .iter()
                    .find_map(|dir| find_exe_in_dir(dir, &launcher_plus_exe))
            })
            .or_else(|| {
                if !has_active_game_or_mods {
                    return None;
                }
                shared_launcher_registry_hints(&registry_apps, game)
                    .into_iter()
                    .find_map(|dir| find_exe_in_dir(&dir, &launcher_plus_exe))
            })
            .or_else(|| {
                hint.and_then(|h| h.start_exe_path.clone())
                    .filter(|p| p.is_file())
            })
            .or_else(|| {
                hint.and_then(|h| h.game_folder.as_deref())
                    .and_then(|dir| find_exe_in_dir(dir, &game_exe_names))
            });

        let gs = next_settings
            .games
            .entry(game.id.clone())
            .or_insert_with(GameSettings::default);
        let active_engine = crate::games::effective_game_engine(game, Some(gs));

        let mut any_detected = false;
        if let Some(mods) = detected_mods {
            let mods_str = normalize_display_path(&mods.to_string_lossy());
            if active_engine == ENGINE_XXMI {
                let same_normalized = !gs.mods_path.trim().is_empty()
                    && normalize_display_path(&gs.mods_path).eq_ignore_ascii_case(&mods_str);
                if force_overwrite_xxmi || gs.mods_path.trim().is_empty() || same_normalized {
                    gs.mods_path = mods_str.clone();
                }
            } else {
                let entry = gs.engine_profiles.entry(ENGINE_XXMI.to_string()).or_default();
                if force_overwrite_xxmi || entry.mods_path.trim().is_empty() {
                    entry.mods_path = mods_str;
                }
            }
            any_detected = true;
        }
        if let Some(loader) = &default_loader {
            let loader_str = normalize_display_path(&loader.to_string_lossy());
            if any_detected {
                if active_engine == ENGINE_XXMI {
                    if force_overwrite_xxmi
                        || gs
                            .loader_path
                            .as_deref()
                            .map(|s| s.trim().is_empty())
                            .unwrap_or(true)
                    {
                        gs.loader_path = Some(loader_str);
                    }
                } else {
                    let entry = gs.engine_profiles.entry(ENGINE_XXMI.to_string()).or_default();
                    if force_overwrite_xxmi
                        || entry
                            .loader_path
                            .as_deref()
                            .map(|s| s.trim().is_empty())
                            .unwrap_or(true)
                    {
                        entry.loader_path = Some(loader_str);
                    }
                }
            }
        }
        if let Some(game_exe) = detected_game_exe {
            let exe_str = normalize_display_path(&game_exe.to_string_lossy());
            if active_engine == ENGINE_XXMI {
                let existing_valid = gs
                    .game_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| Path::new(s).is_file())
                    .unwrap_or(false);
                if !existing_valid {
                    gs.game_path = Some(exe_str);
                }
            } else {
                let entry = gs.engine_profiles.entry(ENGINE_XXMI.to_string()).or_default();
                let existing_valid = entry
                    .game_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| Path::new(s).is_file())
                    .unwrap_or(false);
                if !existing_valid {
                    entry.game_path = Some(exe_str);
                }
            }
            any_detected = true;
            if resolved_xxmi_root.is_none() && code.is_some() {
                missing_loaders_set.insert("xxmi".to_string());
            }
        }

        if any_detected && detected_set.insert(game.id.clone()) {
            detected_games.push(game.id.clone());
        }
    }

    let mut missing_loaders: Vec<String> = missing_loaders_set.into_iter().collect();
    missing_loaders.sort();

    AutoDetectPathsResult {
        ok: resolved_xxmi_root.is_some()
            || resolved_aurora_exe.is_some()
            || !detected_games.is_empty(),
        xxmi_root: resolved_xxmi_root.map(|p| normalize_display_path(&p.to_string_lossy())),
        aurora_root: resolved_aurora_root_str,
        detected_games,
        missing_loaders,
        settings: Some(next_settings),
        error: None,
    }
}

pub fn resolve_env_root(mods_path: &str) -> Option<PathBuf> {
    let trimmed = mods_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mods = PathBuf::from(trimmed);
    let parent = mods.parent().map(Path::to_path_buf);
    if let Some(p) = &parent {
        if p.join("d3dx.ini").is_file() {
            return Some(p.clone());
        }
    }
    if mods.join("d3dx.ini").is_file() {
        return Some(mods);
    }
    parent.or(Some(mods))
}

fn inspect_shader_extras(
    root: &Path,
    raw_lines: &[&str],
) -> (EnvironmentShaderCacheInfo, EnvironmentShaderFixesInfo) {
    let mut enabled_in_ini: Option<bool> = None;
    let mut in_rendering = false;
    for raw_line in raw_lines {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with('[') {
            if let Some(end) = trimmed.find(']') {
                let sec = trimmed[1..end].trim();
                in_rendering = sec.eq_ignore_ascii_case("rendering");
                continue;
            }
        }
        if !in_rendering {
            continue;
        }
        let clean = trimmed.split(';').next().unwrap_or("").trim();
        if let Some((lhs, rhs)) = clean.split_once('=') {
            if lhs.trim().eq_ignore_ascii_case("cache_shaders") {
                let val = rhs.trim();
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    enabled_in_ini = Some(true);
                } else if val == "0" || val.eq_ignore_ascii_case("false") {
                    enabled_in_ini = Some(false);
                }
            }
        }
    }

    let cache_dir = root.join("ShaderCache");
    let cache_map = SHADER_CACHE_STATS.get_or_init(|| Mutex::new(HashMap::new()));
    let (cache_exists, cache_files, cache_bytes) = if let Some(&(at, exists, files, bytes)) = cache_map
        .lock()
        .ok()
        .and_then(|m| m.get(&cache_dir).copied())
        .as_ref()
    {
        if at.elapsed() < SHADER_CACHE_STATS_TTL {
            (exists, files, bytes)
        } else {
            let exists = cache_dir.is_dir();
            let mut files = 0usize;
            let mut bytes = 0u64;
            if exists {
                let mut stack = vec![cache_dir.clone()];
                while let Some(dir) = stack.pop() {
                    let Ok(entries) = fs::read_dir(&dir) else {
                        continue;
                    };
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_dir() {
                            stack.push(path);
                        } else if path.is_file() {
                            files += 1;
                            if let Ok(meta) = fs::metadata(&path) {
                                bytes = bytes.saturating_add(meta.len());
                            }
                        }
                    }
                }
            }
            if let Ok(mut m) = cache_map.lock() {
                m.insert(cache_dir.clone(), (Instant::now(), exists, files, bytes));
            }
            (exists, files, bytes)
        }
    } else {
        let exists = cache_dir.is_dir();
        let mut files = 0usize;
        let mut bytes = 0u64;
        if exists {
            let mut stack = vec![cache_dir.clone()];
            while let Some(dir) = stack.pop() {
                let Ok(entries) = fs::read_dir(&dir) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        stack.push(path);
                    } else if path.is_file() {
                        files += 1;
                        if let Ok(meta) = fs::metadata(&path) {
                            bytes = bytes.saturating_add(meta.len());
                        }
                    }
                }
            }
        }
        if let Ok(mut m) = cache_map.lock() {
            m.insert(cache_dir.clone(), (Instant::now(), exists, files, bytes));
        }
        (exists, files, bytes)
    };

    let fixes_dir = root.join("ShaderFixes");
    let fixes_exists = fixes_dir.is_dir();
    let mut fixes_count = 0usize;
    let mut sample_files = Vec::new();
    if fixes_exists {
        if let Ok(entries) = fs::read_dir(&fixes_dir) {
            let mut names: Vec<String> = entries
                .flatten()
                .filter(|e| e.path().is_file())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|name| {
                    let lower = name.to_ascii_lowercase();
                    lower.ends_with(".hlsl") || lower.ends_with(".asm") || lower.ends_with(".txt")
                })
                .collect();
            names.sort();
            fixes_count = names.len();
            sample_files = names.into_iter().take(5).collect();
        }
    }

    (
        EnvironmentShaderCacheInfo {
            enabled_in_ini,
            dir_exists: cache_exists,
            file_count: cache_files,
            total_bytes: cache_bytes,
        },
        EnvironmentShaderFixesInfo {
            dir_exists: fixes_exists,
            file_count: fixes_count,
            sample_files,
        },
    )
}

pub fn parse_d3dx_reload_config(text: &str) -> Option<String> {
    let mut current_section = String::new();
    let mut hunting_val: Option<String> = None;
    let mut fallback_val: Option<String> = None;

    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with('[') {
            if let Some(end) = trimmed.find(']') {
                current_section = trimmed[1..end].trim().to_ascii_lowercase();
                continue;
            }
        }
        let clean = trimmed.split(';').next().unwrap_or("").trim();
        let Some((lhs, rhs)) = clean.split_once('=') else {
            continue;
        };
        if !lhs.trim().eq_ignore_ascii_case("reload_config") {
            continue;
        }
        let val = rhs.trim();
        if val.is_empty() {
            continue;
        }
        if current_section == "hunting" {
            hunting_val = Some(val.to_string());
        } else if fallback_val.is_none() {
            fallback_val = Some(val.to_string());
        }
    }
    hunting_val.or(fallback_val)
}

pub fn format_d3dx_reload_display(raw: &str) -> String {
    let mut modifiers: Vec<&'static str> = Vec::new();
    let mut keys: Vec<String> = Vec::new();

    for chunk in raw.split_whitespace() {
        for sub in chunk.split('+') {
            let trimmed = sub.trim();
            if trimmed.is_empty() {
                continue;
            }
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("no_") {
                continue;
            }
            let stripped = lower.strip_prefix("vk_").unwrap_or(&lower);
            match stripped {
                "ctrl" | "control" | "lctrl" | "rctrl" | "lcontrol" | "rcontrol" => {
                    if !modifiers.contains(&"Ctrl") {
                        modifiers.push("Ctrl");
                    }
                }
                "alt" | "menu" | "lalt" | "ralt" | "lmenu" | "rmenu" => {
                    if !modifiers.contains(&"Alt") {
                        modifiers.push("Alt");
                    }
                }
                "shift" | "lshift" | "rshift" => {
                    if !modifiers.contains(&"Shift") {
                        modifiers.push("Shift");
                    }
                }
                "win" | "lwin" | "rwin" => {
                    if !modifiers.contains(&"Win") {
                        modifiers.push("Win");
                    }
                }
                _ => {
                    let display = if stripped.len() == 1
                        || (stripped.starts_with('f')
                            && stripped[1..].parse::<u8>().is_ok())
                    {
                        stripped.to_ascii_uppercase()
                    } else if let Some(first) = stripped.chars().next() {
                        let mut chars = stripped.chars();
                        chars.next();
                        format!("{}{}", first.to_ascii_uppercase(), chars.as_str())
                    } else {
                        String::new()
                    };
                    if !display.is_empty() {
                        keys.push(display);
                    }
                }
            }
        }
    }

    let mut out = Vec::new();
    for m in modifiers {
        out.push(m.to_string());
    }
    out.extend(keys);
    if out.is_empty() {
        raw.trim().to_string()
    } else {
        out.join("+")
    }
}

pub fn parse_d3dx_auto_save_interval(text: &str) -> Option<i64> {
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        let clean = trimmed.split(';').next().unwrap_or("").trim();
        let Some((lhs, rhs)) = clean.split_once('=') else {
            continue;
        };
        if lhs.trim().eq_ignore_ascii_case("settings_auto_save_interval") {
            if let Ok(val) = rhs.trim().parse::<i64>() {
                return Some(val);
            }
        }
    }
    None
}

fn extract_dotted_version(raw: &str) -> Option<String> {
    static VER_RX: OnceLock<Regex> = OnceLock::new();
    let rx = VER_RX.get_or_init(|| Regex::new(r"([0-9]+(?:\.[0-9]+){1,3})").unwrap());
    rx.captures(raw).map(|c| c[1].to_string())
}

fn parse_loader_version_from_text(text: &str) -> Option<String> {
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if (lower.starts_with(';') || lower.starts_with('#')) && lower.contains("efmi") {
            if let Some(v) = extract_dotted_version(trimmed) {
                return Some(v);
            }
        }
        let clean = trimmed.split(';').next().unwrap_or("").trim();
        let Some((lhs, rhs)) = clean.split_once('=') else {
            continue;
        };
        let lhs_lower = lhs.trim().to_ascii_lowercase();
        if lhs_lower == "global $version" || lhs_lower == "$version" || lhs_lower == "version" {
            if let Some(v) = extract_dotted_version(rhs) {
                return Some(v);
            }
        }
    }
    None
}

pub fn detect_loader_version(root: &Path, d3dx_text: &str) -> Option<String> {
    let candidates = [
        root.join("Core").join("EFMI").join("EFMI.ini"),
        root.join("EFMI.ini"),
    ];
    for path in candidates {
        if let Ok(bytes) = fs::read(&path) {
            let text = String::from_utf8_lossy(&bytes);
            if let Some(v) = parse_loader_version_from_text(&text) {
                return Some(v);
            }
        }
    }
    parse_loader_version_from_text(d3dx_text)
}

pub fn read_d3dx_reload_config(mods_path: &Path) -> Option<String> {
    let mods_str = mods_path.to_str()?;
    let root = resolve_env_root(mods_str)?;
    let d3dx_path = root.join("d3dx.ini");
    let target = if d3dx_path.is_file() {
        d3dx_path
    } else {
        let fallback = mods_path.join("d3dx.ini");
        if fallback.is_file() {
            fallback
        } else {
            return None;
        }
    };
    let bytes = fs::read(target).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    parse_d3dx_reload_config(&text)
}

fn profile_paths_for_engine<'a>(
    game: &GameDef,
    gs: Option<&'a GameSettings>,
    engine: &str,
) -> (String, Option<&'a str>, Option<&'a str>) {
    let Some(gs) = gs else {
        return (String::new(), None, None);
    };
    let active = crate::games::effective_game_engine(game, Some(gs));
    if active == engine {
        return (
            gs.mods_path.trim().to_string(),
            gs.game_path.as_deref(),
            gs.loader_path.as_deref(),
        );
    }
    if let Some(prof) = gs.engine_profiles.get(engine) {
        return (
            prof.mods_path.trim().to_string(),
            prof.game_path.as_deref(),
            prof.loader_path.as_deref(),
        );
    }
    (String::new(), None, None)
}

/// Checks both 3DMigoto/XXMI (`d3dx.ini`, `ShaderCache`, `ShaderFixes`) and UE Paks/Aurora environments per supported engine.
pub fn check_environment_for_settings(
    settings: &Settings,
    game_id: Option<&str>,
    is_en: bool,
) -> Vec<EnvironmentCheck> {
    let all_games = get_all_games(settings);
    let target_ids: Vec<String> = if let Some(gid) = game_id {
        vec![gid.to_string()]
    } else {
        all_games.iter().map(|g| g.id.clone()).collect()
    };
    let aurora_cfg = read_aurora_config();

    let mut result = Vec::new();
    for target in target_ids {
        let Some(game_def) = all_games.iter().find(|g| g.id == target) else {
            continue;
        };
        let gs = settings.games.get(&target);
        let engines: Vec<String> = if game_def.supported_engines.is_empty() {
            vec![crate::games::normalize_engine(&game_def.default_engine).to_string()]
        } else {
            game_def.supported_engines.clone()
        };

        for eng in engines {
            let norm_eng = crate::games::normalize_engine(&eng);
            let (mods_path, game_path, loader_path) =
                profile_paths_for_engine(game_def, gs, norm_eng);

            if norm_eng == ENGINE_UE_PAK {
                result.push(build_ue_environment_check(
                    settings,
                    game_def,
                    &mods_path,
                    game_path,
                    loader_path,
                    aurora_cfg.as_ref(),
                    is_en,
                ));
                continue;
            }

            if mods_path.is_empty() {
                result.push(EnvironmentCheck {
                    game_id: target.clone(),
                    mods_path,
                    root: String::new(),
                    d3dx_path: String::new(),
                    status: "no-root".to_string(),
                    detail: Some(if is_en {
                        "Mods directory is not configured".to_string()
                    } else {
                        "尚未配置 Mods 目录".to_string()
                    }),
                    shader_cache: None,
                    shader_fixes: None,
                    auto_save_interval: None,
                    reload_config_key: None,
                    reload_config_display: None,
                    loader_version: None,
                    engine: Some(ENGINE_XXMI.to_string()),
                    aurora_exe: None,
                    everlight_ready: None,
                    aurora_addons: Vec::new(),
                    conflicting_win64_files: Vec::new(),
                });
                continue;
            }

            let root = resolve_env_root(&mods_path).unwrap_or_else(|| PathBuf::from(&mods_path));
            let d3dx_path = root.join("d3dx.ini");
            let root_str = normalize_display_path(&root.to_string_lossy());
            let d3dx_str = normalize_display_path(&d3dx_path.to_string_lossy());

            if !d3dx_path.is_file() {
                let (shader_cache, shader_fixes) = inspect_shader_extras(&root, &[]);
                result.push(EnvironmentCheck {
                    game_id: target.clone(),
                    mods_path,
                    root: root_str,
                    d3dx_path: d3dx_str,
                    status: "missing-file".to_string(),
                    detail: Some(if is_en {
                        "d3dx.ini not found".to_string()
                    } else {
                        "未找到 d3dx.ini".to_string()
                    }),
                    shader_cache: Some(shader_cache),
                    shader_fixes: Some(shader_fixes),
                    auto_save_interval: None,
                    reload_config_key: None,
                    reload_config_display: None,
                    loader_version: None,
                    engine: Some(ENGINE_XXMI.to_string()),
                    aurora_exe: None,
                    everlight_ready: None,
                    aurora_addons: Vec::new(),
                    conflicting_win64_files: Vec::new(),
                });
                continue;
            }

            match fs::read(&d3dx_path) {
                Ok(bytes) => {
                    let text = String::from_utf8_lossy(&bytes);
                    let raw_lines: Vec<&str> = text.lines().collect();
                    let mut ok = false;
                    for raw_line in &raw_lines {
                        let clean = raw_line.split(';').next().unwrap_or("").trim();
                        if let Some((lhs, rhs)) = clean.split_once('=') {
                            if lhs.trim().eq_ignore_ascii_case("exclude_recursive")
                                && rhs.split_whitespace().any(|tok| {
                                    tok.eq_ignore_ascii_case("DISABLED*")
                                        || tok.eq_ignore_ascii_case("DISABLED")
                                })
                            {
                                ok = true;
                                break;
                            }
                        }
                    }
                    let (shader_cache, shader_fixes) = inspect_shader_extras(&root, &raw_lines);
                    let auto_save_interval = Some(parse_d3dx_auto_save_interval(&text).unwrap_or(60));
                    let reload_config_key = parse_d3dx_reload_config(&text);
                    let reload_config_display = reload_config_key
                        .as_deref()
                        .map(format_d3dx_reload_display);
                    let loader_version = detect_loader_version(&root, &text);
                    result.push(EnvironmentCheck {
                        game_id: target.clone(),
                        mods_path,
                        root: root_str,
                        d3dx_path: d3dx_str,
                        status: if ok {
                            "ok".to_string()
                        } else {
                            "missing-line".to_string()
                        },
                        detail: if ok {
                            None
                        } else {
                            Some(if is_en {
                                "Missing exclude_recursive = DISABLED* rule".to_string()
                            } else {
                                "缺少 exclude_recursive = DISABLED* 规则".to_string()
                            })
                        },
                        shader_cache: Some(shader_cache),
                        shader_fixes: Some(shader_fixes),
                        auto_save_interval,
                        reload_config_key,
                        reload_config_display,
                        loader_version,
                        engine: Some(ENGINE_XXMI.to_string()),
                        aurora_exe: None,
                        everlight_ready: None,
                        aurora_addons: Vec::new(),
                        conflicting_win64_files: Vec::new(),
                    });
                }
                Err(err) => {
                    result.push(EnvironmentCheck {
                        game_id: target.clone(),
                        mods_path,
                        root: root_str,
                        d3dx_path: d3dx_str,
                        status: "missing-file".to_string(),
                        detail: Some(err.to_string()),
                        shader_cache: None,
                        shader_fixes: None,
                        auto_save_interval: None,
                        reload_config_key: None,
                        reload_config_display: None,
                        loader_version: None,
                        engine: Some(ENGINE_XXMI.to_string()),
                        aurora_exe: None,
                        everlight_ready: None,
                        aurora_addons: Vec::new(),
                        conflicting_win64_files: Vec::new(),
                    });
                }
            }
        }
    }
    result
}

pub fn clear_shader_cache_for_game(
    settings: &Settings,
    game_id: &str,
    is_en: bool,
) -> ClearShaderCacheResult {
    let mods_path = settings
        .games
        .get(game_id)
        .map(|g| g.mods_path.trim())
        .unwrap_or("");
    if mods_path.is_empty() {
        return ClearShaderCacheResult {
            ok: false,
            deleted_files: None,
            freed_bytes: None,
            error: Some(if is_en {
                "Mods directory is not configured".to_string()
            } else {
                "尚未配置 Mods 目录".to_string()
            }),
        };
    }

    let Some(root) = resolve_env_root(mods_path) else {
        return ClearShaderCacheResult {
            ok: false,
            deleted_files: None,
            freed_bytes: None,
            error: Some("Invalid mods path".to_string()),
        };
    };
    let cache_dir = root.join("ShaderCache");
    if !cache_dir.is_dir() {
        return ClearShaderCacheResult {
            ok: true,
            deleted_files: Some(0),
            freed_bytes: Some(0),
            error: None,
        };
    }

    let Ok(canon_root) = root.canonicalize() else {
        return ClearShaderCacheResult {
            ok: false,
            deleted_files: None,
            freed_bytes: None,
            error: Some("Failed to resolve root directory".to_string()),
        };
    };
    let Ok(canon_cache) = cache_dir.canonicalize() else {
        return ClearShaderCacheResult {
            ok: false,
            deleted_files: None,
            freed_bytes: None,
            error: Some("Failed to resolve ShaderCache directory".to_string()),
        };
    };
    if !canon_cache.starts_with(&canon_root) {
        return ClearShaderCacheResult {
            ok: false,
            deleted_files: None,
            freed_bytes: None,
            error: Some("ShaderCache escapes importer root".to_string()),
        };
    }

    let mut deleted_files = 0usize;
    let mut freed_bytes = 0u64;
    let entries = match fs::read_dir(&canon_cache) {
        Ok(e) => e,
        Err(err) => {
            return ClearShaderCacheResult {
                ok: false,
                deleted_files: None,
                freed_bytes: None,
                error: Some(err.to_string()),
            };
        }
    };

    for entry in entries.flatten() {
        let full = entry.path();
        if !full.starts_with(&canon_cache) {
            continue;
        }
        if full.is_file() {
            let size = fs::metadata(&full).map(|m| m.len()).unwrap_or(0);
            if let Err(err) = fs::remove_file(&full) {
                return ClearShaderCacheResult {
                    ok: false,
                    deleted_files: None,
                    freed_bytes: None,
                    error: Some(err.to_string()),
                };
            }
            deleted_files += 1;
            freed_bytes = freed_bytes.saturating_add(size);
        } else if full.is_dir() {
            if let Err(err) = fs::remove_dir_all(&full) {
                return ClearShaderCacheResult {
                    ok: false,
                    deleted_files: None,
                    freed_bytes: None,
                    error: Some(err.to_string()),
                };
            }
            deleted_files += 1;
        }
    }

    invalidate_shader_cache_stats(Some(&root));

    ClearShaderCacheResult {
        ok: true,
        deleted_files: Some(deleted_files),
        freed_bytes: Some(freed_bytes),
        error: None,
    }
}

pub fn set_cache_shaders_for_game(
    settings: &Settings,
    game_id: &str,
    enabled: bool,
    is_en: bool,
) -> crate::models::ToggleResult {
    let mods_path = settings
        .games
        .get(game_id)
        .map(|g| g.mods_path.trim())
        .unwrap_or("");
    if mods_path.is_empty() {
        return crate::models::ToggleResult::err(if is_en {
            "Mods directory is not configured"
        } else {
            "尚未配置 Mods 目录"
        });
    }
    let Some(root) = resolve_env_root(mods_path) else {
        return crate::models::ToggleResult::err("Invalid mods path");
    };
    let d3dx_path = root.join("d3dx.ini");
    if !d3dx_path.is_file() {
        return crate::models::ToggleResult::err(if is_en {
            "Cannot find d3dx.ini in importer root"
        } else {
            "找不到根目录下的 d3dx.ini"
        });
    }
    let Ok(content) = fs::read_to_string(&d3dx_path) else {
        return crate::models::ToggleResult::err("Failed to read d3dx.ini");
    };

    let target_val = if enabled { "1" } else { "0" };
    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let has_trailing_nl = content.ends_with('\n');
    let mut lines: Vec<String> = content.lines().map(str::to_string).collect();

    let mut in_rendering = false;
    let mut rendering_header_idx: Option<usize> = None;
    let mut rendering_end_idx: Option<usize> = None;
    let mut replaced_existing = false;

    for (idx, line) in lines.iter_mut().enumerate() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            let section_name = trimmed[1..trimmed.len() - 1].trim();
            if in_rendering && rendering_end_idx.is_none() {
                rendering_end_idx = Some(idx);
            }
            in_rendering = section_name.eq_ignore_ascii_case("Rendering");
            if in_rendering && rendering_header_idx.is_none() {
                rendering_header_idx = Some(idx);
            }
            continue;
        }
        if !in_rendering || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if let Some((lhs, rhs)) = line.split_once('=') {
            if lhs.trim().eq_ignore_ascii_case("cache_shaders") {
                let inline_comment = rhs
                    .find(';')
                    .map(|pos| format!(" {}", rhs[pos..].trim_start()))
                    .unwrap_or_default();
                *line = format!("cache_shaders = {target_val}{inline_comment}");
                replaced_existing = true;
                break;
            }
        }
    }

    if !replaced_existing {
        if let Some(hdr_idx) = rendering_header_idx {
            let insert_at = rendering_end_idx.unwrap_or(lines.len());
            let mut pos = insert_at;
            while pos > hdr_idx + 1 && lines[pos - 1].trim().is_empty() {
                pos -= 1;
            }
            lines.insert(pos, format!("cache_shaders = {target_val}"));
        } else {
            if !lines.is_empty() && !lines.last().map(|s| s.trim().is_empty()).unwrap_or(true) {
                lines.push(String::new());
            }
            lines.push("[Rendering]".to_string());
            lines.push(format!("cache_shaders = {target_val}"));
        }
    }

    let mut next_content = lines.join(eol);
    if has_trailing_nl || !next_content.ends_with(eol) {
        next_content.push_str(eol);
    }

    match fs::write(&d3dx_path, next_content) {
        Ok(()) => crate::models::ToggleResult::ok(),
        Err(err) => crate::models::ToggleResult::err(format!("Failed to write d3dx.ini: {err}")),
    }
}

pub fn set_exclude_disabled_rule_for_game(
    settings: &Settings,
    game_id: &str,
    enabled: bool,
    is_en: bool,
) -> crate::models::ToggleResult {
    let mods_path = settings
        .games
        .get(game_id)
        .map(|g| g.mods_path.trim())
        .unwrap_or("");
    if mods_path.is_empty() {
        return crate::models::ToggleResult::err(if is_en {
            "Mods directory is not configured"
        } else {
            "尚未配置 Mods 目录"
        });
    }
    let Some(root) = resolve_env_root(mods_path) else {
        return crate::models::ToggleResult::err("Invalid mods path");
    };
    let d3dx_path = root.join("d3dx.ini");
    if !d3dx_path.is_file() {
        return crate::models::ToggleResult::err(if is_en {
            "Cannot find d3dx.ini in importer root"
        } else {
            "找不到根目录下的 d3dx.ini"
        });
    }
    let Ok(content) = fs::read_to_string(&d3dx_path) else {
        return crate::models::ToggleResult::err("Failed to read d3dx.ini");
    };

    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let has_trailing_nl = content.ends_with('\n');
    let mut lines: Vec<String> = content.lines().map(str::to_string).collect();

    let is_disabled_token = |tok: &str| {
        tok.eq_ignore_ascii_case("DISABLED*") || tok.eq_ignore_ascii_case("DISABLED")
    };

    if enabled {
        let already_active = lines.iter().any(|raw_line| {
            let clean = raw_line.split(';').next().unwrap_or("").trim();
            if let Some((lhs, rhs)) = clean.split_once('=') {
                lhs.trim().eq_ignore_ascii_case("exclude_recursive")
                    && rhs.split_whitespace().any(&is_disabled_token)
            } else {
                false
            }
        });
        if already_active {
            return crate::models::ToggleResult::ok();
        }

        let mut uncommented_existing = false;
        for line in &mut lines {
            let trimmed = line.trim_start();
            if let Some(after_comment) = trimmed.strip_prefix(';').or_else(|| trimmed.strip_prefix('#')) {
                let code_part = after_comment.split(';').next().unwrap_or("").trim();
                if let Some((lhs, rhs)) = code_part.split_once('=') {
                    if lhs.trim().eq_ignore_ascii_case("exclude_recursive")
                        && rhs.split_whitespace().any(&is_disabled_token)
                    {
                        *line = after_comment.trim_start().to_string();
                        uncommented_existing = true;
                        break;
                    }
                }
            }
        }

        if !uncommented_existing {
            let mut in_include = false;
            let mut include_hdr_idx: Option<usize> = None;
            let mut include_end_idx: Option<usize> = None;
            for (idx, line) in lines.iter().enumerate() {
                let trimmed = line.trim();
                if trimmed.starts_with('[') && trimmed.ends_with(']') {
                    let section_name = trimmed[1..trimmed.len() - 1].trim();
                    if in_include && include_end_idx.is_none() {
                        include_end_idx = Some(idx);
                    }
                    in_include = section_name.eq_ignore_ascii_case("Include");
                    if in_include && include_hdr_idx.is_none() {
                        include_hdr_idx = Some(idx);
                    }
                }
            }
            if let Some(hdr_idx) = include_hdr_idx {
                let mut pos = include_end_idx.unwrap_or(lines.len());
                while pos > hdr_idx + 1 && lines[pos - 1].trim().is_empty() {
                    pos -= 1;
                }
                lines.insert(pos, "exclude_recursive = DISABLED*".to_string());
            } else {
                if !lines.is_empty() && !lines.last().map(|s| s.trim().is_empty()).unwrap_or(true) {
                    lines.push(String::new());
                }
                lines.push("[Include]".to_string());
                lines.push("exclude_recursive = DISABLED*".to_string());
            }
        }
    } else {
        for line in &mut lines {
            let trimmed = line.trim_start();
            if trimmed.starts_with(';') || trimmed.starts_with('#') {
                continue;
            }
            let (code, comment) = match line.find(';') {
                Some(pos) => (&line[..pos], Some(line[pos..].trim_start())),
                None => (line.as_str(), None),
            };
            let Some((lhs, rhs)) = code.split_once('=') else {
                continue;
            };
            if !lhs.trim().eq_ignore_ascii_case("exclude_recursive") {
                continue;
            }
            let tokens: Vec<&str> = rhs.split_whitespace().collect();
            if !tokens.iter().any(|t| is_disabled_token(t)) {
                continue;
            }
            let remaining: Vec<&str> = tokens
                .into_iter()
                .filter(|t| !is_disabled_token(t))
                .collect();
            if remaining.is_empty() {
                *line = format!("; {}", line.trim_start());
            } else {
                let mut rebuilt = format!("{} = {}", lhs.trim(), remaining.join(" "));
                if let Some(c) = comment {
                    rebuilt.push(' ');
                    rebuilt.push_str(c);
                }
                *line = rebuilt;
            }
        }
    }

    let mut next_content = lines.join(eol);
    if has_trailing_nl || !next_content.ends_with(eol) {
        next_content.push_str(eol);
    }

    match fs::write(&d3dx_path, next_content) {
        Ok(()) => crate::models::ToggleResult::ok(),
        Err(err) => crate::models::ToggleResult::err(format!("Failed to write d3dx.ini: {err}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn infers_xxmi_root_from_nested_mods_and_detects_importers() {
        let root = std::env::temp_dir().join(format!("moddeck-xxmi-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let efmi_mods = root.join("XXMI").join("EFMI").join("Mods");
        let bin_dir = root.join("Resources").join("Bin");
        fs::create_dir_all(&efmi_mods).unwrap();
        fs::create_dir_all(&bin_dir).unwrap();
        fs::write(bin_dir.join("XXMI Launcher.exe"), b"").unwrap();
        fs::write(root.join("XXMI Launcher Config.json"), r#"{"Importers":{}}"#).unwrap();

        let inferred = infer_xxmi_root_from_path(&efmi_mods.to_string_lossy()).unwrap();
        assert_eq!(PathBuf::from(&inferred), root);

        let settings = crate::settings::default_settings();
        let res = detect_xxmi_and_game_paths(&settings, Some(&root.to_string_lossy()));
        assert!(res.ok);
        assert!(res.detected_games.contains(&"endfield".to_string()));
        let updated = res.settings.unwrap();
        assert_eq!(
            PathBuf::from(&updated.games["endfield"].mods_path),
            efmi_mods
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_xxmi_root_above_resources_bin_and_reads_launcher_folder() {
        let root = std::env::temp_dir().join(format!("moddeck-xxmi-bin-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let efmi_dir = root.join("XXMI").join("EFMI");
        let efmi_mods = efmi_dir.join("Mods");
        let bin_dir = root.join("Resources").join("Bin");
        let launcher_dir = root.join("Hypergryph Launcher");
        let game_dir = launcher_dir.join("games").join("Arknights Endfield");
        fs::create_dir_all(&efmi_mods).unwrap();
        fs::create_dir_all(&bin_dir).unwrap();
        fs::create_dir_all(&game_dir).unwrap();
        fs::write(bin_dir.join("XXMI Launcher.exe"), b"").unwrap();
        fs::write(launcher_dir.join("Launcher.exe"), b"").unwrap();

        let imp_forward = efmi_dir.to_string_lossy().replace('\\', "/");
        let config = serde_json::json!({
            "Importers": {
                "EFMI": {
                    "Importer": {
                        "importer_folder": imp_forward
                    },
                    "Game": {
                        "game_folder": game_dir.to_string_lossy().to_string(),
                        "launcher_folder": launcher_dir.to_string_lossy().to_string()
                    }
                }
            }
        });
        fs::write(
            root.join("XXMI Launcher Config.json"),
            serde_json::to_string_pretty(&config).unwrap(),
        )
        .unwrap();

        let inferred = infer_xxmi_root_from_path(&bin_dir.to_string_lossy()).unwrap();
        assert_eq!(PathBuf::from(&inferred), root);

        let mut settings = crate::settings::default_settings();
        settings.xxmi_root = Some(bin_dir.to_string_lossy().to_string());
        let res = detect_xxmi_and_game_paths(&settings, None);
        assert!(res.ok);
        assert_eq!(PathBuf::from(res.xxmi_root.as_deref().unwrap()), root);

        let updated = res.settings.unwrap();
        let endfield = &updated.games["endfield"];
        assert!(!endfield.mods_path.contains('/'));
        assert_eq!(PathBuf::from(&endfield.mods_path), efmi_mods);
        assert_eq!(
            PathBuf::from(endfield.game_path.as_deref().unwrap()),
            launcher_dir.join("Launcher.exe")
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_importer_nested_launcher_folder_and_checks_environment() {
        let root = std::env::temp_dir().join(format!("moddeck-env-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let efmi_dir = root.join("XXMI").join("EFMI");
        let efmi_mods = efmi_dir.join("Mods");
        let cache_dir = efmi_dir.join("ShaderCache");
        let fixes_dir = efmi_dir.join("ShaderFixes");
        let bin_dir = root.join("Resources").join("Bin");
        let launcher_dir = root.join("Hypergryph Launcher");
        let game_dir = launcher_dir.join("games").join("Arknights Endfield");

        fs::create_dir_all(&efmi_mods).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();
        fs::create_dir_all(&fixes_dir).unwrap();
        fs::create_dir_all(&bin_dir).unwrap();
        fs::create_dir_all(&game_dir).unwrap();
        fs::write(bin_dir.join("XXMI Launcher.exe"), b"").unwrap();
        fs::write(launcher_dir.join("Launcher.exe"), b"").unwrap();
        fs::write(game_dir.join("Endfield.exe"), b"").unwrap();
        fs::write(cache_dir.join("shader.bin"), b"12345").unwrap();
        fs::write(fixes_dir.join("fix.hlsl"), b"// fix").unwrap();
        fs::write(
            efmi_dir.join("d3dx.ini"),
            "[Rendering]\r\ncache_shaders = 1\r\n[Hunting]\r\nreload_config = no_modifiers VK_F10\r\n[Loader]\r\nexclude_recursive = DISABLED*\r\nsettings_auto_save_interval = 30\r\n",
        )
        .unwrap();

        let imp_forward = efmi_dir.to_string_lossy().replace('\\', "/");
        let config = serde_json::json!({
            "Importers": {
                "EFMI": {
                    "Importer": {
                        "importer_folder": imp_forward,
                        "game_folder": game_dir.to_string_lossy().to_string(),
                        "launcher_folder": launcher_dir.to_string_lossy().to_string(),
                        "game_exe_names": ["Endfield.exe"],
                        "launcher_folder_files": ["Launcher.exe"]
                    }
                }
            }
        });
        fs::write(
            root.join("XXMI Launcher Config.json"),
            serde_json::to_string_pretty(&config).unwrap(),
        )
        .unwrap();

        let settings = crate::settings::default_settings();
        let res = detect_xxmi_and_game_paths(&settings, Some(&root.to_string_lossy()));
        assert!(res.ok);
        let updated = res.settings.unwrap();
        assert_eq!(
            PathBuf::from(updated.games["endfield"].game_path.as_deref().unwrap()),
            launcher_dir.join("Launcher.exe")
        );

        let checks = check_environment_for_settings(&updated, Some("endfield"), true);
        assert_eq!(checks.len(), 1);
        assert_eq!(checks[0].status, "ok");
        assert_eq!(checks[0].auto_save_interval, Some(30));
        assert_eq!(checks[0].reload_config_key.as_deref(), Some("no_modifiers VK_F10"));
        assert_eq!(checks[0].reload_config_display.as_deref(), Some("F10"));
        assert_eq!(format_d3dx_reload_display("ctrl VK_F9"), "Ctrl+F9");
        assert_eq!(PathBuf::from(&checks[0].root), efmi_dir);
        assert_eq!(PathBuf::from(&checks[0].d3dx_path), efmi_dir.join("d3dx.ini"));
        let sc = checks[0].shader_cache.as_ref().unwrap();
        assert_eq!(sc.enabled_in_ini, Some(true));
        assert_eq!(sc.file_count, 1);
        assert_eq!(sc.total_bytes, 5);
        let sf = checks[0].shader_fixes.as_ref().unwrap();
        assert_eq!(sf.file_count, 1);

        let cleared = clear_shader_cache_for_game(&updated, "endfield", true);
        assert!(cleared.ok);
        assert_eq!(cleared.deleted_files, Some(1));
        assert_eq!(cleared.freed_bytes, Some(5));

        fs::write(efmi_dir.join("d3dx.ini"), "[Rendering]\r\ncache_shaders = 0\r\n").unwrap();
        let enable_res = set_cache_shaders_for_game(&updated, "endfield", true, true);
        assert!(enable_res.ok, "{:?}", enable_res.error);
        let after_enable = check_environment_for_settings(&updated, Some("endfield"), true);
        assert_eq!(after_enable[0].shader_cache.as_ref().unwrap().enabled_in_ini, Some(true));
        let disable_res = set_cache_shaders_for_game(&updated, "endfield", false, true);
        assert!(disable_res.ok, "{:?}", disable_res.error);
        let after_disable = check_environment_for_settings(&updated, Some("endfield"), true);
        assert_eq!(after_disable[0].shader_cache.as_ref().unwrap().enabled_in_ini, Some(false));
        assert_eq!(after_disable[0].status, "missing-line");

        fs::write(
            efmi_dir.join("d3dx.ini"),
            "[Include]\r\nexclude_recursive = DISABLED*\r\nexclude_recursive = desktop.ini\r\n[Rendering]\r\ncache_shaders = 1\r\n",
        )
        .unwrap();
        let disable_excl = set_exclude_disabled_rule_for_game(&updated, "endfield", false, true);
        assert!(disable_excl.ok, "{:?}", disable_excl.error);
        let after_excl_off = check_environment_for_settings(&updated, Some("endfield"), true);
        assert_eq!(after_excl_off[0].status, "missing-line");
        let raw_off = fs::read_to_string(efmi_dir.join("d3dx.ini")).unwrap();
        assert!(raw_off.contains("; exclude_recursive = DISABLED*"));
        assert!(raw_off.contains("exclude_recursive = desktop.ini"));

        let enable_excl = set_exclude_disabled_rule_for_game(&updated, "endfield", true, true);
        assert!(enable_excl.ok, "{:?}", enable_excl.error);
        let after_excl_on = check_environment_for_settings(&updated, Some("endfield"), true);
        assert_eq!(after_excl_on[0].status, "ok");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_aurora_config_and_reports_dual_engine_env_checks() {
        let root = std::env::temp_dir().join(format!("moddeck-aurora-cfg-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let cfg_path = root.join("config.json");
        fs::write(
            &cfg_path,
            r#"{
                "app_location": "D:\\Game-D\\Aurora\\Aurora.exe",
                "games": {
                    "sp": {
                        "game_path": "D:\\Game-D\\SilverPalace\\Silver Palace",
                        "csn_rem": true,
                        "hud_control": false
                    }
                }
            }"#,
        )
        .unwrap();

        let cfg = read_aurora_config_from_path(&cfg_path).unwrap();
        assert_eq!(
            cfg.app_location.as_deref(),
            Some("D:\\Game-D\\Aurora\\Aurora.exe")
        );
        assert_eq!(cfg.games["sp"].addons.get("csn_rem"), Some(&true));
        assert_eq!(cfg.games["sp"].addons.get("hud_control"), Some(&false));

        // Dual-engine WuWa should emit BOTH xxmi and ue-pak checks.
        let settings = crate::settings::normalize_settings(crate::settings::default_settings());
        let checks = check_environment_for_settings(&settings, Some("wuthering-waves"), true);
        assert_eq!(checks.len(), 2);
        assert!(checks.iter().any(|c| c.engine.as_deref() == Some(ENGINE_XXMI)));
        assert!(checks.iter().any(|c| c.engine.as_deref() == Some(ENGINE_UE_PAK)));

        // NTE should emit ONLY ue-pak check.
        let nte_checks =
            check_environment_for_settings(&settings, Some("neverness-to-everness"), true);
        assert_eq!(nte_checks.len(), 1);
        assert_eq!(nte_checks[0].engine.as_deref(), Some(ENGINE_UE_PAK));

        // Everlight readiness must recognize persistent Aurora/Bin/sp/Everlight.asi even after exit cleanup,
        // and conflict scanning must detect winmm.dll even without runtime dbghelp.dll.
        let aurora_dir = root.join("Aurora");
        let bin_sp = aurora_dir.join("Bin").join("sp");
        let game_root = root.join("SilverPalaceLauncherCN").join("Silver Palace");
        let sp_mods = game_root
            .join("SilverPalace")
            .join("Content")
            .join("Paks")
            .join("AuroraMods");
        let win64_dir = game_root
            .join("SilverPalace")
            .join("Binaries")
            .join("Win64");
        fs::create_dir_all(&bin_sp).unwrap();
        fs::create_dir_all(&sp_mods).unwrap();
        fs::create_dir_all(&win64_dir).unwrap();
        fs::write(aurora_dir.join("Aurora.exe"), b"stub").unwrap();
        fs::write(bin_sp.join("Everlight.asi"), b"stub").unwrap();

        let sp_game = crate::games::get_game(&settings, "silver-palace").unwrap();
        let mut sp_settings = settings.clone();
        sp_settings.aurora_root = Some(aurora_dir.to_string_lossy().to_string());
        let mut sp_cfg_info = AuroraConfigInfo::default();
        sp_cfg_info.app_location = Some(aurora_dir.join("Aurora.exe").to_string_lossy().to_string());
        sp_cfg_info.games.insert(
            "sp".to_string(),
            AuroraGameConfigInfo {
                game_path: Some(game_root.to_string_lossy().to_string()),
                addons: HashMap::new(),
                ..Default::default()
            },
        );

        let mods_str = sp_mods.to_string_lossy().to_string();
        let ready_check = build_ue_environment_check(
            &sp_settings,
            &sp_game,
            &mods_str,
            None,
            None,
            Some(&sp_cfg_info),
            false,
        );
        assert_eq!(ready_check.everlight_ready, Some(true));
        assert!(ready_check.conflicting_win64_files.is_empty());

        // Case 2: manual winmm.dll without dbghelp.dll should still be flagged.
        fs::write(win64_dir.join("winmm.dll"), b"stub").unwrap();
        let conflict_check = build_ue_environment_check(
            &sp_settings,
            &sp_game,
            &mods_str,
            None,
            None,
            Some(&sp_cfg_info),
            false,
        );
        assert_eq!(conflict_check.everlight_ready, Some(true));
        assert_eq!(conflict_check.conflicting_win64_files, vec!["winmm.dll"]);

        // Case 3: missing persistent Everlight.asi and no live Win64/Everlight/Everlight.asi -> false.
        let _ = fs::remove_file(bin_sp.join("Everlight.asi"));
        let missing_check = build_ue_environment_check(
            &sp_settings,
            &sp_game,
            &mods_str,
            None,
            None,
            Some(&sp_cfg_info),
            false,
        );
        assert_eq!(missing_check.everlight_ready, Some(false));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn updates_only_selected_game_in_aurora_config() {
        let root = std::env::temp_dir().join(format!("moddeck-aurora-sel-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let missing = root.join("missing.json");
        assert!(set_aurora_selected_game_at_path(&missing, "nte").is_ok());
        assert!(!missing.exists());

        let cfg = root.join("config.json");
        fs::write(
            &cfg,
            r#"{"selected_game":"sp","gb_show_nsfw":true,"custom_keep":42}"#,
        )
        .unwrap();
        set_aurora_selected_game_at_path(&cfg, "nte").unwrap();
        let parsed: Value = serde_json::from_slice(&fs::read(&cfg).unwrap()).unwrap();
        assert_eq!(parsed["selected_game"], "nte");
        assert_eq!(parsed["gb_show_nsfw"], true);
        assert_eq!(parsed["custom_keep"], 42);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_aurora_custom_addons_and_injected_plugins() {
        let root = std::env::temp_dir().join(format!(
            "moddeck-aurora-custom-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let cfg = root.join("config.json");
        fs::write(
            &cfg,
            r#"{
                "app_location": "D:\\Aurora\\Aurora.exe",
                "games": {
                    "sp": {
                        "csn_rem": true,
                        "uid_rem": false,
                        "rshd": true,
                        "optsc": false,
                        "custom_addons_toggled": true,
                        "custom_addons": [
                            "D:\\Plugins\\SPF.asi",
                            {"name": "EnabledExtra.asi", "enabled": true},
                            {"name": "DisabledExtra.asi", "enabled": false},
                            {"path": "D:\\Plugins\\CameraFadeFix.asi"}
                        ],
                        "injected_plugins": [
                            "InjectedHelper.dll",
                            {"filename": "DisabledHelper.dll", "enabled": false}
                        ]
                    }
                }
            }"#,
        )
        .unwrap();

        let info = read_aurora_config_from_path(&cfg).expect("parse config");
        let sp = info.games.get("sp").expect("sp game entry");
        assert!(sp.custom_addons_toggled);
        assert_eq!(
            sp.custom_addons,
            vec![
                "D:\\Plugins\\SPF.asi",
                "EnabledExtra.asi",
                "D:\\Plugins\\CameraFadeFix.asi",
            ]
        );
        assert_eq!(sp.injected_plugins, vec!["InjectedHelper.dll"]);
        assert_eq!(sp.addons.get("csn_rem").copied(), Some(true));
        assert_eq!(sp.addons.get("rshd").copied(), Some(true));

        let _ = fs::remove_dir_all(&root);
    }
}
