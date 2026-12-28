use crate::library::{
    asset_url, find_character_cover_file, find_mod_preview, is_ignored_sandbox_dir, is_inside,
    is_legacy_container, is_safe_segment, move_dir_or_copy, mtime_ms, resolve_character_base,
    resolve_character_dir, unique_dir_name,
};
use crate::metadata::get_character_meta;
use crate::models::{
    AuroraModMeta, AutoCategorizeMove, AutoCategorizeResult, CharacterInfo,
    ConflictAuditModLocation, ConflictAuditSummary, EnvironmentCheck, GameConflictAuditItem,
    GameConflictAuditReport, GameDef, GameSettings, GameSnapshot, MetadataStore, ModDetails,
    ModHotkey, ModInfo, Settings, ToggleResult, ENGINE_UE_PAK, VIRTUAL_UNCATEGORIZED_FOLDER,
};
use crate::presets::get_assignment_mod_items;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const IOSTORE_ANCHOR_MAX_BYTES: u64 = 4096;

/// Prefix used by Aurora Launcher to distinguish collapsible Mod Groups from single mods.
pub const AURORA_GROUP_PREFIX: &str = "AU GRP - ";

/// Strips a leading `AU GRP - ` prefix (ASCII case-insensitive on first 9 bytes).
pub fn strip_aurora_group_prefix(folder: &str) -> &str {
    let bytes = folder.as_bytes();
    if bytes.len() > AURORA_GROUP_PREFIX.len()
        && bytes[..AURORA_GROUP_PREFIX.len()].eq_ignore_ascii_case(AURORA_GROUP_PREFIX.as_bytes())
    {
        let rest = &folder[AURORA_GROUP_PREFIX.len()..];
        if !rest.trim().is_empty() {
            return rest;
        }
    }
    folder
}

/// Returns true when the game uses Aurora's `AU GRP - ` group folder convention.
pub fn uses_aurora_groups(game: &GameDef, game_settings: Option<&GameSettings>) -> bool {
    crate::games::effective_game_engine(game, game_settings) == ENGINE_UE_PAK
        && game.aurora_game_key.is_some()
}

/// Formats a category name as an Aurora Group directory name without double-prefixing.
pub fn format_aurora_group_folder(name: &str) -> String {
    let clean = strip_aurora_group_prefix(name.trim()).trim();
    format!("{AURORA_GROUP_PREFIX}{clean}")
}

/// Resolves the physical target folder inside `base_dir` for a category name.
/// When `use_aurora_groups` is true:
/// - keeps an already-prefixed name as-is,
/// - reuses an existing `AU GRP - <name>` folder if present,
/// - otherwise reuses an existing plain `<name>` folder to avoid creating duplicates
///   before normalization,
/// - otherwise creates a brand-new `AU GRP - <name>` folder.
pub fn resolve_aurora_target_folder(
    base_dir: &Path,
    raw_char: &str,
    use_aurora_groups: bool,
) -> String {
    let trimmed = raw_char.trim();
    if !use_aurora_groups || trimmed.is_empty() {
        return trimmed.to_string();
    }
    if trimmed.starts_with(AURORA_GROUP_PREFIX) {
        return trimmed.to_string();
    }
    let bare = strip_aurora_group_prefix(trimmed).trim();
    let prefixed = format_aurora_group_folder(bare);
    if base_dir.join(&prefixed).is_dir() {
        return prefixed;
    }
    if base_dir.join(bare).is_dir() {
        return bare.to_string();
    }
    prefixed
}

pub fn is_live_pak(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(".pak")
}

pub fn is_disabled_pak(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(".pak.disabled")
}

pub fn is_bypassed_pak(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(".pak.llc")
}

pub fn is_any_pak_file(name: &str) -> bool {
    is_live_pak(name) || is_disabled_pak(name) || is_bypassed_pak(name)
}

pub fn is_iostore_companion(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".ucas") || lower.ends_with(".utoc")
}

pub fn pak_stem(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    let base = if lower.ends_with(".pak.disabled") {
        &name[..name.len() - ".disabled".len()]
    } else if lower.ends_with(".pak.llc") {
        &name[..name.len() - ".llc".len()]
    } else if lower.ends_with(".pak") {
        name
    } else {
        return None;
    };
    Some(base[..base.len() - ".pak".len()].to_string())
}

pub fn strip_pak_disabled_suffix(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".pak.disabled") {
        Some(name[..name.len() - ".disabled".len()].to_string())
    } else if lower.ends_with(".pak.llc") {
        Some(name[..name.len() - ".llc".len()].to_string())
    } else {
        None
    }
}

pub fn dir_has_direct_pak_files(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            if let Some(name) = entry.file_name().to_str() {
                if is_any_pak_file(name) {
                    return true;
                }
            }
        }
    }
    false
}

#[allow(dead_code)]
pub fn dir_contains_any_pak_recursive(dir: &Path, max_depth: usize) -> bool {
    for entry in WalkDir::new(dir)
        .max_depth(max_depth)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if is_any_pak_file(name) {
                return true;
            }
        }
    }
    false
}

pub fn is_ue_mod_enabled(mod_path: &Path) -> bool {
    for entry in WalkDir::new(mod_path)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if is_live_pak(name) {
                return true;
            }
        }
    }
    false
}

pub fn inspect_ue_pak_files(mod_path: &Path) -> (Vec<String>, bool) {
    let mut pak_files = Vec::new();
    let mut missing_companions = false;
    let mut dir_files: HashMap<PathBuf, HashSet<String>> = HashMap::new();
    let mut anchor_paks: Vec<(PathBuf, String)> = Vec::new();

    for entry in WalkDir::new(mod_path)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        let parent = entry.path().parent().map(Path::to_path_buf);

        if let Some(parent_dir) = parent.as_ref() {
            if is_iostore_companion(&lower) {
                dir_files
                    .entry(parent_dir.clone())
                    .or_default()
                    .insert(lower.clone());
            }
        }

        if is_any_pak_file(&lower) || is_iostore_companion(&lower) {
            if let Ok(rel) = entry.path().strip_prefix(mod_path) {
                pak_files.push(rel.to_string_lossy().to_string());
            }
        }

        if is_live_pak(&lower) || is_disabled_pak(&lower) || is_bypassed_pak(&lower) {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            if size < IOSTORE_ANCHOR_MAX_BYTES {
                if let (Some(parent_dir), Some(stem)) = (parent, pak_stem(&lower)) {
                    anchor_paks.push((parent_dir, stem));
                }
            }
        }
    }

    for (parent_dir, stem) in anchor_paks {
        let companions = dir_files.get(&parent_dir);
        let has_ucas = companions
            .map(|set| set.contains(&format!("{stem}.ucas")))
            .unwrap_or(false);
        let has_utoc = companions
            .map(|set| set.contains(&format!("{stem}.utoc")))
            .unwrap_or(false);
        if !has_ucas || !has_utoc {
            missing_companions = true;
            break;
        }
    }

    pak_files.sort();
    (pak_files, missing_companions)
}

fn find_json_str_ci(map: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<String> {
    for (k, v) in map {
        let lower = k.trim().to_ascii_lowercase();
        if keys.iter().any(|target| *target == lower) {
            if let Some(s) = v.as_str() {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

pub fn read_aurora_mod_meta(mod_path: &Path) -> Option<AuroraModMeta> {
    let meta_path = mod_path.join("mod.json");
    if !meta_path.is_file() {
        return None;
    }
    let raw = fs::read_to_string(&meta_path).ok()?;
    let trimmed = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);
    let parsed: Value = serde_json::from_str(trimmed).ok()?;
    let obj = parsed.as_object()?;

    let version = find_json_str_ci(obj, &["version"]);
    let author = find_json_str_ci(obj, &["author"]);
    let mut support_link = find_json_str_ci(obj, &["support link", "supportlink", "support_link", "url", "homepage"]);

    if support_link.is_none() {
        for (k, v) in obj {
            if k.eq_ignore_ascii_case("optionals") {
                if let Some(opt_obj) = v.as_object() {
                    support_link = find_json_str_ci(
                        opt_obj,
                        &["support link", "supportlink", "support_link", "url", "homepage"],
                    );
                }
            }
        }
    }

    if version.is_none() && author.is_none() && support_link.is_none() {
        return None;
    }
    Some(AuroraModMeta {
        version,
        author,
        support_link,
    })
}

pub fn collect_doc_files(mod_path: &Path) -> Vec<String> {
    let mut docs = Vec::new();
    for entry in WalkDir::new(mod_path)
        .max_depth(2)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".txt") || lower.ends_with(".md") {
            if let Ok(rel) = entry.path().strip_prefix(mod_path) {
                docs.push(rel.to_string_lossy().to_string());
            }
        }
    }
    docs.sort();
    docs
}

pub fn resolve_ue_mod_dir(
    mods_path: &Path,
    character_folder: &str,
    mod_folder: &str,
) -> Result<PathBuf, String> {
    if !is_safe_segment(mod_folder) {
        return Err("Invalid mod folder name".to_string());
    }
    if character_folder == VIRTUAL_UNCATEGORIZED_FOLDER {
        let target = mods_path.join(mod_folder);
        if !is_inside(mods_path, &target) {
            return Err("Mod directory escapes mods root".to_string());
        }
        if !target.is_dir() {
            return Err(format!("Mod folder not found: {mod_folder}"));
        }
        return Ok(target);
    }

    let char_dir = resolve_character_dir(mods_path, character_folder)?;
    let target = char_dir.join(mod_folder);
    if !is_inside(&char_dir, &target) {
        return Err("Mod directory escapes character folder".to_string());
    }
    if !target.is_dir() {
        return Err(format!("Mod folder not found: {mod_folder}"));
    }
    Ok(target)
}

pub fn build_ue_pak_snapshot(
    base_dir: &Path,
    game: &GameDef,
    game_settings: &GameSettings,
    metadata: &MetadataStore,
    settings: &Settings,
) -> GameSnapshot {
    let mods_path = Path::new(&game_settings.mods_path);
    let exists = !game_settings.mods_path.is_empty() && mods_path.is_dir();
    let roster_cache = crate::roster::load_roster_cache(base_dir);
    if !exists {
        return GameSnapshot {
            game: game.clone(),
            settings: game_settings.clone(),
            characters: Vec::new(),
            total_mods: 0,
            enabled_mods: 0,
            mods_path_exists: false,
        };
    }

    let base = resolve_character_base(mods_path);
    let mut characters = Vec::new();
    let mut flat_total = 0usize;
    let mut flat_enabled = 0usize;

    let custom_order = settings
        .character_orders
        .get(&game.id)
        .cloned()
        .unwrap_or_default();

    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let dir_path = entry.path();
            if !dir_path.is_dir() {
                continue;
            }
            let folder = match entry.file_name().to_str() {
                Some(n) => n.to_string(),
                None => continue,
            };
            if is_legacy_container(&folder)
                || is_ignored_sandbox_dir(&folder, &settings.ui.ignored_mod_dirs)
            {
                continue;
            }

            // Flat 1-level AuroraMods/<ModFolder>/*.pak -> virtual _uncategorized bucket.
            if dir_has_direct_pak_files(&dir_path) {
                flat_total += 1;
                if is_ue_mod_enabled(&dir_path) {
                    flat_enabled += 1;
                }
                continue;
            }

            let bare_name = strip_aurora_group_prefix(&folder);
            let meta = get_character_meta(metadata, &game.id, &folder).or_else(|| {
                if bare_name != folder {
                    get_character_meta(metadata, &game.id, bare_name)
                } else {
                    None
                }
            });
            if meta.and_then(|m| m.hidden).unwrap_or(false) && !settings.ui.show_hidden {
                continue;
            }

            let mut mod_count = 0usize;
            let mut enabled_count = 0usize;
            if let Ok(children) = fs::read_dir(&dir_path) {
                for child in children.flatten() {
                    let mod_path = child.path();
                    if !mod_path.is_dir() {
                        continue;
                    }
                    let child_name = match child.file_name().to_str() {
                        Some(n) => n.to_string(),
                        None => continue,
                    };
                    if child_name.starts_with('.') {
                        continue;
                    }
                    mod_count += 1;
                    if is_ue_mod_enabled(&mod_path) {
                        enabled_count += 1;
                    }
                }
            }

            let display_name = meta
                .and_then(|m| m.display_name.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| bare_name.to_string());

            let canonical_en_name = meta
                .and_then(|m| m.canonical_en_name.clone())
                .or_else(|| {
                    crate::roster::find_canonical_en(&game.id, bare_name, roster_cache.as_ref())
                })
                .or_else(|| {
                    crate::roster::find_canonical_en(
                        &game.id,
                        &display_name,
                        roster_cache.as_ref(),
                    )
                });
            let canonical_zh_name = crate::roster::find_canonical_zh(
                &game.id,
                bare_name,
                roster_cache.as_ref(),
            )
            .or_else(|| {
                crate::roster::find_canonical_zh(
                    &game.id,
                    &display_name,
                    roster_cache.as_ref(),
                )
            });

            let mut cover_url = meta
                .and_then(|m| m.cover_file.as_ref())
                .and_then(|cf| {
                    let abs = crate::metadata::cover_path(base_dir, &game.id, cf);
                    if abs.is_file() {
                        Some(asset_url(&abs))
                    } else {
                        None
                    }
                });
            if cover_url.is_none() {
                if let Some(local_cover) = find_character_cover_file(&dir_path) {
                    cover_url = Some(asset_url(&local_cover));
                }
            }

            let aliases = meta.and_then(|m| m.aliases.clone()).unwrap_or_default();
            let known = meta
                .map(|m| {
                    m.display_name.is_some()
                        || m.canonical_en_name.is_some()
                        || m.aliases.as_ref().map(|a| !a.is_empty()).unwrap_or(false)
                })
                .unwrap_or(false)
                || canonical_en_name.is_some()
                || canonical_zh_name.is_some();

            let order = meta
                .and_then(|m| m.order)
                .filter(|&o| o >= 0)
                .map(|o| o as usize)
                .unwrap_or(usize::MAX);

            let kind = crate::roster::infer_character_kind(
                &game.id,
                bare_name,
                meta.and_then(|m| m.kind.as_deref()),
                roster_cache.as_ref(),
            );

            let select_mode = meta
                .and_then(|m| m.select_mode.as_deref())
                .and_then(|m| match m.trim() {
                    "single" => Some("single".to_string()),
                    "multi" => Some("multi".to_string()),
                    _ => None,
                });

            characters.push(CharacterInfo {
                folder,
                display_name,
                aliases,
                canonical_en_name,
                canonical_zh_name,
                mod_count,
                enabled_count,
                hidden_count: mod_count.saturating_sub(enabled_count),
                has_cover: cover_url.is_some(),
                cover_url,
                known,
                order,
                kind,
                select_mode,
                is_virtual: None,
            });
        }
    }

    if flat_total > 0 {
        let meta = get_character_meta(metadata, &game.id, VIRTUAL_UNCATEGORIZED_FOLDER);
        let select_mode = meta
            .and_then(|m| m.select_mode.as_deref())
            .and_then(|m| match m.trim() {
                "single" => Some("single".to_string()),
                "multi" => Some("multi".to_string()),
                _ => None,
            });
        characters.push(CharacterInfo {
            folder: VIRTUAL_UNCATEGORIZED_FOLDER.to_string(),
            display_name: "Uncategorized".to_string(),
            aliases: vec!["flat".to_string(), "未归类".to_string()],
            canonical_en_name: Some("Uncategorized".to_string()),
            canonical_zh_name: Some("未归类".to_string()),
            mod_count: flat_total,
            enabled_count: flat_enabled,
            hidden_count: flat_total.saturating_sub(flat_enabled),
            has_cover: false,
            cover_url: None,
            known: true,
            order: 0,
            kind: "utility".to_string(),
            select_mode,
            is_virtual: Some(true),
        });
    }

    let order_index: HashMap<String, usize> = custom_order
        .into_iter()
        .enumerate()
        .map(|(i, f)| (f, i))
        .collect();
    let sort_mode = settings.ui.sort_characters.as_str();
    characters.sort_by(|a, b| {
        if sort_mode == "count" && b.mod_count != a.mod_count {
            return b.mod_count.cmp(&a.mod_count);
        }
        if sort_mode == "custom" {
            match (order_index.get(&a.folder), order_index.get(&b.folder)) {
                (Some(la), Some(rb)) if la != rb => return la.cmp(rb),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                _ => {}
            }
            if a.is_virtual.unwrap_or(false) != b.is_virtual.unwrap_or(false) {
                return b
                    .is_virtual
                    .unwrap_or(false)
                    .cmp(&a.is_virtual.unwrap_or(false));
            }
            if a.order != b.order {
                return a.order.cmp(&b.order);
            }
        }
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });

    let total_mods = characters.iter().map(|c| c.mod_count).sum();
    let enabled_mods = characters.iter().map(|c| c.enabled_count).sum();

    GameSnapshot {
        game: game.clone(),
        settings: game_settings.clone(),
        characters,
        total_mods,
        enabled_mods,
        mods_path_exists: true,
    }
}

pub fn list_ue_pak_mods(
    mods_path: &Path,
    character_folder: &str,
    sort_mode: &str,
    custom_order: &[String],
    ignored_mod_dirs: &[String],
) -> Result<Vec<ModInfo>, String> {
    let mut mods = Vec::new();
    let is_virtual = character_folder == VIRTUAL_UNCATEGORIZED_FOLDER;
    let base_dir = if is_virtual {
        resolve_character_base(mods_path)
    } else {
        resolve_character_dir(mods_path, character_folder)?
    };

    if let Ok(entries) = fs::read_dir(&base_dir) {
        for entry in entries.flatten() {
            let mod_path = entry.path();
            if !mod_path.is_dir() {
                continue;
            }
            let folder_name = match entry.file_name().to_str() {
                Some(n) => n.to_string(),
                None => continue,
            };
            if is_virtual {
                if is_legacy_container(&folder_name)
                    || is_ignored_sandbox_dir(&folder_name, ignored_mod_dirs)
                    || !dir_has_direct_pak_files(&mod_path)
                {
                    continue;
                }
            } else if folder_name.starts_with('.') {
                continue;
            }

            let enabled = is_ue_mod_enabled(&mod_path);
            let (pak_files, missing_companions) = inspect_ue_pak_files(&mod_path);
            let mod_meta = read_aurora_mod_meta(&mod_path);
            let preview_url = find_mod_preview(&mod_path).map(|p| asset_url(&p));
            let updated_at = mtime_ms(&mod_path);

            mods.push(ModInfo {
                character_folder: character_folder.to_string(),
                folder_name: folder_name.clone(),
                name: folder_name,
                enabled,
                has_ini: false,
                preview_url,
                updated_at,
                file_count: Some(pak_files.len()),
                mod_kind: Some(ENGINE_UE_PAK.to_string()),
                pak_files: Some(pak_files),
                pak_missing_companions: if missing_companions { Some(true) } else { None },
                mod_meta,
                requires_restart: Some(true),
            });
        }
    }

    match sort_mode {
        "recent" => mods.sort_by(|a, b| b.updated_at.total_cmp(&a.updated_at)),
        "enabled" => mods.sort_by(|a, b| {
            if a.enabled != b.enabled {
                return b.enabled.cmp(&a.enabled);
            }
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }),
        "custom" => {
            let order_index: HashMap<&str, usize> = custom_order
                .iter()
                .enumerate()
                .map(|(i, s)| (s.as_str(), i))
                .collect();
            mods.sort_by(|a, b| {
                match (
                    order_index.get(a.name.as_str()),
                    order_index.get(b.name.as_str()),
                ) {
                    (Some(la), Some(rb)) if la != rb => return la.cmp(rb),
                    (Some(_), None) => return std::cmp::Ordering::Less,
                    (None, Some(_)) => return std::cmp::Ordering::Greater,
                    _ => {}
                }
                a.name.to_lowercase().cmp(&b.name.to_lowercase())
            });
        }
        _ => mods.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase())),
    }

    Ok(mods)
}

pub fn set_ue_mod_enabled(mod_dir: &Path, enable: bool) -> Result<(), String> {
    let mut found_any_pak = false;
    let mut targets: Vec<(PathBuf, String)> = Vec::new();

    for entry in WalkDir::new(mod_dir)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        if is_any_pak_file(name) {
            found_any_pak = true;
            targets.push((entry.path().to_path_buf(), name.to_string()));
        }
    }

    if !found_any_pak {
        return Err("No .pak files found in this mod folder".to_string());
    }

    for (src, name) in targets {
        let Some(parent) = src.parent() else {
            continue;
        };
        if enable {
            if let Some(live_name) = strip_pak_disabled_suffix(&name) {
                let dest = parent.join(live_name);
                if dest.exists() {
                    // Keep the live .pak if both exist.
                    continue;
                }
                fs::rename(&src, &dest)
                    .map_err(|e| format!("Failed to enable {}: {e}", name))?;
            }
        } else if is_live_pak(&name) {
            let dest = parent.join(format!("{name}.disabled"));
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            fs::rename(&src, &dest)
                .map_err(|e| format!("Failed to disable {}: {e}", name))?;
        }
    }

    Ok(())
}

pub fn toggle_ue_pak_mod(
    mods_path: &Path,
    character_folder: &str,
    mod_folder: &str,
    enable: bool,
    exclusive: bool,
    ignored_mod_dirs: &[String],
) -> Result<(), String> {
    let is_virtual = character_folder == VIRTUAL_UNCATEGORIZED_FOLDER;
    let base_dir = if is_virtual {
        resolve_character_base(mods_path)
    } else {
        resolve_character_dir(mods_path, character_folder)?
    };

    if enable && exclusive {
        let target_lower = mod_folder.to_ascii_lowercase();
        if let Ok(entries) = fs::read_dir(&base_dir) {
            for entry in entries.flatten() {
                let sib_path = entry.path();
                if !sib_path.is_dir() {
                    continue;
                }
                let Some(sib_name) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if is_virtual {
                    if is_legacy_container(&sib_name)
                        || is_ignored_sandbox_dir(&sib_name, ignored_mod_dirs)
                        || !dir_has_direct_pak_files(&sib_path)
                    {
                        continue;
                    }
                } else if sib_name.starts_with('.') {
                    continue;
                }
                if sib_name.to_ascii_lowercase() == target_lower {
                    continue;
                }
                if is_ue_mod_enabled(&sib_path) {
                    let _ = set_ue_mod_enabled(&sib_path, false);
                }
            }
        }
    }

    let target_dir = resolve_ue_mod_dir(mods_path, character_folder, mod_folder)?;
    set_ue_mod_enabled(&target_dir, enable)
}

pub fn get_ue_pak_mod_details(
    mods_path: &Path,
    character_folder: &str,
    mod_folder: &str,
) -> Result<ModDetails, String> {
    let mod_path = resolve_ue_mod_dir(mods_path, character_folder, mod_folder)?;

    let mut file_count = 0usize;
    let mut size_bytes = 0u64;
    for entry in WalkDir::new(&mod_path)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        file_count += 1;
        if let Ok(meta) = entry.metadata() {
            size_bytes += meta.len();
        }
    }

    let enabled = is_ue_mod_enabled(&mod_path);
    let (pak_files, missing_companions) = inspect_ue_pak_files(&mod_path);
    let json_meta = read_aurora_mod_meta(&mod_path);
    let (spf_hotkeys, spf_meta, spf_ini_files) = parse_spf_mod_ini(&mod_path);
    let mod_meta = match (json_meta, spf_meta) {
        (Some(mut jm), Some(sm)) => {
            if jm.author.is_none() {
                jm.author = sm.author;
            }
            if jm.version.is_none() {
                jm.version = sm.version;
            }
            Some(jm)
        }
        (Some(jm), None) => Some(jm),
        (None, Some(sm)) => Some(sm),
        (None, None) => None,
    };
    let doc_files = collect_doc_files(&mod_path);
    // Zero-conflict authoritative precedence: if SPF mod.ini declares hotkeys, use them exclusively;
    // otherwise fall back to offline UE5 .utoc/.ucas Zen FNameMap extraction.
    let hotkeys = if !spf_hotkeys.is_empty() {
        spf_hotkeys
    } else {
        extract_ue_pak_hotkeys(&mod_path)
    };
    let preview_url = find_mod_preview(&mod_path).map(|p| asset_url(&p));
    let updated_at = mtime_ms(&mod_path);

    Ok(ModDetails {
        character_folder: character_folder.to_string(),
        folder_name: mod_folder.to_string(),
        name: mod_folder.to_string(),
        path: mod_path.to_string_lossy().to_string(),
        enabled,
        file_count,
        size_bytes,
        updated_at,
        ini_files: spf_ini_files,
        hotkeys,
        preview_url,
        mod_kind: Some(ENGINE_UE_PAK.to_string()),
        pak_files: Some(pak_files),
        pak_missing_companions: if missing_companions { Some(true) } else { None },
        mod_meta,
        doc_files: Some(doc_files),
        requires_restart: Some(true),
    })
}

pub fn apply_ue_pak_roster_preset(
    base_dir: &Path,
    game_id: &str,
    mods_path: &Path,
    preset_id: &str,
    ignored_mod_dirs: &[String],
) -> ToggleResult {
    let list = crate::presets::get_roster_presets(base_dir, game_id);
    let Some(preset) = list.into_iter().find(|p| p.id == preset_id) else {
        return ToggleResult::err("Scheme not found");
    };

    for (char_folder, assignment) in &preset.assignments {
        let is_virtual = char_folder == VIRTUAL_UNCATEGORIZED_FOLDER;
        let base_dir_path = if is_virtual {
            resolve_character_base(mods_path)
        } else {
            if !is_safe_segment(char_folder) {
                continue;
            }
            match resolve_character_dir(mods_path, char_folder) {
                Ok(p) => p,
                Err(_) => continue,
            }
        };
        if !base_dir_path.is_dir() {
            continue;
        }
        let target_set: HashSet<String> = get_assignment_mod_items(assignment)
            .into_iter()
            .map(|it| it.mod_name.to_ascii_lowercase())
            .collect();

        let Ok(entries) = fs::read_dir(&base_dir_path) else {
            continue;
        };
        for entry in entries.flatten() {
            let mod_path = entry.path();
            if !mod_path.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if is_virtual {
                if is_legacy_container(&name)
                    || is_ignored_sandbox_dir(&name, ignored_mod_dirs)
                    || !dir_has_direct_pak_files(&mod_path)
                {
                    continue;
                }
            } else if name.starts_with('.') {
                continue;
            }
            let should_enable = target_set.contains(&name.to_ascii_lowercase());
            let _ = set_ue_mod_enabled(&mod_path, should_enable);
        }
    }

    ToggleResult {
        ok: true,
        reloaded: Some(false),
        requires_restart: Some(true),
        error: None,
    }
}

pub fn auto_categorize_uncategorized_mods(
    base_dir: &Path,
    game: &GameDef,
    game_settings: &GameSettings,
    metadata: &MetadataStore,
    settings: &Settings,
) -> AutoCategorizeResult {
    let mods_path = Path::new(&game_settings.mods_path);
    if game_settings.mods_path.trim().is_empty() || !mods_path.is_dir() {
        return AutoCategorizeResult {
            ok: false,
            moved_count: 0,
            skipped_count: 0,
            moves: Vec::new(),
            error: Some("Mods directory does not exist".to_string()),
        };
    }

    let snapshot = build_ue_pak_snapshot(base_dir, game, game_settings, metadata, settings);
    let existing_chars: Vec<CharacterInfo> = snapshot
        .characters
        .into_iter()
        .filter(|c| !c.is_virtual.unwrap_or(false))
        .collect();
    let roster_cache = crate::roster::load_roster_cache(base_dir);
    let prefer_en = crate::settings::is_non_zh_effective_locale(&settings.ui.language);
    let use_aurora = uses_aurora_groups(game, Some(game_settings));
    let base = resolve_character_base(mods_path);

    let mut targets: Vec<(PathBuf, String)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let dir_path = entry.path();
            if !dir_path.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if is_legacy_container(&name)
                || is_ignored_sandbox_dir(&name, &settings.ui.ignored_mod_dirs)
            {
                continue;
            }
            if dir_has_direct_pak_files(&dir_path) {
                targets.push((dir_path, name));
            }
        }
    }
    targets.sort_by(|a, b| a.1.to_lowercase().cmp(&b.1.to_lowercase()));

    let mut moves = Vec::new();
    let mut skipped_count = 0usize;
    let mut errors = Vec::new();

    for (src_dir, mod_name) in targets {
        let mut owned_texts: Vec<String> = vec![mod_name.clone()];
        let (pak_files, _) = inspect_ue_pak_files(&src_dir);
        for rel in pak_files {
            if let Some(stem) = Path::new(&rel)
                .file_name()
                .and_then(|s| s.to_str())
                .and_then(pak_stem)
            {
                owned_texts.push(stem);
            }
        }
        let text_refs: Vec<&str> = owned_texts.iter().map(String::as_str).collect();
        let (matched, _) = crate::roster::match_character_for_mod(
            &game.id,
            roster_cache.as_ref(),
            &existing_chars,
            &text_refs,
            prefer_en,
        );
        let trimmed = matched.trim();
        if trimmed.is_empty() || trimmed == "其他" || trimmed.eq_ignore_ascii_case("Others") {
            skipped_count += 1;
            continue;
        }
        let target_folder = resolve_aurora_target_folder(&base, trimmed, use_aurora);
        if !is_safe_segment(&target_folder) {
            skipped_count += 1;
            continue;
        }
        let char_dir = base.join(&target_folder);
        if !is_inside(&base, &char_dir) {
            skipped_count += 1;
            continue;
        }

        let same_as_char_dir = src_dir
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case(&target_folder))
            .unwrap_or(false)
            || crate::library::is_same_or_descendant(&src_dir, &char_dir);

        if same_as_char_dir {
            let mut tmp_dir = base.join(format!(".moddeck_cat_tmp_{}", std::process::id()));
            let mut idx = 1usize;
            while tmp_dir.exists() {
                tmp_dir = base.join(format!(".moddeck_cat_tmp_{}_{}", std::process::id(), idx));
                idx += 1;
            }
            if let Err(err) = fs::rename(&src_dir, &tmp_dir) {
                errors.push(format!("{mod_name}: {err}"));
                continue;
            }
            if let Err(err) = fs::create_dir_all(&char_dir) {
                let _ = fs::rename(&tmp_dir, &src_dir);
                errors.push(format!("{mod_name}: {err}"));
                continue;
            }
            let dst = char_dir.join(&mod_name);
            match move_dir_or_copy(&tmp_dir, &dst) {
                Ok(()) => {
                    moves.push(AutoCategorizeMove {
                        mod_name: mod_name.clone(),
                        target_character: target_folder.clone(),
                    });
                }
                Err(err) => {
                    let _ = fs::remove_dir(&char_dir);
                    let _ = fs::rename(&tmp_dir, &src_dir);
                    errors.push(format!("{mod_name}: {err}"));
                }
            }
            continue;
        }

        if let Err(err) = fs::create_dir_all(&char_dir) {
            errors.push(format!("{mod_name}: {err}"));
            continue;
        }
        let final_name = if char_dir.join(&mod_name).exists() {
            unique_dir_name(&char_dir, &mod_name)
        } else {
            mod_name.clone()
        };
        let dst = char_dir.join(&final_name);
        match move_dir_or_copy(&src_dir, &dst) {
            Ok(()) => {
                moves.push(AutoCategorizeMove {
                    mod_name: final_name,
                    target_character: target_folder.clone(),
                });
            }
            Err(err) => errors.push(format!("{mod_name}: {err}")),
        }
    }

    AutoCategorizeResult {
        ok: errors.is_empty(),
        moved_count: moves.len(),
        skipped_count,
        moves,
        error: if errors.is_empty() {
            None
        } else {
            Some(errors.join("; "))
        },
    }
}

#[derive(Debug)]
enum PakIndexInspection {
    Unencrypted(Vec<String>),
    Encrypted,
    UnsupportedOrStub,
}

fn read_u32_le(buf: &[u8], cursor: &mut usize) -> Option<u32> {
    let end = cursor.checked_add(4)?;
    let slice = buf.get(*cursor..end)?;
    *cursor = end;
    Some(u32::from_le_bytes(slice.try_into().ok()?))
}

fn read_i32_le(buf: &[u8], cursor: &mut usize) -> Option<i32> {
    read_u32_le(buf, cursor).map(|v| v as i32)
}

fn read_u64_le(buf: &[u8], cursor: &mut usize) -> Option<u64> {
    let end = cursor.checked_add(8)?;
    let slice = buf.get(*cursor..end)?;
    *cursor = end;
    Some(u64::from_le_bytes(slice.try_into().ok()?))
}

#[derive(Debug)]
struct UtocCompBlock {
    offset: u64,
    uncompressed_size: u32,
    method_index: u8,
}

#[derive(Debug)]
struct UtocIndex {
    mount_point: String,
    comp_block_size: u32,
    offset_lengths: Vec<(u64, u64)>,
    comp_blocks: Vec<UtocCompBlock>,
    files: Vec<(String, usize)>,
}

fn read_u40_be(bytes: &[u8]) -> Option<u64> {
    let b = bytes.get(..5)?;
    Some(
        ((b[0] as u64) << 32)
            | ((b[1] as u64) << 24)
            | ((b[2] as u64) << 16)
            | ((b[3] as u64) << 8)
            | (b[4] as u64),
    )
}

fn read_u40_le(bytes: &[u8]) -> Option<u64> {
    let b = bytes.get(..5)?;
    Some(
        (b[0] as u64)
            | ((b[1] as u64) << 8)
            | ((b[2] as u64) << 16)
            | ((b[3] as u64) << 24)
            | ((b[4] as u64) << 32),
    )
}

fn read_u24_le(bytes: &[u8]) -> Option<u32> {
    let b = bytes.get(..3)?;
    Some((b[0] as u32) | ((b[1] as u32) << 8) | ((b[2] as u32) << 16))
}

fn parse_utoc_index(utoc_path: &Path) -> Option<UtocIndex> {
    const UTOC_MAGIC: &[u8; 16] = b"-==--==--==--==-";
    const MAX_UTOC_BYTES: u64 = 32 * 1024 * 1024;
    const FLAG_ENCRYPTED: u8 = 0x02;
    const FLAG_SIGNED: u8 = 0x04;
    const FLAG_INDEXED: u8 = 0x08;

    let meta = fs::metadata(utoc_path).ok()?;
    if meta.len() < 144 || meta.len() > MAX_UTOC_BYTES {
        return None;
    }
    let data = fs::read(utoc_path).ok()?;
    if data.len() < 144 || &data[..16] != UTOC_MAGIC {
        return None;
    }

    let mut cur = 20usize;
    let hdr_sz = read_u32_le(&data, &mut cur)? as usize;
    let entry_cnt = read_u32_le(&data, &mut cur)? as usize;
    let comp_blk_cnt = read_u32_le(&data, &mut cur)? as usize;
    let comp_blk_sz = read_u32_le(&data, &mut cur)? as usize;
    let comp_name_cnt = read_u32_le(&data, &mut cur)? as usize;
    let comp_name_len = read_u32_le(&data, &mut cur)? as usize;
    let comp_block_size = read_u32_le(&data, &mut cur)?;
    let dir_idx_sz = read_u32_le(&data, &mut cur)? as usize;
    let _part_cnt = read_u32_le(&data, &mut cur)?;
    let flags = *data.get(80)?;
    let mut tail_cur = 84usize;
    let seeds_cnt = read_u32_le(&data, &mut tail_cur)? as usize;
    let _part_sz = read_u64_le(&data, &mut tail_cur)?;
    let no_hash_cnt = read_u32_le(&data, &mut tail_cur)? as usize;

    if (flags & FLAG_ENCRYPTED) != 0
        || (flags & FLAG_INDEXED) == 0
        || comp_block_size == 0
        || comp_blk_sz < 12
        || hdr_sz < 100
        || hdr_sz > data.len()
        || dir_idx_sz == 0
    {
        return None;
    }

    let mut pos = hdr_sz;
    pos = pos.checked_add(entry_cnt.checked_mul(12)?)?; // ChunkIds

    let mut offset_lengths = Vec::with_capacity(entry_cnt);
    for _ in 0..entry_cnt {
        let slice = data.get(pos..pos.checked_add(10)?)?;
        let off = read_u40_be(&slice[..5])?;
        let len = read_u40_be(&slice[5..10])?;
        offset_lengths.push((off, len));
        pos += 10;
    }

    pos = pos.checked_add(seeds_cnt.checked_mul(4)?)?;
    pos = pos.checked_add(no_hash_cnt.checked_mul(4)?)?;

    let mut comp_blocks = Vec::with_capacity(comp_blk_cnt);
    for _ in 0..comp_blk_cnt {
        let slice = data.get(pos..pos.checked_add(comp_blk_sz)?)?;
        let offset = read_u40_le(&slice[0..5])?;
        let _compressed_size = read_u24_le(&slice[5..8])?;
        let uncompressed_size = read_u24_le(&slice[8..11])?;
        let method_index = slice[11];
        comp_blocks.push(UtocCompBlock {
            offset,
            uncompressed_size,
            method_index,
        });
        pos += comp_blk_sz;
    }

    pos = pos.checked_add(comp_name_cnt.checked_mul(comp_name_len)?)?;

    if (flags & FLAG_SIGNED) != 0 {
        let hash_sz = read_i32_le(&data, &mut pos)?;
        if hash_sz < 0 {
            return None;
        }
        let skip = (hash_sz as usize)
            .checked_mul(2)?
            .checked_add(comp_blk_cnt.checked_mul(20)?)?;
        pos = pos.checked_add(skip)?;
    }

    let dir_buf = data.get(pos..pos.checked_add(dir_idx_sz)?)?;
    let mut dpos = 0usize;
    let mount_point = read_fstring(dir_buf, &mut dpos)?;
    let dir_cnt = read_u32_le(dir_buf, &mut dpos)? as usize;
    let mut dirs = Vec::with_capacity(dir_cnt);
    for _ in 0..dir_cnt {
        let name_idx = read_u32_le(dir_buf, &mut dpos)?;
        let first_child = read_u32_le(dir_buf, &mut dpos)?;
        let next_sib = read_u32_le(dir_buf, &mut dpos)?;
        let first_file = read_u32_le(dir_buf, &mut dpos)?;
        dirs.push((name_idx, first_child, next_sib, first_file));
    }

    let file_cnt = read_u32_le(dir_buf, &mut dpos)? as usize;
    let mut file_entries = Vec::with_capacity(file_cnt);
    for _ in 0..file_cnt {
        let name_idx = read_u32_le(dir_buf, &mut dpos)?;
        let next_sib = read_u32_le(dir_buf, &mut dpos)?;
        let user_data = read_u32_le(dir_buf, &mut dpos)?;
        file_entries.push((name_idx, next_sib, user_data));
    }

    let str_cnt = read_u32_le(dir_buf, &mut dpos)? as usize;
    let mut strings = Vec::with_capacity(str_cnt);
    for _ in 0..str_cnt {
        strings.push(read_fstring(dir_buf, &mut dpos)?);
    }

    let mut files = Vec::new();
    if !dirs.is_empty() {
        let mut stack: Vec<(usize, String)> = vec![(0, String::new())];
        let mut visited_dirs = HashSet::new();
        while let Some((dir_idx, prefix)) = stack.pop() {
            if !visited_dirs.insert(dir_idx) {
                continue;
            }
            let Some(&(name_idx, first_child, _next_sib, first_file)) = dirs.get(dir_idx) else {
                continue;
            };
            let cur_name = strings
                .get(name_idx as usize)
                .map(String::as_str)
                .unwrap_or("");
            let cur_path = if cur_name.is_empty() {
                prefix
            } else if prefix.is_empty() {
                cur_name.to_string()
            } else {
                format!("{prefix}/{cur_name}")
            };

            let mut fidx = first_file;
            let mut f_guard = 0usize;
            while fidx != u32::MAX && f_guard <= file_entries.len() {
                f_guard += 1;
                let Some(&(fn_idx, f_next, user_data)) = file_entries.get(fidx as usize) else {
                    break;
                };
                if let Some(fname) = strings.get(fn_idx as usize) {
                    let full = if cur_path.is_empty() {
                        fname.clone()
                    } else {
                        format!("{cur_path}/{fname}")
                    };
                    files.push((full, user_data as usize));
                }
                fidx = f_next;
            }

            let mut cidx = first_child;
            let mut c_guard = 0usize;
            while cidx != u32::MAX && c_guard <= dirs.len() {
                c_guard += 1;
                let Some(&(_, _, c_next, _)) = dirs.get(cidx as usize) else {
                    break;
                };
                stack.push((cidx as usize, cur_path.clone()));
                cidx = c_next;
            }
        }
    }

    Some(UtocIndex {
        mount_point,
        comp_block_size,
        offset_lengths,
        comp_blocks,
        files,
    })
}

fn read_utoc_chunk_prefix(
    ucas: &mut fs::File,
    off: u64,
    len: u64,
    comp_block_size: u32,
    comp_blocks: &[UtocCompBlock],
    max_bytes: usize,
) -> Option<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    if comp_block_size == 0 || len == 0 {
        return None;
    }
    let want = (len as usize).min(max_bytes);
    let mut out = Vec::with_capacity(want);
    let cbs = comp_block_size as u64;
    let mut block_idx = (off / cbs) as usize;
    let mut in_blk_off = (off % cbs) as usize;
    let mut rem = want;
    while rem > 0 {
        let blk = comp_blocks.get(block_idx)?;
        if blk.method_index != 0 {
            return None;
        }
        let u_sz = blk.uncompressed_size as usize;
        if in_blk_off >= u_sz {
            return None;
        }
        let take = (u_sz - in_blk_off).min(rem);
        ucas.seek(SeekFrom::Start(blk.offset + in_blk_off as u64))
            .ok()?;
        let start_len = out.len();
        out.resize(start_len + take, 0);
        ucas.read_exact(&mut out[start_len..]).ok()?;
        rem -= take;
        in_blk_off = 0;
        block_idx += 1;
    }
    Some(out)
}

fn parse_zen_package_namemap(chunk: &[u8]) -> Option<Vec<String>> {
    const NAME_BATCH_CITYHASH_VER: u64 = 0xC164_0000;
    if chunk.len() < 72 {
        return None;
    }
    let mut cur = 4usize;
    let hdr_size = read_u32_le(chunk, &mut cur)? as usize;
    if hdr_size < 52 || hdr_size > chunk.len() {
        return None;
    }
    let scan_end = hdr_size.min(chunk.len().saturating_sub(16)).min(4096);
    for start in (48..scan_end).step_by(4) {
        let mut p = start;
        let Some(num_str) = read_u32_le(chunk, &mut p).map(|v| v as usize) else {
            continue;
        };
        let Some(num_bytes) = read_u32_le(chunk, &mut p).map(|v| v as usize) else {
            continue;
        };
        let Some(hash_ver) = read_u64_le(chunk, &mut p) else {
            continue;
        };
        if !(1..=50_000).contains(&num_str)
            || num_bytes == 0
            || num_bytes > hdr_size
            || hash_ver != NAME_BATCH_CITYHASH_VER
        {
            continue;
        }
        let Some(hashes_end) = p.checked_add(num_str.checked_mul(8)?) else {
            continue;
        };
        let Some(headers_end) = hashes_end.checked_add(num_str.checked_mul(2)?) else {
            continue;
        };
        if headers_end > chunk.len() {
            continue;
        }
        let header_bytes = &chunk[hashes_end..headers_end];
        let str_start = headers_end;
        let mut s_pos = str_start;
        let mut names = Vec::with_capacity(num_str);
        let mut ok = true;
        for i in 0..num_str {
            let h = u16::from_be_bytes([header_bytes[i * 2], header_bytes[i * 2 + 1]]);
            let is_utf16 = (h & 0x8000) != 0;
            let char_len = (h & 0x7FFF) as usize;
            if is_utf16 {
                if (s_pos - str_start) % 2 != 0 {
                    s_pos += 1;
                }
                let Some(byte_len) = char_len.checked_mul(2) else {
                    ok = false;
                    break;
                };
                let Some(end) = s_pos.checked_add(byte_len) else {
                    ok = false;
                    break;
                };
                let Some(slice) = chunk.get(s_pos..end) else {
                    ok = false;
                    break;
                };
                let units: Vec<u16> = slice
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                names.push(String::from_utf16_lossy(&units));
                s_pos = end;
            } else {
                let Some(end) = s_pos.checked_add(char_len) else {
                    ok = false;
                    break;
                };
                let Some(slice) = chunk.get(s_pos..end) else {
                    ok = false;
                    break;
                };
                names.push(String::from_utf8_lossy(slice).into_owned());
                s_pos = end;
            }
        }
        if ok && (s_pos - str_start).abs_diff(num_bytes) <= 4 {
            return Some(names);
        }
    }
    None
}

fn map_ue_ekey_name(name: &str) -> Option<(&'static str, Option<&'static str>, u8)> {
    // Returns (ModDeck key token, optional hint_kind, sort group: 0=symbol, 1=F-key, 2=numpad, 3=digit, 4=letter, 5=modifier)
    let mapped = match name {
        "LeftBracket" => ("[", None, 0),
        "RightBracket" => ("]", None, 0),
        "Backslash" => ("\\", None, 0),
        "Slash" => ("/", None, 0),
        "Semicolon" => (";", None, 0),
        "Apostrophe" => ("'", None, 0),
        "Tilde" => ("`", None, 0),
        "Comma" => (",", None, 0),
        "Period" => (".", None, 0),
        "Hyphen" => ("-", None, 0),
        "Equals" => ("=", None, 0),
        "SpaceBar" => ("Space", None, 0),
        "Tab" => ("Tab", None, 0),
        "Enter" => ("Enter", None, 0),
        "Insert" => ("Insert", None, 0),
        "Delete" => ("Delete", None, 0),
        "Home" => ("Home", None, 0),
        "End" => ("End", None, 0),
        "PageUp" => ("PageUp", None, 0),
        "PageDown" => ("PageDown", None, 0),
        "CapsLock" => ("CapsLock", None, 0),
        "BackSpace" => ("Backspace", None, 0),
        "F1" => ("F1", None, 1),
        "F2" => ("F2", None, 1),
        "F3" => ("F3", None, 1),
        "F4" => ("F4", None, 1),
        "F5" => ("F5", None, 1),
        "F6" => ("F6", None, 1),
        "F7" => ("F7", None, 1),
        "F8" => ("F8", None, 1),
        "F9" => ("F9", None, 1),
        "F10" => ("F10", None, 1),
        "F11" => ("F11", None, 1),
        "F12" => ("F12", None, 1),
        "NumPadZero" => ("NumPad0", None, 2),
        "NumPadOne" => ("NumPad1", None, 2),
        "NumPadTwo" => ("NumPad2", None, 2),
        "NumPadThree" => ("NumPad3", None, 2),
        "NumPadFour" => ("NumPad4", None, 2),
        "NumPadFive" => ("NumPad5", None, 2),
        "NumPadSix" => ("NumPad6", None, 2),
        "NumPadSeven" => ("NumPad7", None, 2),
        "NumPadEight" => ("NumPad8", None, 2),
        "NumPadNine" => ("NumPad9", None, 2),
        "Add" => ("Add", None, 2),
        "Subtract" => ("Subtract", None, 2),
        "Multiply" => ("Multiply", None, 2),
        "Divide" => ("Divide", None, 2),
        "Decimal" => ("Decimal", None, 2),
        "Zero" => ("0", None, 3),
        "One" => ("1", None, 3),
        "Two" => ("2", None, 3),
        "Three" => ("3", None, 3),
        "Four" => ("4", None, 3),
        "Five" => ("5", None, 3),
        "Six" => ("6", None, 3),
        "Seven" => ("7", None, 3),
        "Eight" => ("8", None, 3),
        "Nine" => ("9", None, 3),
        "A" => ("A", None, 4),
        "B" => ("B", None, 4),
        "C" => ("C", None, 4),
        "D" => ("D", None, 4),
        "E" => ("E", None, 4),
        "F" => ("F", None, 4),
        "G" => ("G", None, 4),
        "H" => ("H", None, 4),
        "I" => ("I", None, 4),
        "J" => ("J", None, 4),
        "K" => ("K", None, 4),
        "L" => ("L", None, 4),
        "M" => ("M", None, 4),
        "N" => ("N", None, 4),
        "O" => ("O", None, 4),
        "P" => ("P", None, 4),
        "Q" => ("Q", None, 4),
        "R" => ("R", None, 4),
        "S" => ("S", None, 4),
        "T" => ("T", None, 4),
        "U" => ("U", None, 4),
        "V" => ("V", None, 4),
        "W" => ("W", None, 4),
        "X" => ("X", None, 4),
        "Y" => ("Y", None, 4),
        "Z" => ("Z", None, 4),
        "LeftControl" | "RightControl" => ("Ctrl", Some("modifier-hold"), 5),
        "LeftAlt" | "RightAlt" => ("Alt", Some("modifier-hold"), 5),
        "LeftShift" | "RightShift" => ("Shift", Some("modifier-hold"), 5),
        _ => return None,
    };
    Some(mapped)
}

fn is_ue_input_api_name(name: &str) -> bool {
    matches!(
        name,
        "IsInputKeyDown"
            | "WasInputKeyJustPressed"
            | "WasInputKeyJustReleased"
            | "GetInputKeyTimeDown"
            | "GetInputAnalogKeyState"
            | "K2Node_InputKey"
            | "EqualEqual_KeyKey"
    ) || name.starts_with("InpActEvt_")
        || name.contains("IsInputKeyDown")
        || name.contains("WasInputKeyJustPressed")
}

fn decode_text_lossy_bom(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) && bytes.len() >= 2 {
        let mut units = Vec::with_capacity((bytes.len() - 2) / 2);
        for chunk in bytes[2..].chunks_exact(2) {
            units.push(u16::from_le_bytes([chunk[0], chunk[1]]));
        }
        return String::from_utf16_lossy(&units);
    }
    let text = String::from_utf8_lossy(bytes);
    text.strip_prefix('\u{FEFF}').unwrap_or(&text).to_string()
}

fn normalize_spf_key_token(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some((token, _, _)) = map_ue_ekey_name(trimmed) {
        return token.to_string();
    }
    trimmed.to_string()
}

fn classify_spf_hotkey_hint(key_expr: &str, key_type: Option<&str>) -> Option<String> {
    let lower = key_expr.trim().to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "ctrl" | "control" | "alt" | "shift" | "leftcontrol" | "rightcontrol" | "leftalt"
            | "rightalt" | "leftshift" | "rightshift"
    ) {
        return Some("modifier-hold".to_string());
    }
    if lower.contains("lbutton")
        || lower.contains("rbutton")
        || lower.contains("mbutton")
        || lower.contains("mousebutton")
    {
        return Some("mouse".to_string());
    }
    if key_type
        .map(|t| t.trim().eq_ignore_ascii_case("hold"))
        .unwrap_or(false)
    {
        return Some("hold".to_string());
    }
    None
}

fn flush_spf_section(
    out: &mut Vec<ModHotkey>,
    section: &str,
    label: &mut Option<String>,
    modifier: &mut Option<String>,
    key_type: &mut Option<String>,
    keys: &mut Vec<(String, usize)>,
    rel_ini: &str,
) {
    let sec_label = label.take().filter(|s| !s.trim().is_empty());
    let sec_mod = modifier.take().and_then(|m| {
        let t = m.trim().to_string();
        if t.is_empty() || t.eq_ignore_ascii_case("none") {
            None
        } else {
            Some(normalize_spf_key_token(&t))
        }
    });
    let sec_type = key_type.take();
    if section.is_empty() {
        keys.clear();
        return;
    }
    let display_section = sec_label.unwrap_or_else(|| section.to_string());
    for (raw_key, line_num) in keys.drain(..) {
        let norm_key = normalize_spf_key_token(&raw_key);
        if norm_key.is_empty() {
            continue;
        }
        let full_key = match sec_mod.as_deref() {
            Some(m) if !norm_key.contains('+') && !norm_key.eq_ignore_ascii_case(m) => {
                format!("{m}+{norm_key}")
            }
            _ => norm_key,
        };
        let hint_kind = classify_spf_hotkey_hint(&full_key, sec_type.as_deref());
        out.push(ModHotkey {
            section: display_section.clone(),
            key: full_key,
            key_type: Some("spf-ini".to_string()),
            hint_kind,
            source_file: Some(rel_ini.to_string()),
            line: Some(line_num),
        });
    }
}

/// Parses SPF (`Silver Palace Framework`) declarative `mod.ini` files inside a UE Pak mod directory.
/// Returns `(hotkeys, fallback_meta, ini_rel_paths)`.
pub fn parse_spf_mod_ini(mod_path: &Path) -> (Vec<ModHotkey>, Option<AuroraModMeta>, Vec<String>) {
    let mut ini_paths: Vec<PathBuf> = Vec::new();
    for entry in WalkDir::new(mod_path)
        .max_depth(2)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.') && !n.to_ascii_lowercase().starts_with("disabled_"))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if name.eq_ignore_ascii_case("mod.ini") {
                ini_paths.push(entry.path().to_path_buf());
            }
        }
    }
    ini_paths.sort();

    let mut hotkeys = Vec::new();
    let mut author: Option<String> = None;
    let mut version: Option<String> = None;
    let mut rel_files = Vec::new();

    for full in ini_paths.iter().take(8) {
        let Ok(meta) = fs::metadata(full) else {
            continue;
        };
        if meta.len() > 1024 * 1024 {
            continue;
        }
        let Ok(bytes) = fs::read(full) else {
            continue;
        };
        let rel = full
            .strip_prefix(mod_path)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| "mod.ini".to_string());
        rel_files.push(rel.clone());

        let text = decode_text_lossy_bom(&bytes);
        let mut section = String::new();
        let mut sec_label: Option<String> = None;
        let mut sec_mod: Option<String> = None;
        let mut sec_type: Option<String> = None;
        let mut sec_keys: Vec<(String, usize)> = Vec::new();

        for (idx, raw_line) in text.lines().enumerate() {
            let line_num = idx + 1;
            let trimmed = raw_line.trim();
            if trimmed.is_empty() || trimmed.starts_with(';') {
                continue;
            }
            if let Some(after_open) = trimmed.strip_prefix('[') {
                if let Some(end_idx) = after_open.find(']') {
                    flush_spf_section(
                        &mut hotkeys,
                        &section,
                        &mut sec_label,
                        &mut sec_mod,
                        &mut sec_type,
                        &mut sec_keys,
                        &rel,
                    );
                    section = after_open[..end_idx].trim().to_string();
                    continue;
                }
            }
            if section.is_empty() {
                continue;
            }
            let Some((lhs, rhs)) = trimmed.split_once('=') else {
                continue;
            };
            let prop = lhs.trim();
            let val = rhs.split(';').next().unwrap_or("").trim();
            if val.is_empty() {
                continue;
            }
            if section.eq_ignore_ascii_case("Mod") {
                if prop.eq_ignore_ascii_case("author") && author.is_none() {
                    author = Some(val.to_string());
                } else if prop.eq_ignore_ascii_case("version") && version.is_none() {
                    version = Some(val.to_string());
                }
                continue;
            }
            if prop.eq_ignore_ascii_case("label") {
                sec_label = Some(val.to_string());
            } else if prop.eq_ignore_ascii_case("modifier") {
                sec_mod = Some(val.to_string());
            } else if prop.eq_ignore_ascii_case("type") {
                sec_type = Some(val.to_ascii_lowercase());
            } else if prop.eq_ignore_ascii_case("key") || prop.eq_ignore_ascii_case("back") {
                sec_keys.push((val.to_string(), line_num));
            }
        }
        flush_spf_section(
            &mut hotkeys,
            &section,
            &mut sec_label,
            &mut sec_mod,
            &mut sec_type,
            &mut sec_keys,
            &rel,
        );
    }

    let fallback_meta = if author.is_some() || version.is_some() {
        Some(AuroraModMeta {
            version,
            author,
            support_link: None,
        })
    } else {
        None
    };
    (hotkeys, fallback_meta, rel_files)
}

fn extract_hotkeys_from_utoc_index(
    utoc_path: &Path,
    rel_utoc: &str,
    index: &UtocIndex,
    seen: &mut HashSet<(String, String)>,
    results: &mut Vec<(u8, ModHotkey)>,
) {
    const MAX_ASSET_BYTES: u64 = 4 * 1024 * 1024;
    const PREFIX_READ_BYTES: usize = 256 * 1024;

    let ucas_path = utoc_path.with_extension("ucas");
    if !ucas_path.is_file() {
        return;
    }
    let Ok(mut ucas_file) = fs::File::open(&ucas_path) else {
        return;
    };

    for (asset_path, chunk_idx) in &index.files {
        if !asset_path.to_ascii_lowercase().ends_with(".uasset") {
            continue;
        }
        let Some(&(off, len)) = index.offset_lengths.get(*chunk_idx) else {
            continue;
        };
        if len == 0 || len > MAX_ASSET_BYTES {
            continue;
        }
        let Some(chunk) = read_utoc_chunk_prefix(
            &mut ucas_file,
            off,
            len,
            index.comp_block_size,
            &index.comp_blocks,
            PREFIX_READ_BYTES,
        ) else {
            continue;
        };
        let Some(names) = parse_zen_package_namemap(&chunk) else {
            continue;
        };
        if !names.iter().any(|n| is_ue_input_api_name(n)) {
            continue;
        }
        let asset_stem = Path::new(asset_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(asset_path)
            .to_string();
        for n in &names {
            let Some((token, hint_kind, group)) = map_ue_ekey_name(n) else {
                continue;
            };
            let dedup_key = (asset_stem.to_ascii_lowercase(), token.to_ascii_lowercase());
            if seen.insert(dedup_key) {
                results.push((
                    group,
                    ModHotkey {
                        section: asset_stem.clone(),
                        key: token.to_string(),
                        key_type: Some("ue-blueprint".to_string()),
                        hint_kind: hint_kind.map(str::to_string),
                        source_file: Some(rel_utoc.to_string()),
                        line: None,
                    },
                ));
            }
        }
    }
}

/// Offline zero-injection extractor for UE5 IoStore (`.utoc` + `.ucas`) Blueprint hotkeys.
/// Parses unencrypted/uncompressed Zen Package `FNameMap` tables of `.uasset` entries that
/// reference UE input detection APIs, mapping exact `EKeys` names into ModDeck key tokens.
pub fn extract_ue_pak_hotkeys(mod_path: &Path) -> Vec<ModHotkey> {
    const MAX_UTOCS_PER_MOD: usize = 16;

    let mut utoc_paths: Vec<PathBuf> = Vec::new();
    for entry in WalkDir::new(mod_path)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let is_utoc = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("utoc"))
            .unwrap_or(false);
        if is_utoc {
            utoc_paths.push(path.to_path_buf());
            if utoc_paths.len() >= MAX_UTOCS_PER_MOD {
                break;
            }
        }
    }
    utoc_paths.sort();

    let mut results: Vec<(u8, ModHotkey)> = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();

    for utoc_path in utoc_paths {
        let Some(index) = parse_utoc_index(&utoc_path) else {
            continue;
        };
        let rel_utoc = utoc_path
            .strip_prefix(mod_path)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| {
                utoc_path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default()
                    .to_string()
            });
        extract_hotkeys_from_utoc_index(&utoc_path, &rel_utoc, &index, &mut seen, &mut results);
    }

    results.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.section.to_lowercase().cmp(&b.1.section.to_lowercase()))
            .then_with(|| a.1.key.cmp(&b.1.key))
    });
    results.into_iter().map(|(_, hk)| hk).collect()
}

fn read_fstring(buf: &[u8], cursor: &mut usize) -> Option<String> {
    let len = read_i32_le(buf, cursor)?;
    if len == 0 {
        return Some(String::new());
    }
    if len > 0 {
        let byte_len = len as usize;
        if byte_len > 65_536 {
            return None;
        }
        let end = cursor.checked_add(byte_len)?;
        let slice = buf.get(*cursor..end)?;
        *cursor = end;
        let trimmed = slice.strip_suffix(&[0]).unwrap_or(slice);
        return std::str::from_utf8(trimmed).ok().map(str::to_string);
    }
    let char_len = len.checked_neg()? as usize;
    if char_len > 32_768 {
        return None;
    }
    let byte_len = char_len.checked_mul(2)?;
    let end = cursor.checked_add(byte_len)?;
    let slice = buf.get(*cursor..end)?;
    *cursor = end;
    let units: Vec<u16> = slice
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .collect();
    let trimmed = units.strip_suffix(&[0]).unwrap_or(&units);
    String::from_utf16(trimmed).ok()
}

fn normalize_ue_asset_path(mount_point: &str, rel_path: &str) -> String {
    let mut mp = mount_point.replace('\\', "/");
    while mp.starts_with("../") {
        mp = mp[3..].to_string();
    }
    let mp = mp.trim_matches('/');
    let rel = rel_path.replace('\\', "/");
    let rel = rel.trim_start_matches('/');
    if mp.is_empty() {
        rel.to_string()
    } else if rel.is_empty() {
        mp.to_string()
    } else {
        format!("{mp}/{rel}")
    }
}

/// Pure-Rust read-only inspector for classic unencrypted UE `.pak` (v3-v9) entry tables.
fn inspect_unencrypted_pak_entries(pak_path: &Path) -> PakIndexInspection {
    use std::io::{Read, Seek, SeekFrom};
    const UE_PAK_MAGIC: [u8; 4] = [0xE1, 0x12, 0x6F, 0x5A];
    const MAX_TAIL_BYTES: u64 = 512;
    const MAX_INDEX_BYTES: u64 = 16 * 1024 * 1024;
    const MAX_ENTRIES: u32 = 50_000;
    const MAX_COLLECTED: usize = 4_000;

    let Ok(mut file) = fs::File::open(pak_path) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let Ok(meta) = file.metadata() else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let file_len = meta.len();
    if file_len < 44 {
        return PakIndexInspection::UnsupportedOrStub;
    }

    let read_len = file_len.min(MAX_TAIL_BYTES);
    let mut tail = vec![0u8; read_len as usize];
    if file.seek(SeekFrom::Start(file_len - read_len)).is_err()
        || file.read_exact(&mut tail).is_err()
    {
        return PakIndexInspection::UnsupportedOrStub;
    }

    let Some(magic_pos) = tail
        .windows(4)
        .rposition(|w| w == UE_PAK_MAGIC)
    else {
        return PakIndexInspection::UnsupportedOrStub;
    };

    let Some(version_bytes) = tail.get(magic_pos + 4..magic_pos + 8) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let version = u32::from_le_bytes(version_bytes.try_into().unwrap());
    if version < 3 {
        return PakIndexInspection::UnsupportedOrStub;
    }
    // Check bEncryptedIndex byte immediately before magic (v4+)
    if version >= 4 && magic_pos >= 1 && tail[magic_pos - 1] != 0 {
        return PakIndexInspection::Encrypted;
    }
    let Some(off_bytes) = tail.get(magic_pos + 8..magic_pos + 16) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let Some(sz_bytes) = tail.get(magic_pos + 16..magic_pos + 24) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let index_offset = u64::from_le_bytes(off_bytes.try_into().unwrap());
    let index_size = u64::from_le_bytes(sz_bytes.try_into().unwrap());
    if version >= 10 {
        // PathHashIndex format (UE4.26+/UE5) — safely fall back to Layer 1 metadata audit
        return PakIndexInspection::UnsupportedOrStub;
    }
    if index_size == 0
        || index_size > MAX_INDEX_BYTES
        || index_offset.saturating_add(index_size) > file_len
    {
        return PakIndexInspection::UnsupportedOrStub;
    }

    let mut index_buf = vec![0u8; index_size as usize];
    if file.seek(SeekFrom::Start(index_offset)).is_err()
        || file.read_exact(&mut index_buf).is_err()
    {
        return PakIndexInspection::UnsupportedOrStub;
    }

    let mut cursor = 0usize;
    let Some(mount_point) = read_fstring(&index_buf, &mut cursor) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    let Some(entry_count) = read_u32_le(&index_buf, &mut cursor) else {
        return PakIndexInspection::UnsupportedOrStub;
    };
    if entry_count > MAX_ENTRIES {
        return PakIndexInspection::UnsupportedOrStub;
    }

    let mut assets = Vec::new();
    for _ in 0..entry_count {
        let Some(rel_name) = read_fstring(&index_buf, &mut cursor) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        // FPakEntry: Offset(8) + Size(8) + UncompressedSize(8) + CompressionMethod(4) + Hash(20)
        let Some(_offset) = read_u64_le(&index_buf, &mut cursor) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        let Some(_size) = read_u64_le(&index_buf, &mut cursor) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        let Some(_uncomp_size) = read_u64_le(&index_buf, &mut cursor) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        let Some(comp_method) = read_u32_le(&index_buf, &mut cursor) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        let Some(hash_end) = cursor.checked_add(20) else {
            return PakIndexInspection::UnsupportedOrStub;
        };
        if hash_end > index_buf.len() {
            return PakIndexInspection::UnsupportedOrStub;
        }
        cursor = hash_end;

        if version >= 3 {
            if comp_method != 0 {
                let Some(block_count) = read_u32_le(&index_buf, &mut cursor) else {
                    return PakIndexInspection::UnsupportedOrStub;
                };
                let Some(skip) = (block_count as usize).checked_mul(16) else {
                    return PakIndexInspection::UnsupportedOrStub;
                };
                let Some(end) = cursor.checked_add(skip) else {
                    return PakIndexInspection::UnsupportedOrStub;
                };
                if end > index_buf.len() {
                    return PakIndexInspection::UnsupportedOrStub;
                }
                cursor = end;
            }
            // Flags(1) + CompressionBlockSize(4)
            let Some(tail_end) = cursor.checked_add(5) else {
                return PakIndexInspection::UnsupportedOrStub;
            };
            if tail_end > index_buf.len() {
                return PakIndexInspection::UnsupportedOrStub;
            }
            cursor = tail_end;
        }

        let norm = normalize_ue_asset_path(&mount_point, &rel_name);
        if !norm.is_empty() && assets.len() < MAX_COLLECTED {
            assets.push(norm);
        }
    }

    PakIndexInspection::Unencrypted(assets)
}

fn extract_nonzero_pakchunk(file_name: &str) -> Option<u64> {
    let lower = file_name.to_ascii_lowercase();
    let idx = lower.find("pakchunk")?;
    let rest = &lower[idx + "pakchunk".len()..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    let num: u64 = digits.parse().ok()?;
    if num == 0 {
        None
    } else {
        Some(num)
    }
}

#[derive(Debug, Clone, Default)]
pub struct UePluginAuditContext {
    pub win64_dir: Option<PathBuf>,
    pub aurora_addons: HashMap<String, bool>,
    pub aurora_custom_addons: Vec<String>,
    pub aurora_custom_addons_toggled: bool,
    pub aurora_injected_plugins: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
struct SpfRuntimeConfig {
    disable_camera_fade: bool,
    hide_uid: bool,
}

impl Default for SpfRuntimeConfig {
    fn default() -> Self {
        Self {
            disable_camera_fade: true,
            hide_uid: true,
        }
    }
}

fn parse_ini_bool(raw: &str) -> Option<bool> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" | "on" => Some(true),
        "false" | "0" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn parse_spf_runtime_ini(path: &Path) -> Option<SpfRuntimeConfig> {
    const MAX_SPF_INI_BYTES: u64 = 512 * 1024;
    let meta = fs::metadata(path).ok()?;
    if meta.len() > MAX_SPF_INI_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let text = decode_text_lossy_bom(&bytes);
    let mut cfg = SpfRuntimeConfig::default();
    let mut section = String::new();
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if let Some(after_open) = trimmed.strip_prefix('[') {
            if let Some(end_idx) = after_open.find(']') {
                section = after_open[..end_idx].trim().to_ascii_lowercase();
                continue;
            }
        }
        if !section.is_empty() && section != "runtime" {
            continue;
        }
        let clean = trimmed
            .split(';')
            .next()
            .unwrap_or("")
            .split('#')
            .next()
            .unwrap_or("")
            .trim();
        let Some((lhs, rhs)) = clean.split_once('=') else {
            continue;
        };
        let key = lhs.trim().to_ascii_lowercase();
        let Some(val) = parse_ini_bool(rhs) else {
            continue;
        };
        match key.as_str() {
            "disable_camera_fade" => cfg.disable_camera_fade = val,
            "hide_uid" => cfg.hide_uid = val,
            _ => {}
        }
    }
    Some(cfg)
}

fn path_basename_lower(raw: &str) -> String {
    raw.rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw)
        .trim()
        .to_ascii_lowercase()
}

fn is_spf_plugin_name(raw: &str) -> bool {
    let name = path_basename_lower(raw);
    name == "spf.asi" || name == "spf.dll"
}

fn dir_contains_spf_plugin(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        if !entry.path().is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if is_spf_plugin_name(name) {
                return true;
            }
        }
    }
    false
}

fn find_spf_ini(mods_path: &Path, win64_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = vec![mods_path.join("_SPF").join("spf.ini")];
    if let Some(parent) = mods_path.parent() {
        candidates.push(parent.join("_SPF").join("spf.ini"));
    }
    if let Some(w64) = win64_dir {
        candidates.push(w64.join("Plugins").join("SPF").join("spf.ini"));
        candidates.push(w64.join("SPF").join("spf.ini"));
        candidates.push(w64.join("spf.ini"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn classify_functional_buckets(name: &str, is_native_dll_or_asi: bool) -> Vec<&'static str> {
    const ANTI_DITHER_KWS: &[&str] = &[
        "censor",
        "csn_rem",
        "dither",
        "nofade",
        "no_fade",
        "camera_fade",
        "camerafade",
        "greendamn",
        "反虚化",
        "去虚化",
        "去除虚化",
        "取消虚化",
        "虚化",
    ];
    const HIDE_UID_KWS: &[&str] = &[
        "uid_rem",
        "hide_uid",
        "hideuid",
        "nouid",
        "no_uid",
        "remove_uid",
        "removeuid",
        "watermark",
        "隐藏uid",
        "去uid",
        "隐藏水印",
        "去水印",
    ];
    const RESHADE_KWS: &[&str] = &["reshade", "rshd"];
    const UPSCALER_KWS: &[&str] = &["optiscaler", "optsc", "dlssg_to_fsr3"];

    let lower = name.to_ascii_lowercase();
    let mut matched = Vec::new();
    if ANTI_DITHER_KWS.iter().any(|kw| lower.contains(kw)) {
        matched.push("anti-dithering");
    }
    if HIDE_UID_KWS.iter().any(|kw| lower.contains(kw)) {
        matched.push("hide-uid");
    }
    if is_native_dll_or_asi {
        if RESHADE_KWS.iter().any(|kw| lower.contains(kw)) || lower == "dxgi.dll" {
            matched.push("reshade");
        }
        if UPSCALER_KWS.iter().any(|kw| lower.contains(kw)) {
            matched.push("upscaler");
        }
    }
    matched
}

/// Audits enabled UE Pak / Aurora mods for filename collisions, chunk collisions,
/// missing IoStore companions, legacy `.pak.llc` files, multi-mod category overrides,
/// unencrypted `.pak`/`.utoc` overlapping asset paths, and Win64 environment conflicts.
#[cfg(test)]
pub fn audit_ue_pak_conflicts(
    game_id: &str,
    mods_path: &Path,
    ignored_mod_dirs: &[String],
    environment: Option<EnvironmentCheck>,
    is_en: bool,
) -> GameConflictAuditReport {
    audit_ue_pak_conflicts_with_context(
        game_id,
        mods_path,
        ignored_mod_dirs,
        environment,
        &UePluginAuditContext::default(),
        is_en,
    )
}

pub fn audit_ue_pak_conflicts_with_context(
    game_id: &str,
    mods_path: &Path,
    ignored_mod_dirs: &[String],
    environment: Option<EnvironmentCheck>,
    plugin_ctx: &UePluginAuditContext,
    is_en: bool,
) -> GameConflictAuditReport {
    #[derive(Clone)]
    struct EnabledUeMod {
        character_folder: String,
        folder_name: String,
        mod_dir: PathBuf,
        live_paks: Vec<(String, PathBuf)>,
        missing_companions: bool,
        legacy_llc_files: Vec<String>,
    }

    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut report = GameConflictAuditReport {
        game_id: game_id.to_string(),
        mods_path: mods_path.to_string_lossy().to_string(),
        scanned_at: now_secs,
        scanned_mods: 0,
        scanned_ini_files: 0,
        environment: environment.clone(),
        items: Vec::new(),
        summary: ConflictAuditSummary::default(),
    };

    if !mods_path.is_dir() {
        return report;
    }

    let base = resolve_character_base(mods_path);
    let mut enabled_mods: Vec<EnabledUeMod> = Vec::new();
    let mut legacy_llc_hits: Vec<(String, String, String)> = Vec::new();
    let mut total_live_paks = 0usize;

    let collect_mod_info = |char_folder: &str, mod_folder: &str, mod_path: &Path| -> Option<EnabledUeMod> {
        let mut live_paks = Vec::new();
        let mut legacy_llc_files = Vec::new();
        let mut has_any_pak = false;

        for entry in WalkDir::new(mod_path)
            .max_depth(4)
            .into_iter()
            .filter_entry(|e| {
                e.depth() == 0
                    || e.file_name()
                        .to_str()
                        .map(|n| !n.starts_with('.'))
                        .unwrap_or(false)
            })
            .flatten()
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let Some(fname) = entry.file_name().to_str() else {
                continue;
            };
            let rel = entry
                .path()
                .strip_prefix(mod_path)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| fname.to_string());
            if is_bypassed_pak(fname) {
                has_any_pak = true;
                legacy_llc_files.push(rel);
            } else if is_live_pak(fname) {
                has_any_pak = true;
                live_paks.push((rel, entry.path().to_path_buf()));
            } else if is_disabled_pak(fname) {
                has_any_pak = true;
            }
        }

        if !has_any_pak {
            return None;
        }
        if !legacy_llc_files.is_empty() {
            return Some(EnabledUeMod {
                character_folder: char_folder.to_string(),
                folder_name: mod_folder.to_string(),
                mod_dir: mod_path.to_path_buf(),
                live_paks,
                missing_companions: false,
                legacy_llc_files,
            });
        }
        if live_paks.is_empty() {
            return None;
        }
        let (_, missing_companions) = inspect_ue_pak_files(mod_path);
        Some(EnabledUeMod {
            character_folder: char_folder.to_string(),
            folder_name: mod_folder.to_string(),
            mod_dir: mod_path.to_path_buf(),
            live_paks,
            missing_companions,
            legacy_llc_files: Vec::new(),
        })
    };

    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let dir_path = entry.path();
            if !dir_path.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if is_legacy_container(&name) || is_ignored_sandbox_dir(&name, ignored_mod_dirs) {
                continue;
            }
            if dir_has_direct_pak_files(&dir_path) {
                if let Some(m) = collect_mod_info(VIRTUAL_UNCATEGORIZED_FOLDER, &name, &dir_path) {
                    for llc in &m.legacy_llc_files {
                        legacy_llc_hits.push((m.character_folder.clone(), m.folder_name.clone(), llc.clone()));
                    }
                    if !m.live_paks.is_empty() {
                        total_live_paks += m.live_paks.len();
                        enabled_mods.push(m);
                    }
                }
                continue;
            }
            if let Ok(children) = fs::read_dir(&dir_path) {
                for child in children.flatten() {
                    let mod_path = child.path();
                    if !mod_path.is_dir() {
                        continue;
                    }
                    let Some(mod_name) = child.file_name().to_str().map(str::to_string) else {
                        continue;
                    };
                    if mod_name.starts_with('.') {
                        continue;
                    }
                    if let Some(m) = collect_mod_info(&name, &mod_name, &mod_path) {
                        for llc in &m.legacy_llc_files {
                            legacy_llc_hits.push((m.character_folder.clone(), m.folder_name.clone(), llc.clone()));
                        }
                        if !m.live_paks.is_empty() {
                            total_live_paks += m.live_paks.len();
                            enabled_mods.push(m);
                        }
                    }
                }
            }
        }
    }

    report.scanned_mods = enabled_mods.len();
    report.scanned_ini_files = total_live_paks;

    let mut items: Vec<GameConflictAuditItem> = Vec::new();
    let mut seq = 0usize;
    let mut next_id = |prefix: &str| {
        seq += 1;
        format!("ue-{prefix}-{seq}")
    };

    // Track exact filename collision pairs so lower-severity rules don't duplicate noise.
    let mut exact_collision_pairs: HashSet<(String, String)> = HashSet::new();
    let mod_key = |m: &EnabledUeMod| format!("{}/{}", m.character_folder, m.folder_name);

    // 1. Exact duplicate live `.pak` filename collision
    let mut by_filename: HashMap<String, Vec<(usize, String)>> = HashMap::new();
    for (idx, m) in enabled_mods.iter().enumerate() {
        for (rel, _) in &m.live_paks {
            if let Some(fname) = Path::new(rel).file_name().and_then(|s| s.to_str()) {
                by_filename
                    .entry(fname.to_ascii_lowercase())
                    .or_default()
                    .push((idx, rel.clone()));
            }
        }
    }
    let mut by_filename_keys: Vec<String> = by_filename.keys().cloned().collect();
    by_filename_keys.sort();
    for fname_lower in by_filename_keys {
        let entries = &by_filename[&fname_lower];
        let distinct_mods: HashSet<usize> = entries.iter().map(|(i, _)| *i).collect();
        if distinct_mods.len() < 2 {
            continue;
        }
        let mut mod_indices: Vec<usize> = distinct_mods.into_iter().collect();
        mod_indices.sort();
        for i in 0..mod_indices.len() {
            for j in (i + 1)..mod_indices.len() {
                let a = mod_key(&enabled_mods[mod_indices[i]]);
                let b = mod_key(&enabled_mods[mod_indices[j]]);
                let pair = if a < b { (a, b) } else { (b, a) };
                exact_collision_pairs.insert(pair);
            }
        }
        let chars: HashSet<&str> = mod_indices
            .iter()
            .map(|&i| enabled_mods[i].character_folder.as_str())
            .collect();
        let scope = if chars.len() == 1 && !chars.contains(VIRTUAL_UNCATEGORIZED_FOLDER) {
            "intra"
        } else {
            "cross"
        };
        let display_name = entries
            .first()
            .and_then(|(_, rel)| Path::new(rel).file_name().and_then(|s| s.to_str()))
            .unwrap_or(&fname_lower)
            .to_string();
        let locations: Vec<ConflictAuditModLocation> = entries
            .iter()
            .map(|(i, rel)| {
                let m = &enabled_mods[*i];
                ConflictAuditModLocation {
                    character_folder: m.character_folder.clone(),
                    folder_name: m.folder_name.clone(),
                    name: m.folder_name.clone(),
                    file: rel.clone(),
                    line: 0,
                    section: None,
                    snippet: None,
                    unguarded: None,
                }
            })
            .collect();
        items.push(GameConflictAuditItem {
            id: next_id("pakname"),
            severity: "high".to_string(),
            category: "pak-filename-collision".to_string(),
            scope: Some(scope.to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("Duplicate .pak filename across {} enabled mods: {display_name}", mod_indices.len())
            } else {
                format!("{} 个已启用 Mod 存在同名 .pak 文件：{display_name}", mod_indices.len())
            },
            detail: Some(if is_en {
                "Aurora / UE cannot safely load two identical .pak filenames; disable or remove the duplicate copy.".to_string()
            } else {
                "Aurora / UE 会发生同名包覆盖冲突，请禁用或移除重复副本。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 2. Non-zero `pakchunk<N>` collision
    let mut by_chunk: HashMap<u64, Vec<(usize, String)>> = HashMap::new();
    for (idx, m) in enabled_mods.iter().enumerate() {
        for (rel, _) in &m.live_paks {
            if let Some(fname) = Path::new(rel).file_name().and_then(|s| s.to_str()) {
                if let Some(chunk) = extract_nonzero_pakchunk(fname) {
                    by_chunk.entry(chunk).or_default().push((idx, rel.clone()));
                }
            }
        }
    }
    let mut chunk_keys: Vec<u64> = by_chunk.keys().copied().collect();
    chunk_keys.sort();
    for chunk in chunk_keys {
        let entries = &by_chunk[&chunk];
        let mut mod_indices: Vec<usize> = entries
            .iter()
            .map(|(i, _)| *i)
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        mod_indices.sort();
        if mod_indices.len() < 2 {
            continue;
        }
        let all_already_exact = (0..mod_indices.len()).all(|i| {
            ((i + 1)..mod_indices.len()).all(|j| {
                let a = mod_key(&enabled_mods[mod_indices[i]]);
                let b = mod_key(&enabled_mods[mod_indices[j]]);
                exact_collision_pairs.contains(&if a < b { (a, b) } else { (b, a) })
            })
        });
        if all_already_exact {
            continue;
        }
        let chars: HashSet<&str> = mod_indices
            .iter()
            .map(|&i| enabled_mods[i].character_folder.as_str())
            .collect();
        let scope = if chars.len() == 1 && !chars.contains(VIRTUAL_UNCATEGORIZED_FOLDER) {
            "intra"
        } else {
            "cross"
        };
        let locations: Vec<ConflictAuditModLocation> = entries
            .iter()
            .map(|(i, rel)| {
                let m = &enabled_mods[*i];
                ConflictAuditModLocation {
                    character_folder: m.character_folder.clone(),
                    folder_name: m.folder_name.clone(),
                    name: m.folder_name.clone(),
                    file: rel.clone(),
                    line: 0,
                    section: None,
                    snippet: None,
                    unguarded: None,
                }
            })
            .collect();
        items.push(GameConflictAuditItem {
            id: next_id("pakchunk"),
            severity: "warning".to_string(),
            category: "pak-chunk-collision".to_string(),
            scope: Some(scope.to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("Shared pakchunk{chunk} ID across {} enabled mods", mod_indices.len())
            } else {
                format!("{} 个已启用 Mod 共用了相同的 pakchunk{chunk} 编号", mod_indices.len())
            },
            detail: Some(if is_en {
                "Matching non-zero pakchunk IDs may conflict during UE IoStore mounting.".to_string()
            } else {
                "相同的非零 pakchunk 编号在 UE 挂载时可能产生容器冲突或静默覆盖。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 3. Incomplete IoStore trio
    for m in &enabled_mods {
        if !m.missing_companions {
            continue;
        }
        let locations: Vec<ConflictAuditModLocation> = m
            .live_paks
            .iter()
            .map(|(rel, _)| ConflictAuditModLocation {
                character_folder: m.character_folder.clone(),
                folder_name: m.folder_name.clone(),
                name: m.folder_name.clone(),
                file: rel.clone(),
                line: 0,
                section: None,
                snippet: None,
                unguarded: None,
            })
            .collect();
        items.push(GameConflictAuditItem {
            id: next_id("missing-trio"),
            severity: "high".to_string(),
            category: "pak-missing-companions".to_string(),
            scope: Some("intra".to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("Incomplete IoStore package: {} (missing .ucas/.utoc)", m.folder_name)
            } else {
                format!("残缺的 IoStore 包：{}（缺少 .ucas / .utoc）", m.folder_name)
            },
            detail: Some(if is_en {
                "Small anchor .pak files require matching .ucas and .utoc companion files to load properly.".to_string()
            } else {
                "小体积锚点 .pak 必须搭配同名 .ucas 与 .utoc 文件才能正常加载。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 4. Legacy `.pak.llc` files
    if !legacy_llc_hits.is_empty() {
        let locations: Vec<ConflictAuditModLocation> = legacy_llc_hits
            .iter()
            .map(|(ch, folder, rel)| ConflictAuditModLocation {
                character_folder: ch.clone(),
                folder_name: folder.clone(),
                name: folder.clone(),
                file: rel.clone(),
                line: 0,
                section: None,
                snippet: None,
                unguarded: None,
            })
            .collect();
        let llc_chars: HashSet<&str> = legacy_llc_hits.iter().map(|(ch, _, _)| ch.as_str()).collect();
        let llc_scope = if llc_chars.len() == 1 && !llc_chars.contains(VIRTUAL_UNCATEGORIZED_FOLDER) {
            "intra"
        } else {
            "cross"
        };
        items.push(GameConflictAuditItem {
            id: next_id("llc"),
            severity: "warning".to_string(),
            category: "pak-legacy-llc".to_string(),
            scope: Some(llc_scope.to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("Found {} leftover .pak.llc file(s)", legacy_llc_hits.len())
            } else {
                format!("检测到 {} 个残留的 .pak.llc 旁路后缀文件", legacy_llc_hits.len())
            },
            detail: Some(if is_en {
                "Clean up or rename .pak.llc files to .pak/.pak.disabled to keep Aurora and ModDeck states consistent.".to_string()
            } else {
                "建议清理或改回 .pak / .pak.disabled，避免 Aurora 与 ModDeck 启用状态不一致。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 5. Layer 2: Unencrypted `.pak` & enabled UE5 IoStore `.utoc` overlapping asset path collision
    // (consolidated per mod group; only live `.pak` files are inspected, never `.pak.disabled`).
    // Parse SPF `mod.ini` once per mod, and reuse each parsed `UtocIndex` for single-pass hotkey extraction.
    let spf_hotkeys_by_mod: Vec<Vec<ModHotkey>> = enabled_mods
        .iter()
        .map(|m| parse_spf_mod_ini(&m.mod_dir).0)
        .collect();
    let mut utoc_hotkeys_by_mod: Vec<Vec<(u8, ModHotkey)>> =
        vec![Vec::new(); enabled_mods.len()];
    let mut utoc_hotkey_seen_by_mod: Vec<HashSet<(String, String)>> =
        vec![HashSet::new(); enabled_mods.len()];
    let mut strong_collision_pairs: HashSet<(String, String)> = exact_collision_pairs.clone();
    let mut asset_owners: HashMap<String, (String, Vec<(usize, String)>)> = HashMap::new();
    for (idx, m) in enabled_mods.iter().enumerate() {
        for (rel, abs_path) in &m.live_paks {
            if let PakIndexInspection::Unencrypted(assets) = inspect_unencrypted_pak_entries(abs_path) {
                for asset_path in assets {
                    let key = asset_path.to_ascii_lowercase();
                    let entry = asset_owners
                        .entry(key)
                        .or_insert_with(|| (asset_path, Vec::new()));
                    if !entry.1.iter().any(|(other_idx, _)| *other_idx == idx) {
                        entry.1.push((idx, rel.clone()));
                    }
                }
            }
            let utoc_path = abs_path.with_extension("utoc");
            if utoc_path.is_file() {
                if let Some(index) = parse_utoc_index(&utoc_path) {
                    if spf_hotkeys_by_mod[idx].is_empty() {
                        let rel_utoc = utoc_path
                            .strip_prefix(&m.mod_dir)
                            .map(|p| p.to_string_lossy().replace('\\', "/"))
                            .unwrap_or_else(|_| {
                                utoc_path
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or_default()
                                    .to_string()
                            });
                        extract_hotkeys_from_utoc_index(
                            &utoc_path,
                            &rel_utoc,
                            &index,
                            &mut utoc_hotkey_seen_by_mod[idx],
                            &mut utoc_hotkeys_by_mod[idx],
                        );
                    }
                    for (asset_rel, _chunk_idx) in index.files {
                        let lower = asset_rel.to_ascii_lowercase();
                        if !lower.ends_with(".uasset") && !lower.ends_with(".umap") {
                            continue;
                        }
                        let norm = normalize_ue_asset_path(&index.mount_point, &asset_rel);
                        if norm.is_empty() {
                            continue;
                        }
                        let key = norm.to_ascii_lowercase();
                        let entry = asset_owners
                            .entry(key)
                            .or_insert_with(|| (norm, Vec::new()));
                        if !entry.1.iter().any(|(other_idx, _)| *other_idx == idx) {
                            entry.1.push((idx, rel.clone()));
                        }
                    }
                }
            }
        }
    }
    let mut grouped_asset_conflicts: HashMap<Vec<usize>, Vec<String>> = HashMap::new();
    for (_key, (display_path, owners)) in asset_owners {
        if owners.len() < 2 {
            continue;
        }
        let mut indices: Vec<usize> = owners.iter().map(|(i, _)| *i).collect();
        indices.sort();
        let all_already_exact = (0..indices.len()).all(|i| {
            ((i + 1)..indices.len()).all(|j| {
                let a = mod_key(&enabled_mods[indices[i]]);
                let b = mod_key(&enabled_mods[indices[j]]);
                exact_collision_pairs.contains(&if a < b { (a, b) } else { (b, a) })
            })
        });
        if all_already_exact {
            continue;
        }
        grouped_asset_conflicts
            .entry(indices)
            .or_default()
            .push(display_path);
    }
    let mut asset_group_keys: Vec<Vec<usize>> = grouped_asset_conflicts.keys().cloned().collect();
    asset_group_keys.sort();
    for indices in asset_group_keys {
        let Some(paths) = grouped_asset_conflicts.get_mut(&indices) else {
            continue;
        };
        paths.sort();
        for i in 0..indices.len() {
            for j in (i + 1)..indices.len() {
                let a = mod_key(&enabled_mods[indices[i]]);
                let b = mod_key(&enabled_mods[indices[j]]);
                strong_collision_pairs.insert(if a < b { (a, b) } else { (b, a) });
            }
        }
        let sample = paths.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
        let chars: HashSet<&str> = indices
            .iter()
            .map(|&i| enabled_mods[i].character_folder.as_str())
            .collect();
        let scope = if chars.len() == 1 && !chars.contains(VIRTUAL_UNCATEGORIZED_FOLDER) {
            "intra"
        } else {
            "cross"
        };
        let locations: Vec<ConflictAuditModLocation> = indices
            .iter()
            .map(|&i| {
                let m = &enabled_mods[i];
                let first_rel = m.live_paks.first().map(|(r, _)| r.clone()).unwrap_or_default();
                ConflictAuditModLocation {
                    character_folder: m.character_folder.clone(),
                    folder_name: m.folder_name.clone(),
                    name: m.folder_name.clone(),
                    file: first_rel,
                    line: 0,
                    section: None,
                    snippet: None,
                    unguarded: None,
                }
            })
            .collect();
        items.push(GameConflictAuditItem {
            id: next_id("asset"),
            severity: "high".to_string(),
            category: "pak-asset-collision".to_string(),
            scope: Some(scope.to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!(
                    "{} overlapping UE asset path(s) across {} mods",
                    paths.len(),
                    indices.len()
                )
            } else {
                format!(
                    "{} 个 Mod 存在 {} 处重叠的 UE 资产路径覆盖",
                    indices.len(),
                    paths.len()
                )
            },
            detail: Some(if is_en {
                format!("Examples: {sample}")
            } else {
                format!("示例路径：{sample}")
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 6. Intra-category multiple active UE Pak mods (for non-virtual character categories)
    let mut by_char: HashMap<String, Vec<usize>> = HashMap::new();
    for (idx, m) in enabled_mods.iter().enumerate() {
        if m.character_folder == VIRTUAL_UNCATEGORIZED_FOLDER {
            continue;
        }
        if crate::roster::infer_character_kind(game_id, &m.character_folder, None, None) == "utility" {
            continue;
        }
        by_char.entry(m.character_folder.clone()).or_default().push(idx);
    }
    let mut char_keys: Vec<String> = by_char.keys().cloned().collect();
    char_keys.sort();
    for char_folder in char_keys {
        let indices = &by_char[&char_folder];
        if indices.len() < 2 {
            continue;
        }
        let all_already_strong = (0..indices.len()).all(|i| {
            ((i + 1)..indices.len()).all(|j| {
                let a = mod_key(&enabled_mods[indices[i]]);
                let b = mod_key(&enabled_mods[indices[j]]);
                strong_collision_pairs.contains(&if a < b { (a, b) } else { (b, a) })
            })
        });
        if all_already_strong {
            continue;
        }
        let locations: Vec<ConflictAuditModLocation> = indices
            .iter()
            .map(|&i| {
                let m = &enabled_mods[i];
                let first_rel = m.live_paks.first().map(|(r, _)| r.clone()).unwrap_or_default();
                ConflictAuditModLocation {
                    character_folder: m.character_folder.clone(),
                    folder_name: m.folder_name.clone(),
                    name: m.folder_name.clone(),
                    file: first_rel,
                    line: 0,
                    section: None,
                    snippet: None,
                    unguarded: None,
                }
            })
            .collect();
        items.push(GameConflictAuditItem {
            id: next_id("catmulti"),
            severity: "warning".to_string(),
            category: "pak-category-multi".to_string(),
            scope: Some("intra".to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("{} active UE Pak mods enabled under {char_folder}", indices.len())
            } else {
                format!("「{char_folder}」下同时启用了 {} 个 UE Pak Mod", indices.len())
            },
            detail: Some(if is_en {
                "Multiple active packs for the same character may silently overwrite each other's assets depending on load order.".to_string()
            } else {
                "同一角色启用多个 Pak 可能会按加载顺序静默覆盖贴图或模型资产，建议确认是否需要同时开启。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 7. Exact SPF.asi vs Aurora addon overlap check (anti-dithering & hide-uid)
    let resolve_aurora_addon = |key: &str| -> bool {
        if let Some(&val) = plugin_ctx.aurora_addons.get(key) {
            return val;
        }
        if let Some(env) = &environment {
            if let Some(a) = env.aurora_addons.iter().find(|a| a.key == key) {
                return a.enabled;
            }
        }
        false
    };
    let aurora_csn_rem = resolve_aurora_addon("csn_rem");
    let aurora_uid_rem = resolve_aurora_addon("uid_rem");
    let aurora_rshd = resolve_aurora_addon("rshd");
    let aurora_optsc = resolve_aurora_addon("optsc");

    let spf_via_aurora = (plugin_ctx.aurora_custom_addons_toggled
        && plugin_ctx
            .aurora_custom_addons
            .iter()
            .any(|s| is_spf_plugin_name(s)))
        || plugin_ctx
            .aurora_injected_plugins
            .iter()
            .any(|s| is_spf_plugin_name(s));
    let spf_via_win64 = plugin_ctx
        .win64_dir
        .as_deref()
        .map(|w64| {
            dir_contains_spf_plugin(w64)
                || dir_contains_spf_plugin(&w64.join("Plugins"))
                || dir_contains_spf_plugin(&w64.join("scripts"))
        })
        .unwrap_or(false);
    let spf_active = spf_via_aurora || spf_via_win64;

    if spf_active {
        let spf_ini_path = find_spf_ini(mods_path, plugin_ctx.win64_dir.as_deref());
        let spf_cfg = spf_ini_path
            .as_deref()
            .and_then(parse_spf_runtime_ini)
            .unwrap_or_default();
        if spf_cfg.disable_camera_fade && aurora_csn_rem {
            items.push(GameConflictAuditItem {
                id: next_id("spf-dither"),
                severity: "warning".to_string(),
                category: "ue-plugin-overlap".to_string(),
                scope: Some("env".to_string()),
                hotkey: None,
                register: None,
                message: if is_en {
                    "Duplicate anti-dithering active: SPF.asi and Aurora (Censorship Remover)".to_string()
                } else {
                    "反虚化功能重复启用：SPF.asi 与 Aurora（反虚化）同时开启".to_string()
                },
                detail: Some(if is_en {
                    "Both SPF ([Runtime] disable_camera_fade = true) and Aurora (csn_rem) are enabled. Disable one side (either in Aurora Addons or in _SPF/spf.ini) to avoid hook conflicts.".to_string()
                } else {
                    "SPF（[Runtime] disable_camera_fade = true）与 Aurora 反虚化（csn_rem）同时开启，建议关闭其中一侧（在 Aurora 附加组件关闭，或在 _SPF/spf.ini 中设为 false）。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations: Vec::new(),
            });
        }
        if spf_cfg.hide_uid && aurora_uid_rem {
            items.push(GameConflictAuditItem {
                id: next_id("spf-uid"),
                severity: "warning".to_string(),
                category: "ue-plugin-overlap".to_string(),
                scope: Some("env".to_string()),
                hotkey: None,
                register: None,
                message: if is_en {
                    "Duplicate Hide UID active: SPF.asi and Aurora (Hide UID)".to_string()
                } else {
                    "隐藏 UID 功能重复启用：SPF.asi 与 Aurora（隐藏 UID）同时开启".to_string()
                },
                detail: Some(if is_en {
                    "Both SPF ([Runtime] hide_uid = true) and Aurora (uid_rem) are enabled. Disable one side (either in Aurora Addons or in _SPF/spf.ini) to avoid redundant patching.".to_string()
                } else {
                    "SPF（[Runtime] hide_uid = true）与 Aurora 隐藏 UID（uid_rem）同时开启，建议关闭其中一侧（在 Aurora 附加组件关闭，或在 _SPF/spf.ini 中设为 false）。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations: Vec::new(),
            });
        }
    }

    // 8. Generic functional-bucket overlap heuristic across Aurora addons,
    // active custom addons / injected plugins, manual Win64 ASI/DLLs, and enabled Pak mods.
    struct BucketSource {
        id: String,
        label: String,
        mod_loc: Option<ConflictAuditModLocation>,
    }
    let mut bucket_sources: HashMap<&'static str, Vec<BucketSource>> = HashMap::new();
    let mut push_bucket = |bucket: &'static str, id: String, label: String, mod_loc: Option<ConflictAuditModLocation>| {
        let list = bucket_sources.entry(bucket).or_default();
        if !list.iter().any(|s| s.id == id) {
            list.push(BucketSource { id, label, mod_loc });
        }
    };

    if aurora_csn_rem {
        push_bucket(
            "anti-dithering",
            "aurora:csn_rem".to_string(),
            if is_en {
                "Aurora: Censorship Remover (csn_rem)".to_string()
            } else {
                "Aurora：反虚化 (csn_rem)".to_string()
            },
            None,
        );
    }
    if aurora_uid_rem {
        push_bucket(
            "hide-uid",
            "aurora:uid_rem".to_string(),
            if is_en {
                "Aurora: Hide UID (uid_rem)".to_string()
            } else {
                "Aurora：隐藏 UID (uid_rem)".to_string()
            },
            None,
        );
    }
    if aurora_rshd {
        push_bucket(
            "reshade",
            "aurora:rshd".to_string(),
            "Aurora: ReShade (rshd)".to_string(),
            None,
        );
    }
    if aurora_optsc {
        push_bucket(
            "upscaler",
            "aurora:optsc".to_string(),
            "Aurora: OptiScaler (optsc)".to_string(),
            None,
        );
    }

    let custom_iter = if plugin_ctx.aurora_custom_addons_toggled {
        plugin_ctx.aurora_custom_addons.as_slice()
    } else {
        &[]
    };
    for raw in custom_iter.iter().chain(plugin_ctx.aurora_injected_plugins.iter()) {
        if is_spf_plugin_name(raw) {
            continue;
        }
        let base_name = raw.rsplit(['/', '\\']).next().unwrap_or(raw).trim();
        let lower = base_name.to_ascii_lowercase();
        for bucket in classify_functional_buckets(base_name, true) {
            push_bucket(
                bucket,
                format!("plugin:{lower}"),
                base_name.to_string(),
                None,
            );
        }
    }

    if let Some(w64) = plugin_ctx.win64_dir.as_deref() {
        for scan_dir in [w64.to_path_buf(), w64.join("Plugins"), w64.join("scripts")] {
            let Ok(entries) = fs::read_dir(&scan_dir) else {
                continue;
            };
            for entry in entries.flatten() {
                if !entry.path().is_file() {
                    continue;
                }
                let Some(fname) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                let lower = fname.to_ascii_lowercase();
                if (!lower.ends_with(".asi") && !lower.ends_with(".dll"))
                    || lower.starts_with("everlight")
                    || lower == "dbghelp.dll"
                    || is_spf_plugin_name(&lower)
                {
                    continue;
                }
                for bucket in classify_functional_buckets(&fname, true) {
                    push_bucket(
                        bucket,
                        format!("plugin:{lower}"),
                        fname.clone(),
                        None,
                    );
                }
            }
        }
    }

    for m in &enabled_mods {
        let mut matched_buckets: HashSet<&'static str> = HashSet::new();
        for b in classify_functional_buckets(&m.folder_name, false) {
            matched_buckets.insert(b);
        }
        for (rel, _) in &m.live_paks {
            if let Some(stem) = Path::new(rel).file_stem().and_then(|s| s.to_str()) {
                for b in classify_functional_buckets(stem, false) {
                    matched_buckets.insert(b);
                }
            }
        }
        if matched_buckets.is_empty() {
            continue;
        }
        let first_rel = m.live_paks.first().map(|(r, _)| r.clone()).unwrap_or_default();
        let loc = ConflictAuditModLocation {
            character_folder: m.character_folder.clone(),
            folder_name: m.folder_name.clone(),
            name: m.folder_name.clone(),
            file: first_rel,
            line: 0,
            section: None,
            snippet: None,
            unguarded: None,
        };
        for bucket in matched_buckets {
            push_bucket(
                bucket,
                format!("mod:{}/{}", m.character_folder.to_ascii_lowercase(), m.folder_name.to_ascii_lowercase()),
                m.folder_name.clone(),
                Some(loc.clone()),
            );
        }
    }

    for bucket in ["anti-dithering", "hide-uid", "reshade", "upscaler"] {
        let Some(sources) = bucket_sources.get(bucket) else {
            continue;
        };
        if sources.len() < 2 {
            continue;
        }
        let bucket_label = match (bucket, is_en) {
            ("anti-dithering", true) => "anti-dithering",
            ("anti-dithering", false) => "反虚化",
            ("hide-uid", true) => "Hide UID",
            ("hide-uid", false) => "隐藏 UID",
            ("reshade", _) => "ReShade",
            ("upscaler", _) => "OptiScaler / Upscaler",
            _ => bucket,
        };
        let names = sources
            .iter()
            .map(|s| s.label.as_str())
            .collect::<Vec<_>>()
            .join(if is_en { ", " } else { "、" });
        let locations: Vec<ConflictAuditModLocation> = sources
            .iter()
            .filter_map(|s| s.mod_loc.clone())
            .collect();
        let bucket_scope = if locations.is_empty() { "env" } else { "cross" };
        items.push(GameConflictAuditItem {
            id: next_id(&format!("bucket-{bucket}")),
            severity: "warning".to_string(),
            category: "ue-plugin-overlap".to_string(),
            scope: Some(bucket_scope.to_string()),
            hotkey: None,
            register: None,
            message: if is_en {
                format!("Possible overlapping {bucket_label} sources ({}): {names}", sources.len())
            } else {
                format!("检测到疑似重复的{bucket_label}功能（{} 处）：{names}", sources.len())
            },
            detail: Some(if is_en {
                "Heuristic check based on active Aurora addons, plugins, and enabled Pak names. Keep only one active implementation per feature to reduce visual glitches or hook conflicts.".to_string()
            } else {
                "基于已启用的 Aurora 附加组件、原生插件及 Pak 名称启发式识别；同一功能建议仅保留一个生效项，避免渲染异常或 Hook 冲突。".to_string()
            }),
            hash: None,
            filter_index: None,
            locations,
        });
    }

    // 9. Win64 manual proxy DLL conflict
    if let Some(env) = &environment {
        if !env.conflicting_win64_files.is_empty() {
            items.push(GameConflictAuditItem {
                id: next_id("win64"),
                severity: "high".to_string(),
                category: "ue-env-conflict".to_string(),
                scope: Some("env".to_string()),
                hotkey: None,
                register: None,
                message: if is_en {
                    format!(
                        "Conflicting manual proxy files in Binaries\\Win64: {}",
                        env.conflicting_win64_files.join(", ")
                    )
                } else {
                    format!(
                        "Binaries\\Win64 存在可能与 Aurora 冲突的残留文件：{}",
                        env.conflicting_win64_files.join("、")
                    )
                },
                detail: Some(if is_en {
                    "Remove manual proxy DLL/ASI files from Binaries\\Win64 and manage them via Aurora Addons instead.".to_string()
                } else {
                    "建议移除游戏 Binaries\\Win64 中手动放入的代理 DLL / ASI，改用 Aurora 附加组件管理。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations: Vec::new(),
            });
        }
    }

    // 10. UE Pak hotkey collision audit (single-pass: authoritative SPF `mod.ini`, fallback to `.utoc` blueprint extraction)
    let mut hotkey_owners: HashMap<String, (String, Vec<(usize, ModHotkey)>)> = HashMap::new();
    for idx in 0..enabled_mods.len() {
        let hotkeys: Vec<ModHotkey> = if !spf_hotkeys_by_mod[idx].is_empty() {
            spf_hotkeys_by_mod[idx].clone()
        } else {
            let mut extracted = std::mem::take(&mut utoc_hotkeys_by_mod[idx]);
            extracted.sort_by(|a, b| {
                a.0.cmp(&b.0)
                    .then_with(|| a.1.section.to_lowercase().cmp(&b.1.section.to_lowercase()))
                    .then_with(|| a.1.key.cmp(&b.1.key))
            });
            extracted.into_iter().map(|(_, hk)| hk).collect()
        };
        for hk in hotkeys {
            if hk.hint_kind.as_deref() == Some("modifier-hold") {
                continue;
            }
            let norm = hk.key.trim().to_ascii_lowercase();
            if norm.is_empty() {
                continue;
            }
            let entry = hotkey_owners
                .entry(norm)
                .or_insert_with(|| (hk.key.trim().to_string(), Vec::new()));
            if !entry.1.iter().any(|(other_idx, _)| *other_idx == idx) {
                entry.1.push((idx, hk));
            }
        }
    }
    let mut hk_keys: Vec<String> = hotkey_owners.keys().cloned().collect();
    hk_keys.sort();
    for hk_norm in hk_keys {
        let (display_key, entries) = &hotkey_owners[&hk_norm];
        if entries.len() < 2 {
            continue;
        }
        let chars: HashSet<&str> = entries
            .iter()
            .map(|(i, _)| enabled_mods[*i].character_folder.as_str())
            .collect();
        let is_intra = chars.len() == 1 && !chars.contains(VIRTUAL_UNCATEGORIZED_FOLDER);
        let any_utility = !is_intra
            && entries.iter().any(|(i, _)| {
                crate::roster::infer_character_kind(
                    game_id,
                    &enabled_mods[*i].character_folder,
                    None,
                    None,
                ) == "utility"
            });
        let mut locations: Vec<ConflictAuditModLocation> = entries
            .iter()
            .map(|(i, hk)| {
                let m = &enabled_mods[*i];
                let fallback_rel = m.live_paks.first().map(|(r, _)| r.clone()).unwrap_or_default();
                let is_utility = crate::roster::infer_character_kind(
                    game_id,
                    &m.character_folder,
                    None,
                    None,
                ) == "utility";
                ConflictAuditModLocation {
                    character_folder: m.character_folder.clone(),
                    folder_name: m.folder_name.clone(),
                    name: m.folder_name.clone(),
                    file: hk.source_file.clone().unwrap_or(fallback_rel),
                    line: hk.line.unwrap_or(0),
                    section: Some(hk.section.clone()),
                    snippet: None,
                    unguarded: Some(if is_intra {
                        true
                    } else if any_utility {
                        is_utility
                    } else {
                        false
                    }),
                }
            })
            .collect();
        if any_utility {
            locations.sort_by(|a, b| {
                b.unguarded
                    .unwrap_or(false)
                    .cmp(&a.unguarded.unwrap_or(false))
            });
        }
        if is_intra {
            items.push(GameConflictAuditItem {
                id: next_id("hotkey"),
                severity: "warning".to_string(),
                category: "hotkey-collision".to_string(),
                scope: Some("intra".to_string()),
                hotkey: Some(display_key.clone()),
                register: None,
                message: if is_en {
                    format!("Same-character UE hotkey conflict: {display_key} ({} mods)", entries.len())
                } else {
                    format!("同角色 UE 热键冲突：{display_key}（涉及 {} 个 Mod）", entries.len())
                },
                detail: Some(if is_en {
                    "Multiple enabled UE Pak mods for this character bind the same key (via SPF mod.ini or Blueprint) and may trigger together.".to_string()
                } else {
                    "同一角色下多个已启用的 UE Pak Mod 绑定了相同按键（来自 SPF mod.ini 或蓝图），游戏内按键时可能同时触发。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations,
            });
        } else if any_utility {
            items.push(GameConflictAuditItem {
                id: next_id("hotkey"),
                severity: "warning".to_string(),
                category: "hotkey-collision".to_string(),
                scope: Some("cross".to_string()),
                hotkey: Some(display_key.clone()),
                register: None,
                message: if is_en {
                    format!("Global/utility UE hotkey conflict: {display_key} ({} mods)", entries.len())
                } else {
                    format!("全局/功能类 UE 热键冲突：{display_key}（涉及 {} 个 Mod）", entries.len())
                },
                detail: Some(if is_en {
                    "A utility/global UE mod shares this hotkey with character mods; main library flags the utility category with a blue keyboard badge.".to_string()
                } else {
                    "功能/全局类 UE Mod 与角色 Mod 共用了此热键；主界面仅在功能类源头分类上标蓝色键盘提醒。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations,
            });
        } else {
            items.push(GameConflictAuditItem {
                id: next_id("hotkey"),
                severity: "info".to_string(),
                category: "hotkey-collision".to_string(),
                scope: Some("cross".to_string()),
                hotkey: Some(display_key.clone()),
                register: None,
                message: if is_en {
                    format!("Cross-character UE hotkey reuse: {display_key} ({} mods)", entries.len())
                } else {
                    format!("跨角色 UE 热键复用：{display_key}（涉及 {} 个 Mod）", entries.len())
                },
                detail: Some(if is_en {
                    "Multiple UE mods across characters share this key; usually harmless unless affected characters are active simultaneously.".to_string()
                } else {
                    "多个不同角色的 UE Mod 共用了相同按键；通常仅在对应角色同时激活时才可能互相触发。".to_string()
                }),
                hash: None,
                filter_index: None,
                locations,
            });
        }
    }

    items.sort_by_key(|item| match item.severity.as_str() {
        "high" => 0u8,
        "warning" => 1u8,
        _ => 2u8,
    });

    let mut summary = ConflictAuditSummary::default();
    for item in &items {
        match item.severity.as_str() {
            "high" => summary.high += 1,
            "warning" => summary.warning += 1,
            _ => summary.info += 1,
        }
    }

    report.items = items;
    report.summary = summary;
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::games::builtin_games;
    use crate::models::{CharacterModAssignment, SaveRosterPresetInput};
    use crate::presets::save_roster_preset;
    use crate::settings::default_settings;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "moddeck-uepak-{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_trio(dir: &Path, stem: &str, disabled: bool) {
        fs::create_dir_all(dir).unwrap();
        let pak_name = if disabled {
            format!("{stem}.pak.disabled")
        } else {
            format!("{stem}.pak")
        };
        fs::write(dir.join(pak_name), vec![0u8; 347]).unwrap();
        fs::write(dir.join(format!("{stem}.ucas")), vec![1u8; 16]).unwrap();
        fs::write(dir.join(format!("{stem}.utoc")), vec![2u8; 16]).unwrap();
    }

    #[test]
    fn detects_flat_aurora_mods_and_toggles_pak_suffix_only() {
        let root = make_temp_dir("flat");
        let base_dir = root.join("app");
        let mods_dir = root.join("AuroraMods");
        let mod_a = mods_dir.join("Ashley Cheongsam 1.0");
        write_trio(&mod_a, "ashley_100_P", false);
        fs::write(mod_a.join("README.txt"), "hello").unwrap();

        let game = builtin_games()
            .into_iter()
            .find(|g| g.id == "silver-palace")
            .unwrap();
        let mut settings = default_settings();
        let gs = GameSettings {
            mods_path: mods_dir.to_string_lossy().to_string(),
            engine: Some(ENGINE_UE_PAK.to_string()),
            ..Default::default()
        };
        settings.games.insert(game.id.clone(), gs.clone());

        let snap = build_ue_pak_snapshot(&base_dir, &game, &gs, &MetadataStore::default(), &settings);
        assert_eq!(snap.total_mods, 1);
        assert_eq!(snap.enabled_mods, 1);
        assert_eq!(snap.characters.len(), 1);
        assert_eq!(snap.characters[0].folder, VIRTUAL_UNCATEGORIZED_FOLDER);
        assert_eq!(snap.characters[0].is_virtual, Some(true));

        toggle_ue_pak_mod(
            &mods_dir,
            VIRTUAL_UNCATEGORIZED_FOLDER,
            "Ashley Cheongsam 1.0",
            false,
            false,
            &[],
        )
        .unwrap();
        assert!(mod_a.join("ashley_100_P.pak.disabled").is_file());
        assert!(mod_a.join("ashley_100_P.ucas").is_file());
        assert!(mod_a.join("ashley_100_P.utoc").is_file());
        assert!(!is_ue_mod_enabled(&mod_a));

        toggle_ue_pak_mod(
            &mods_dir,
            VIRTUAL_UNCATEGORIZED_FOLDER,
            "Ashley Cheongsam 1.0",
            true,
            false,
            &[],
        )
        .unwrap();
        assert!(mod_a.join("ashley_100_P.pak").is_file());
        assert!(is_ue_mod_enabled(&mod_a));

        let details =
            get_ue_pak_mod_details(&mods_dir, VIRTUAL_UNCATEGORIZED_FOLDER, "Ashley Cheongsam 1.0")
                .unwrap();
        assert_eq!(details.pak_missing_companions, None);
        assert_eq!(details.doc_files, Some(vec!["README.txt".to_string()]));
        assert_eq!(details.requires_restart, Some(true));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_aurora_mod_json_and_missing_companions() {
        let root = make_temp_dir("meta");
        let mod_dir = root.join("Feys_LovelyMaid_v1.1");
        fs::create_dir_all(&mod_dir).unwrap();
        fs::write(mod_dir.join("Feys_100_P.pak"), vec![0u8; 347]).unwrap();
        fs::write(
            mod_dir.join("mod.json"),
            r#"{
                "Version": "1.1.0",
                "Author": "Taikispecial",
                "Optionals": {
                    "Support Link": "https://example.com/taiki"
                }
            }"#,
        )
        .unwrap();

        let meta = read_aurora_mod_meta(&mod_dir).unwrap();
        assert_eq!(meta.version.as_deref(), Some("1.1.0"));
        assert_eq!(meta.author.as_deref(), Some("Taikispecial"));
        assert_eq!(meta.support_link.as_deref(), Some("https://example.com/taiki"));

        let (files, missing) = inspect_ue_pak_files(&mod_dir);
        assert_eq!(files, vec!["Feys_100_P.pak".to_string()]);
        assert!(missing);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn supports_two_level_exclusive_toggle_and_roster_preset() {
        let root = make_temp_dir("roster");
        let base_dir = root.join("app");
        let mods_dir = root.join("AuroraMods");
        let mod1 = mods_dir.join("Cordelia").join("OutfitA");
        let mod2 = mods_dir.join("Cordelia").join("OutfitB");
        let flat = mods_dir.join("StandaloneMod");
        write_trio(&mod1, "cordelia_a_P", false);
        write_trio(&mod2, "cordelia_b_P", false);
        write_trio(&flat, "standalone_P", false);

        toggle_ue_pak_mod(&mods_dir, "Cordelia", "OutfitA", true, true, &[]).unwrap();
        assert!(is_ue_mod_enabled(&mod1));
        assert!(!is_ue_mod_enabled(&mod2));

        let mut assignments = HashMap::new();
        assignments.insert(
            "Cordelia".to_string(),
            CharacterModAssignment {
                mod_name: Some("OutfitB".to_string()),
                preset_id: None,
                mods: None,
            },
        );
        assignments.insert(
            VIRTUAL_UNCATEGORIZED_FOLDER.to_string(),
            CharacterModAssignment {
                mod_name: None,
                preset_id: None,
                mods: Some(vec![]),
            },
        );
        let save_res = save_roster_preset(
            &base_dir,
            "silver-palace",
            &SaveRosterPresetInput {
                name: "Preset B".to_string(),
                assignments,
            },
        );
        assert!(save_res.ok);

        let preset_id = crate::presets::get_roster_presets(&base_dir, "silver-palace")[0]
            .id
            .clone();
        let apply_res =
            apply_ue_pak_roster_preset(&base_dir, "silver-palace", &mods_dir, &preset_id, &[]);
        assert!(apply_res.ok);
        assert_eq!(apply_res.requires_restart, Some(true));
        assert_eq!(apply_res.reloaded, Some(false));
        assert!(!is_ue_mod_enabled(&mod1));
        assert!(is_ue_mod_enabled(&mod2));
        assert!(!is_ue_mod_enabled(&flat));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn auto_categorizes_flat_silver_palace_mods_and_leaves_unmatched() {
        let root = make_temp_dir("autocat");
        let base_dir = root.join("app");
        let mods_dir = root.join("AuroraMods");
        write_trio(&mods_dir.join("Ashley Cheongsam 1.0"), "ashley_100_P", false);
        write_trio(&mods_dir.join("Feys_LovelyMaid_v1.1"), "Feys_LovelyMaid_100_P", false);
        write_trio(&mods_dir.join("munin_lilia_mare_free_version"), "munin_100_P", false);
        write_trio(&mods_dir.join("MysteryPack_01"), "mystery_99_P", false);

        let game = builtin_games()
            .into_iter()
            .find(|g| g.id == "silver-palace")
            .unwrap();
        let mut settings = default_settings();
        settings.ui.language = "zh-CN".to_string();
        let gs = GameSettings {
            mods_path: mods_dir.to_string_lossy().to_string(),
            engine: Some(ENGINE_UE_PAK.to_string()),
            ..Default::default()
        };
        settings.games.insert(game.id.clone(), gs.clone());

        let res = auto_categorize_uncategorized_mods(
            &base_dir,
            &game,
            &gs,
            &MetadataStore::default(),
            &settings,
        );
        assert!(res.ok, "{:?}", res.error);
        assert_eq!(res.moved_count, 3);
        assert_eq!(res.skipped_count, 1);
        assert!(mods_dir
            .join("AU GRP - 厄什栗")
            .join("Ashley Cheongsam 1.0")
            .is_dir());
        assert!(mods_dir
            .join("AU GRP - 菲斯")
            .join("Feys_LovelyMaid_v1.1")
            .is_dir());
        assert!(mods_dir
            .join("AU GRP - 雾宁")
            .join("munin_lilia_mare_free_version")
            .is_dir());
        assert!(mods_dir.join("MysteryPack_01").is_dir());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn auto_categorize_handles_flat_mod_named_same_as_character() {
        let game = builtin_games()
            .into_iter()
            .find(|g| g.id == "silver-palace")
            .unwrap();

        // Case 1: English locale -> AuroraMods/Cordelia -> AuroraMods/Cordelia/Cordelia
        let root_en = make_temp_dir("autocat-same-en");
        let base_en = root_en.join("app");
        let mods_en = root_en.join("AuroraMods");
        write_trio(&mods_en.join("Cordelia"), "Cordelia_99_P", false);
        let mut settings_en = default_settings();
        settings_en.ui.language = "en-US".to_string();
        let gs_en = GameSettings {
            mods_path: mods_en.to_string_lossy().to_string(),
            engine: Some(ENGINE_UE_PAK.to_string()),
            ..Default::default()
        };
        settings_en.games.insert(game.id.clone(), gs_en.clone());

        let res_en = auto_categorize_uncategorized_mods(
            &base_en,
            &game,
            &gs_en,
            &MetadataStore::default(),
            &settings_en,
        );
        assert!(res_en.ok, "{:?}", res_en.error);
        assert_eq!(res_en.moved_count, 1);
        assert!(mods_en
            .join("Cordelia")
            .join("Cordelia")
            .join("Cordelia_99_P.pak")
            .is_file());
        let _ = fs::remove_dir_all(&root_en);

        // Case 2: Chinese locale -> AuroraMods/红蔷薇 -> AuroraMods/红蔷薇/红蔷薇
        let root_zh = make_temp_dir("autocat-same-zh");
        let base_zh = root_zh.join("app");
        let mods_zh = root_zh.join("AuroraMods");
        write_trio(&mods_zh.join("红蔷薇"), "Rosy_99_P", false);
        let mut settings_zh = default_settings();
        settings_zh.ui.language = "zh-CN".to_string();
        let gs_zh = GameSettings {
            mods_path: mods_zh.to_string_lossy().to_string(),
            engine: Some(ENGINE_UE_PAK.to_string()),
            ..Default::default()
        };
        settings_zh.games.insert(game.id.clone(), gs_zh.clone());

        let res_zh = auto_categorize_uncategorized_mods(
            &base_zh,
            &game,
            &gs_zh,
            &MetadataStore::default(),
            &settings_zh,
        );
        assert!(res_zh.ok, "{:?}", res_zh.error);
        assert_eq!(res_zh.moved_count, 1);
        assert!(mods_zh
            .join("红蔷薇")
            .join("红蔷薇")
            .join("Rosy_99_P.pak")
            .is_file());
        let _ = fs::remove_dir_all(&root_zh);
    }

    fn write_synthetic_unencrypted_pak_v8(path: &Path, mount_point: &str, entries: &[&str]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut buf: Vec<u8> = b"DATA".to_vec();
        let index_offset = buf.len() as u64;
        let write_fstr = |out: &mut Vec<u8>, s: &str| {
            let bytes = s.as_bytes();
            let len = (bytes.len() + 1) as i32;
            out.extend_from_slice(&len.to_le_bytes());
            out.extend_from_slice(bytes);
            out.push(0);
        };
        write_fstr(&mut buf, mount_point);
        buf.extend_from_slice(&(entries.len() as u32).to_le_bytes());
        for rel in entries {
            write_fstr(&mut buf, rel);
            buf.extend_from_slice(&0u64.to_le_bytes()); // offset
            buf.extend_from_slice(&4u64.to_le_bytes()); // size
            buf.extend_from_slice(&4u64.to_le_bytes()); // uncompressed
            buf.extend_from_slice(&0u32.to_le_bytes()); // compression method = none
            buf.extend_from_slice(&[0u8; 20]); // sha1
            buf.push(0u8); // flags
            buf.extend_from_slice(&0u32.to_le_bytes()); // compression block size
        }
        let index_size = (buf.len() as u64) - index_offset;
        // v8 footer
        buf.push(0u8); // bEncryptedIndex = 0
        buf.extend_from_slice(&[0xE1, 0x12, 0x6F, 0x5A]); // magic
        buf.extend_from_slice(&8u32.to_le_bytes()); // version = 8
        buf.extend_from_slice(&index_offset.to_le_bytes());
        buf.extend_from_slice(&index_size.to_le_bytes());
        buf.extend_from_slice(&[0u8; 20]); // index hash
        fs::write(path, buf).unwrap();
    }

    #[test]
    fn audits_ue_pak_conflicts_filename_chunk_trio_multi_and_unencrypted_assets() {
        let root = make_temp_dir("ue-audit");
        let mods_dir = root.join("AuroraMods");

        // 1. Duplicate filename across _uncategorized and 阿芙
        write_trio(&mods_dir.join("Alf_Flat"), "pakchunk95001-Alf_P", false);
        write_trio(&mods_dir.join("阿芙").join("Alf_Cat"), "pakchunk95001-Alf_P", false);

        // 2. Shared non-zero pakchunk95002 with different filenames
        write_trio(&mods_dir.join("Ashley").join("A1"), "pakchunk95002-Alpha_P", false);
        write_trio(&mods_dir.join("Munin").join("M1"), "pakchunk95002-Beta_P", false);

        // 3. Missing .ucas/.utoc trio on small anchor pak
        let broken_dir = mods_dir.join("Cordelia").join("Broken");
        fs::create_dir_all(&broken_dir).unwrap();
        fs::write(broken_dir.join("Broken_99_P.pak"), vec![0u8; 256]).unwrap();

        // 4. Two enabled mods under same character 菲斯
        write_trio(&mods_dir.join("菲斯").join("Feys_A"), "Feys_A_99_P", false);
        write_trio(&mods_dir.join("菲斯").join("Feys_B"), "Feys_B_99_P", false);

        // 5. Two synthetic unencrypted v8 .pak files with overlapping asset path
        let u1 = mods_dir.join("Rosy").join("OverA").join("OverA_99_P.pak");
        let u2 = mods_dir.join("Gratia").join("OverB").join("OverB_99_P.pak");
        write_synthetic_unencrypted_pak_v8(
            &u1,
            "../../../SilverPalace/Content/",
            &["Characters/SK_Shared.uasset"],
        );
        write_synthetic_unencrypted_pak_v8(
            &u2,
            "../../../SilverPalace/Content/",
            &["Characters/SK_Shared.uasset"],
        );

        let report = audit_ue_pak_conflicts("silver-palace", &mods_dir, &[], None, false);
        assert!(report.scanned_mods >= 8);
        assert!(report
            .items
            .iter()
            .any(|i| i.category == "pak-filename-collision" && i.severity == "high" && i.scope.as_deref() == Some("cross")));
        assert!(report
            .items
            .iter()
            .any(|i| i.category == "pak-chunk-collision" && i.severity == "warning"));
        assert!(report
            .items
            .iter()
            .any(|i| i.category == "pak-missing-companions" && i.severity == "high"));
        assert!(report
            .items
            .iter()
            .any(|i| i.category == "pak-category-multi" && i.severity == "warning" && i.scope.as_deref() == Some("intra")));
        assert!(report
            .items
            .iter()
            .any(|i| i.category == "pak-asset-collision" && i.severity == "high"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn aurora_group_prefix_helpers_snapshot_and_autocat() {
        let root = make_temp_dir("aurora-grp");
        let base_dir = root.join("data");
        let mods_dir = root.join("AuroraMods");
        fs::create_dir_all(&base_dir).unwrap();
        fs::create_dir_all(&mods_dir).unwrap();

        // Prefix helper invariants
        assert_eq!(strip_aurora_group_prefix("AU GRP - 阿芙"), "阿芙");
        assert_eq!(strip_aurora_group_prefix("au grp - Alf"), "Alf");
        assert_eq!(strip_aurora_group_prefix("AU GRP - "), "AU GRP - ");
        assert_eq!(strip_aurora_group_prefix("Plain"), "Plain");
        assert_eq!(format_aurora_group_folder("阿芙"), "AU GRP - 阿芙");
        assert_eq!(format_aurora_group_folder("AU GRP - 阿芙"), "AU GRP - 阿芙");

        // resolve_aurora_target_folder behavior
        fs::create_dir_all(mods_dir.join("AU GRP - 阿芙")).unwrap();
        fs::create_dir_all(mods_dir.join("厄什栗")).unwrap();
        assert_eq!(
            resolve_aurora_target_folder(&mods_dir, "阿芙", true),
            "AU GRP - 阿芙"
        );
        assert_eq!(
            resolve_aurora_target_folder(&mods_dir, "厄什栗", true),
            "厄什栗"
        );
        assert_eq!(
            resolve_aurora_target_folder(&mods_dir, "红蔷薇", true),
            "AU GRP - 红蔷薇"
        );
        assert_eq!(
            resolve_aurora_target_folder(&mods_dir, "红蔷薇", false),
            "红蔷薇"
        );

        // Snapshot strips prefix for display & roster matching while keeping on-disk folder
        write_trio(&mods_dir.join("AU GRP - 阿芙").join("Alf_Mod"), "Alf_99_P", false);
        write_trio(&mods_dir.join("AU GRP - New Group").join("Custom"), "Custom_99_P", false);
        let game = builtin_games()
            .into_iter()
            .find(|g| g.id == "silver-palace")
            .unwrap();
        let mut settings = default_settings();
        settings.ui.language = "zh-CN".to_string();
        let gs = GameSettings {
            mods_path: mods_dir.to_string_lossy().to_string(),
            engine: Some(ENGINE_UE_PAK.to_string()),
            ..Default::default()
        };
        settings.games.insert(game.id.clone(), gs.clone());

        let mut metadata = MetadataStore::default();
        crate::metadata::set_character_meta(
            &mut metadata,
            &game.id,
            "阿芙",
            crate::models::CharacterMeta {
                select_mode: Some("single".to_string()),
                ..Default::default()
            },
        );
        let snap = build_ue_pak_snapshot(&base_dir, &game, &gs, &metadata, &settings);
        let alf = snap
            .characters
            .iter()
            .find(|c| c.folder == "AU GRP - 阿芙")
            .expect("AU GRP - 阿芙 present");
        assert_eq!(alf.display_name, "阿芙");
        assert_eq!(alf.canonical_en_name.as_deref(), Some("Alf"));
        assert_eq!(alf.canonical_zh_name.as_deref(), Some("阿芙"));
        assert_eq!(alf.select_mode.as_deref(), Some("single"));
        let custom_grp = snap
            .characters
            .iter()
            .find(|c| c.folder == "AU GRP - New Group")
            .expect("AU GRP - New Group present");
        assert_eq!(custom_grp.display_name, "New Group");

        // Auto-categorize flat Rosy mod into brand-new AU GRP - 红蔷薇
        write_trio(&mods_dir.join("Rosy_Summer"), "Rosy_99_P", false);
        let res = auto_categorize_uncategorized_mods(&base_dir, &game, &gs, &metadata, &settings);
        assert!(res.ok, "{:?}", res.error);
        assert_eq!(res.moved_count, 1);
        assert!(mods_dir
            .join("AU GRP - 红蔷薇")
            .join("Rosy_Summer")
            .join("Rosy_99_P.pak")
            .is_file());

        let _ = fs::remove_dir_all(&root);
    }

    fn build_synthetic_zen_asset(names: &[&str]) -> Vec<u8> {
        let mut str_bytes: Vec<u8> = Vec::new();
        let mut headers: Vec<u16> = Vec::with_capacity(names.len());
        for s in names {
            let b = s.as_bytes();
            headers.push(b.len() as u16);
            str_bytes.extend_from_slice(b);
        }
        let mut nm: Vec<u8> = Vec::new();
        nm.extend_from_slice(&(names.len() as u32).to_le_bytes()); // num_strings
        nm.extend_from_slice(&(str_bytes.len() as u32).to_le_bytes()); // num_string_bytes
        nm.extend_from_slice(&0xC164_0000u64.to_le_bytes()); // CityHash64 magic
        for _ in names {
            nm.extend_from_slice(&0u64.to_le_bytes()); // dummy hashes
        }
        for h in headers {
            nm.extend_from_slice(&h.to_be_bytes()); // big-endian FSerializedNameHeader
        }
        nm.extend_from_slice(&str_bytes);

        let mut chunk = vec![0u8; 56]; // FZenPackageSummary
        chunk.extend_from_slice(&nm);
        let hdr_size = chunk.len() as u32;
        chunk[4..8].copy_from_slice(&hdr_size.to_le_bytes());
        chunk.extend_from_slice(&[0u8; 16]); // minimal export body
        chunk
    }

    fn write_synthetic_utoc_ucas(
        dir: &Path,
        stem: &str,
        assets: &[(&str, Vec<u8>)],
    ) {
        fs::create_dir_all(dir).unwrap();
        let cbs: u32 = 65536;
        let mut ucas: Vec<u8> = Vec::new();
        let mut offset_lengths: Vec<(u64, u64)> = Vec::new();
        let mut comp_blocks: Vec<(u64, u32)> = Vec::new();
        let mut logical_off: u64 = 0;

        for (_, bytes) in assets {
            let len = bytes.len() as u64;
            offset_lengths.push((logical_off, len));
            let ucas_off = ucas.len() as u64;
            ucas.extend_from_slice(bytes);
            // Pad to block boundary for clean single-block lookup
            let pad = (cbs as usize) - (bytes.len() % (cbs as usize));
            let padded_len = if bytes.len() % (cbs as usize) == 0 {
                bytes.len() as u32
            } else {
                ucas.resize(ucas.len() + pad, 0);
                (bytes.len() + pad) as u32
            };
            comp_blocks.push((ucas_off, padded_len));
            logical_off += cbs as u64;
        }

        // Build DirectoryIndex: single root dir containing all files directly
        let mut strings: Vec<&str> = vec!["root"];
        for (fname, _) in assets {
            strings.push(fname);
        }
        let mut dir_idx: Vec<u8> = Vec::new();
        let write_fstr = |out: &mut Vec<u8>, s: &str| {
            let b = s.as_bytes();
            out.extend_from_slice(&((b.len() + 1) as i32).to_le_bytes());
            out.extend_from_slice(b);
            out.push(0);
        };
        write_fstr(&mut dir_idx, "../../../Game/Content/");
        dir_idx.extend_from_slice(&1u32.to_le_bytes()); // dir_cnt = 1
        dir_idx.extend_from_slice(&0u32.to_le_bytes()); // name_idx = 0
        dir_idx.extend_from_slice(&u32::MAX.to_le_bytes()); // first_child
        dir_idx.extend_from_slice(&u32::MAX.to_le_bytes()); // next_sib
        dir_idx.extend_from_slice(&0u32.to_le_bytes()); // first_file = 0

        dir_idx.extend_from_slice(&(assets.len() as u32).to_le_bytes());
        for i in 0..assets.len() {
            let next_file = if i + 1 < assets.len() {
                (i + 1) as u32
            } else {
                u32::MAX
            };
            dir_idx.extend_from_slice(&((i + 1) as u32).to_le_bytes()); // name_idx
            dir_idx.extend_from_slice(&next_file.to_le_bytes()); // next_sib
            dir_idx.extend_from_slice(&(i as u32).to_le_bytes()); // user_data = chunk index
        }
        dir_idx.extend_from_slice(&(strings.len() as u32).to_le_bytes());
        for s in strings {
            write_fstr(&mut dir_idx, s);
        }

        // Build FIoStoreTocHeader (144 bytes)
        let mut utoc = vec![0u8; 144];
        utoc[0..16].copy_from_slice(b"-==--==--==--==-");
        utoc[16] = 7; // version 7
        utoc[20..24].copy_from_slice(&144u32.to_le_bytes()); // hdr_sz
        utoc[24..28].copy_from_slice(&(assets.len() as u32).to_le_bytes()); // entry_cnt
        utoc[28..32].copy_from_slice(&(comp_blocks.len() as u32).to_le_bytes()); // comp_blk_cnt
        utoc[32..36].copy_from_slice(&12u32.to_le_bytes()); // comp_blk_sz
        utoc[36..40].copy_from_slice(&0u32.to_le_bytes()); // comp_name_cnt
        utoc[40..44].copy_from_slice(&32u32.to_le_bytes()); // comp_name_len
        utoc[44..48].copy_from_slice(&cbs.to_le_bytes()); // comp_block_size
        utoc[48..52].copy_from_slice(&(dir_idx.len() as u32).to_le_bytes()); // dir_idx_sz
        utoc[52..56].copy_from_slice(&1u32.to_le_bytes()); // partition_count
        utoc[80] = 0x08; // FLAG_INDEXED

        // ChunkIds (12 bytes each)
        for _ in assets {
            utoc.extend_from_slice(&[0u8; 12]);
        }
        // ChunkOffsetLengths (5-byte BE offset + 5-byte BE len)
        for (off, len) in offset_lengths {
            let ob = off.to_be_bytes();
            let lb = len.to_be_bytes();
            utoc.extend_from_slice(&ob[3..8]);
            utoc.extend_from_slice(&lb[3..8]);
        }
        // CompressionBlocks (5-byte LE offset + 3-byte LE csz + 3-byte LE usz + 1-byte method=0)
        for (off, usz) in comp_blocks {
            let ob = off.to_le_bytes();
            let sb = usz.to_le_bytes();
            utoc.extend_from_slice(&ob[0..5]);
            utoc.extend_from_slice(&sb[0..3]);
            utoc.extend_from_slice(&sb[0..3]);
            utoc.push(0);
        }
        utoc.extend_from_slice(&dir_idx);

        fs::write(dir.join(format!("{stem}.utoc")), utoc).unwrap();
        fs::write(dir.join(format!("{stem}.ucas")), ucas).unwrap();
        fs::write(dir.join(format!("{stem}.pak")), vec![0u8; 64]).unwrap();
    }

    #[test]
    fn extracts_ue5_iostore_blueprint_hotkeys_without_guid_false_positives() {
        let root = make_temp_dir("ue5-hotkeys");
        let bp_with_keys = build_synthetic_zen_asset(&[
            "WasInputKeyJustPressed",
            "NumPadZero",
            "Slash",
            "LeftAlt",
            "bEnabled_17_F2ADCC64",
        ]);
        let asset_no_api = build_synthetic_zen_asset(&["RightBracket", "Texture2D"]);
        write_synthetic_utoc_ucas(
            &root,
            "TestMenu_100_P",
            &[
                ("BP_SP_MeshToggleActor.uasset", bp_with_keys),
                ("T_Dummy.uasset", asset_no_api),
            ],
        );

        let hotkeys = extract_ue_pak_hotkeys(&root);
        let keys: Vec<(&str, Option<&str>)> = hotkeys
            .iter()
            .map(|h| (h.key.as_str(), h.hint_kind.as_deref()))
            .collect();
        assert_eq!(
            keys,
            vec![
                ("/", None),
                ("NumPad0", None),
                ("Alt", Some("modifier-hold")),
            ]
        );
        assert!(hotkeys
            .iter()
            .all(|h| h.section == "BP_SP_MeshToggleActor"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_spf_mod_ini_with_precedence_over_utoc_binary_hotkeys() {
        let root = make_temp_dir("spf-ini");
        let mods_dir = root.join("AuroraMods");
        let mod_dir = mods_dir.join("AU GRP - 阿芙").join("Alf_Deluxe");
        let bp_with_slash = build_synthetic_zen_asset(&["WasInputKeyJustPressed", "Slash"]);
        write_synthetic_utoc_ucas(&mod_dir, "Alf_Deluxe_100_P", &[("ABP_Alf.uasset", bp_with_slash)]);

        fs::write(
            mod_dir.join("mod.ini"),
            "; SPF test\r\n[Mod]\r\nformat=1\r\nauthor=UEModStudio\r\nversion=1.2.0\r\n\r\n[ToggleGroupOuter]\r\nlabel=外套与裙摆\r\nkey=NumPad1 ; toggle\r\nmodifier=None\r\n\r\n[ToggleGroupStockings]\r\nlabel=丝袜款式\r\nkey=NumPad3\r\nmodifier=Alt\r\n\r\n[UIWidgetQuickWheel]\r\nkey=Q\r\nmodifier=Alt\r\n",
        )
        .unwrap();

        let details = get_ue_pak_mod_details(&mods_dir, "AU GRP - 阿芙", "Alf_Deluxe").unwrap();
        let summary: Vec<(&str, &str, Option<&str>)> = details
            .hotkeys
            .iter()
            .map(|h| (h.key.as_str(), h.section.as_str(), h.key_type.as_deref()))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("NumPad1", "外套与裙摆", Some("spf-ini")),
                ("Alt+NumPad3", "丝袜款式", Some("spf-ini")),
                ("Alt+Q", "UIWidgetQuickWheel", Some("spf-ini")),
            ]
        );
        assert!(details
            .hotkeys
            .iter()
            .all(|h| h.source_file.as_deref() == Some("mod.ini") && h.line.is_some()));
        assert_eq!(
            details.mod_meta.as_ref().and_then(|m| m.author.as_deref()),
            Some("UEModStudio")
        );
        assert_eq!(
            details.mod_meta.as_ref().and_then(|m| m.version.as_deref()),
            Some("1.2.0")
        );
        assert_eq!(details.ini_files, vec!["mod.ini"]);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn audits_utoc_overlapping_uasset_paths_and_ignores_disabled_paks() {
        let root = make_temp_dir("utoc-overlap");
        let mods_dir = root.join("AuroraMods");
        let mod_a = mods_dir.join("Hero").join("SkinA");
        let mod_b = mods_dir.join("Hero").join("SkinB");
        let mod_c = mods_dir.join("Hero").join("SkinC_Disabled");

        let dummy_asset = build_synthetic_zen_asset(&["Texture2D"]);
        write_synthetic_utoc_ucas(
            &mod_a,
            "SkinA_100_P",
            &[
                ("SK_Hero.uasset", dummy_asset.clone()),
                ("SK_Hero.ubulk", vec![0u8; 32]),
            ],
        );
        write_synthetic_utoc_ucas(
            &mod_b,
            "SkinB_100_P",
            &[
                ("SK_Hero.uasset", dummy_asset.clone()),
                ("SK_Hero.ubulk", vec![0u8; 32]),
            ],
        );
        write_synthetic_utoc_ucas(
            &mod_c,
            "SkinC_100_P",
            &[("SK_Hero.uasset", dummy_asset)],
        );
        // Disable Mod C using Aurora's `.pak` -> `.pak.disabled` suffix; `.utoc` remains on disk.
        fs::rename(
            mod_c.join("SkinC_100_P.pak"),
            mod_c.join("SkinC_100_P.pak.disabled"),
        )
        .unwrap();

        let report = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &UePluginAuditContext::default(),
            false,
        );
        assert_eq!(report.scanned_mods, 2);
        let asset_hits: Vec<_> = report
            .items
            .iter()
            .filter(|i| i.category == "pak-asset-collision")
            .collect();
        assert_eq!(asset_hits.len(), 1);
        assert_eq!(asset_hits[0].severity, "high");
        assert_eq!(asset_hits[0].locations.len(), 2);
        assert!(asset_hits[0]
            .locations
            .iter()
            .all(|l| l.folder_name != "SkinC_Disabled"));
        assert!(asset_hits[0]
            .detail
            .as_deref()
            .unwrap_or("")
            .contains("SK_Hero.uasset"));
        assert!(!report
            .items
            .iter()
            .any(|i| i.category == "pak-category-multi"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn audits_spf_vs_aurora_addon_overlaps_without_false_positives() {
        let root = make_temp_dir("spf-overlap");
        let mods_dir = root.join("AuroraMods");
        let spf_dir = mods_dir.join("_SPF");
        fs::create_dir_all(&spf_dir).unwrap();
        let spf_ini = spf_dir.join("spf.ini");

        // Case 1: SPF active, both flags true in spf.ini, Aurora csn_rem=true & uid_rem=false -> ONLY anti-dithering
        fs::write(
            &spf_ini,
            "[Runtime]\r\ndisable_camera_fade = true\r\nhide_uid = true\r\n",
        )
        .unwrap();
        let mut addons = HashMap::new();
        addons.insert("csn_rem".to_string(), true);
        addons.insert("uid_rem".to_string(), false);
        let ctx_active = UePluginAuditContext {
            win64_dir: None,
            aurora_addons: addons.clone(),
            aurora_custom_addons: vec!["D:\\Plugins\\SPF.asi".to_string()],
            aurora_custom_addons_toggled: true,
            aurora_injected_plugins: Vec::new(),
        };
        let r1 = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &ctx_active,
            true,
        );
        assert_eq!(r1.scanned_mods, 0, "_SPF must be ignored by scanner");
        let ov1: Vec<_> = r1
            .items
            .iter()
            .filter(|i| i.category == "ue-plugin-overlap")
            .collect();
        assert_eq!(ov1.len(), 1);
        assert!(ov1[0].message.contains("anti-dithering"));

        // Case 2: spf.ini disables both flags -> zero warnings
        fs::write(
            &spf_ini,
            "[Runtime]\r\ndisable_camera_fade = false\r\nhide_uid = false\r\n",
        )
        .unwrap();
        let r2 = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &ctx_active,
            true,
        );
        assert!(!r2.items.iter().any(|i| i.category == "ue-plugin-overlap"));

        // Case 3: custom_addons_toggled=false and no SPF.asi in Win64 -> zero warnings
        fs::write(
            &spf_ini,
            "[Runtime]\r\ndisable_camera_fade = true\r\nhide_uid = true\r\n",
        )
        .unwrap();
        let ctx_off = UePluginAuditContext {
            aurora_custom_addons_toggled: false,
            ..ctx_active
        };
        let r3 = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &ctx_off,
            true,
        );
        assert!(!r3.items.iter().any(|i| i.category == "ue-plugin-overlap"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn audits_generic_functional_bucket_overlaps() {
        let root = make_temp_dir("bucket-overlap");
        let mods_dir = root.join("AuroraMods");
        let win64_dir = root.join("Win64");
        fs::create_dir_all(&win64_dir).unwrap();
        fs::create_dir_all(mods_dir.join("_SPF")).unwrap();
        fs::write(mods_dir.join("_SPF").join("spf.ini"), "[Runtime]\r\n").unwrap();

        // Enabled UE Pak mod named with NoFade keyword + manual sp-greendamn.asi + Aurora csn_rem=true
        write_trio(&mods_dir.join("NoFade_Camera_Mod"), "NoFade_Camera_P", false);
        fs::write(win64_dir.join("sp-greendamn.asi"), b"stub").unwrap();
        // Aurora rshd=true + manual dxgi.dll
        fs::write(win64_dir.join("dxgi.dll"), b"stub").unwrap();

        let mut addons = HashMap::new();
        addons.insert("csn_rem".to_string(), true);
        addons.insert("rshd".to_string(), true);
        let ctx = UePluginAuditContext {
            win64_dir: Some(win64_dir),
            aurora_addons: addons,
            aurora_custom_addons: Vec::new(),
            aurora_custom_addons_toggled: false,
            aurora_injected_plugins: Vec::new(),
        };

        let report = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &ctx,
            false,
        );
        assert_eq!(report.scanned_mods, 1, "_SPF must be ignored");
        let overlaps: Vec<_> = report
            .items
            .iter()
            .filter(|i| i.category == "ue-plugin-overlap")
            .collect();
        assert_eq!(overlaps.len(), 2);
        let dither = overlaps
            .iter()
            .find(|i| i.message.contains("反虚化"))
            .expect("anti-dithering overlap");
        assert!(dither.message.contains("sp-greendamn.asi"));
        assert!(dither.message.contains("NoFade_Camera_Mod"));
        assert_eq!(dither.locations.len(), 1);
        assert_eq!(dither.locations[0].folder_name, "NoFade_Camera_Mod");
        assert!(overlaps.iter().any(|i| i.message.contains("ReShade")));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn audits_ue_pak_hotkey_collisions_intra_and_cross_and_uses_standard_scopes() {
        let root = make_temp_dir("ue-hotkeys-audit");
        let mods_dir = root.join("AuroraMods");

        // Same-character NumPad1 conflict under 阿芙 (SPF mod.ini) + bare LeftAlt ignored
        let alf_a = mods_dir.join("AU GRP - 阿芙").join("Alf_A");
        let alf_b = mods_dir.join("AU GRP - 阿芙").join("Alf_B");
        write_trio(&alf_a, "Alf_A_100_P", false);
        write_trio(&alf_b, "Alf_B_100_P", false);
        fs::write(
            alf_a.join("mod.ini"),
            "[Mod]\r\nformat=1\r\n[T1]\r\nkey=NumPad1\r\n[T2]\r\nkey=LeftAlt\r\n",
        )
        .unwrap();
        fs::write(
            alf_b.join("mod.ini"),
            "[Mod]\r\nformat=1\r\n[T1]\r\nkey=NumPad1\r\n[T2]\r\nkey=LeftAlt\r\n",
        )
        .unwrap();

        // Cross-character `/` reuse via UE5 .utoc Blueprint hotkeys (菲斯 vs 穆宁)
        let feys = mods_dir.join("AU GRP - 菲斯").join("Feys_Slash");
        let munin = mods_dir.join("AU GRP - 穆宁").join("Munin_Slash");
        let bp_slash = build_synthetic_zen_asset(&["WasInputKeyJustPressed", "Slash", "LeftAlt"]);
        write_synthetic_utoc_ucas(&feys, "Feys_100_P", &[("BP_Feys.uasset", bp_slash.clone())]);
        write_synthetic_utoc_ucas(&munin, "Munin_100_P", &[("BP_Munin.uasset", bp_slash)]);

        // Utility category (`功能`) sharing F8 with character `菲斯` -> warning + cross + unguarded on utility only
        let util = mods_dir.join("功能").join("Global_Helper");
        let feys_f8 = mods_dir.join("AU GRP - 菲斯").join("Feys_F8");
        write_trio(&util, "Global_Helper_100_P", false);
        write_trio(&feys_f8, "Feys_F8_100_P", false);
        fs::write(util.join("mod.ini"), "[Mod]\r\nformat=1\r\n[T]\r\nkey=F8\r\n").unwrap();
        fs::write(feys_f8.join("mod.ini"), "[Mod]\r\nformat=1\r\n[T]\r\nkey=F8\r\n").unwrap();

        let report = audit_ue_pak_conflicts_with_context(
            "silver-palace",
            &mods_dir,
            &[],
            None,
            &UePluginAuditContext::default(),
            false,
        );

        // Every emitted scope must be strictly standardized to intra / cross / env.
        for item in &report.items {
            assert!(
                matches!(item.scope.as_deref(), Some("intra" | "cross" | "env")),
                "unexpected scope {:?} on item {}",
                item.scope,
                item.id
            );
        }

        let hk_items: Vec<_> = report
            .items
            .iter()
            .filter(|i| i.category == "hotkey-collision")
            .collect();
        // NumPad1 (intra warning), F8 (utility cross warning), / (character cross info); LeftAlt ignored.
        assert_eq!(hk_items.len(), 3, "got: {hk_items:?}");

        let intra_hk = hk_items
            .iter()
            .find(|i| i.hotkey.as_deref() == Some("NumPad1"))
            .expect("intra NumPad1 hotkey conflict");
        assert_eq!(intra_hk.severity, "warning");
        assert_eq!(intra_hk.scope.as_deref(), Some("intra"));
        assert_eq!(intra_hk.locations.len(), 2);
        assert!(intra_hk.locations.iter().all(|l| l.file == "mod.ini"));

        let util_hk = hk_items
            .iter()
            .find(|i| i.hotkey.as_deref() == Some("F8"))
            .expect("utility F8 hotkey conflict");
        assert_eq!(util_hk.severity, "warning");
        assert_eq!(util_hk.scope.as_deref(), Some("cross"));
        assert_eq!(util_hk.locations.len(), 2);
        assert_eq!(util_hk.locations[0].character_folder, "功能");
        assert_eq!(util_hk.locations[0].unguarded, Some(true));
        assert_eq!(util_hk.locations[1].unguarded, Some(false));

        let cross_hk = hk_items
            .iter()
            .find(|i| i.hotkey.as_deref() == Some("/"))
            .expect("cross / hotkey reuse");
        assert_eq!(cross_hk.severity, "info");
        assert_eq!(cross_hk.scope.as_deref(), Some("cross"));
        assert_eq!(cross_hk.locations.len(), 2);

        let _ = fs::remove_dir_all(&root);
    }
}
