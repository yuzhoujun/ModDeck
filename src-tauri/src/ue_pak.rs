use crate::library::{
    asset_url, find_character_cover_file, find_mod_preview, is_ignored_sandbox_dir, is_inside,
    is_legacy_container, is_safe_segment, move_dir_or_copy, mtime_ms, resolve_character_base,
    resolve_character_dir, unique_dir_name,
};
use crate::metadata::get_character_meta;
use crate::models::{
    AuroraModMeta, AutoCategorizeMove, AutoCategorizeResult, CharacterInfo, GameDef, GameSettings,
    GameSnapshot, MetadataStore, ModDetails, ModInfo, Settings, ToggleResult, ENGINE_UE_PAK,
    VIRTUAL_UNCATEGORIZED_FOLDER,
};
use crate::presets::get_assignment_mod_items;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const IOSTORE_ANCHOR_MAX_BYTES: u64 = 4096;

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

            let meta = get_character_meta(metadata, &game.id, &folder);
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
                .unwrap_or_else(|| folder.clone());

            let canonical_en_name = meta
                .and_then(|m| m.canonical_en_name.clone())
                .or_else(|| {
                    crate::roster::find_canonical_en(&game.id, &folder, roster_cache.as_ref())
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
                &folder,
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
                &folder,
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
    let mod_meta = read_aurora_mod_meta(&mod_path);
    let doc_files = collect_doc_files(&mod_path);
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
        ini_files: Vec::new(),
        hotkeys: Vec::new(),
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
        if !is_safe_segment(trimmed) {
            skipped_count += 1;
            continue;
        }
        let char_dir = base.join(trimmed);
        if !is_inside(&base, &char_dir) {
            skipped_count += 1;
            continue;
        }

        let same_as_char_dir = src_dir
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case(trimmed))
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
                        target_character: trimmed.to_string(),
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
                    target_character: trimmed.to_string(),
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
        assert!(mods_dir.join("厄什栗").join("Ashley Cheongsam 1.0").is_dir());
        assert!(mods_dir.join("菲斯").join("Feys_LovelyMaid_v1.1").is_dir());
        assert!(mods_dir.join("穆宁").join("munin_lilia_mare_free_version").is_dir());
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
}
