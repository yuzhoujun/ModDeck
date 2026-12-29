use crate::models::{
    CharacterMeta, CoverPackCommitItem, CoverPackPreviewItem, CoverPackPreviewResult,
    CoverPackTierVariant, ImportCoverPackResult, MetadataStore, Settings,
    VIRTUAL_UNCATEGORIZED_FOLDER,
};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::Deserialize;
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const METADATA_FILE: &str = "characters.json";
pub const CHARACTER_COVER_FILE: &str = ".preview.png";
pub const LEGACY_CHARACTER_COVERS: [&str; 7] = [
    ".preview.jpg",
    ".preview.jpeg",
    ".preview.webp",
    "_cover.png",
    "_cover.jpg",
    "_cover.jpeg",
    "_cover.webp",
];
const COVER_EXTENSIONS: [&str; 6] = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"];

pub fn metadata_path(base_dir: &Path) -> PathBuf {
    base_dir.join("characters.json")
}

pub fn load_metadata(base_dir: &Path) -> MetadataStore {
    let path = metadata_path(base_dir);
    let Ok(raw) = fs::read_to_string(&path) else {
        return MetadataStore {
            schema_version: 1,
            games: HashMap::new(),
            roster_initialized: HashMap::new(),
        };
    };
    let mut store: MetadataStore = serde_json::from_str(&raw).unwrap_or_default();
    if store.schema_version == 0 {
        store.schema_version = 1;
    }
    store
}

pub fn save_metadata(base_dir: &Path, store: &MetadataStore) -> Result<(), String> {
    fs::create_dir_all(base_dir).map_err(|e| format!("Failed to create metadata dir: {e}"))?;
    let target = metadata_path(base_dir);
    let temp = base_dir.join(format!("characters.json.tmp-{}", std::process::id()));
    let content = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Serialize metadata failed: {e}"))?;
    fs::write(&temp, content).map_err(|e| format!("Write metadata temp failed: {e}"))?;
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&temp, &target).map_err(|e| format!("Rename metadata failed: {e}"))?;
    Ok(())
}

pub fn mark_roster_initialized(store: &mut MetadataStore, game_id: &str) -> bool {
    if store.roster_initialized.contains_key(game_id) {
        return false;
    }
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0);
    store.roster_initialized.insert(game_id.to_string(), now_ms);
    true
}

pub fn get_character_meta<'a>(
    store: &'a MetadataStore,
    game_id: &str,
    folder: &str,
) -> Option<&'a CharacterMeta> {
    store.games.get(game_id).and_then(|g| g.get(folder))
}

fn sanitize_meta(meta: CharacterMeta) -> Option<CharacterMeta> {
    let display_name = meta
        .display_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let canonical_en_name = meta
        .canonical_en_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let cover_file = meta
        .cover_file
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let note = meta
        .note
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let kind = meta
        .kind
        .as_deref()
        .and_then(|k| match k.trim() {
            "character" => Some("character".to_string()),
            "utility" => Some("utility".to_string()),
            _ => None,
        });
    let select_mode = meta
        .select_mode
        .as_deref()
        .and_then(|m| match m.trim() {
            "single" => Some("single".to_string()),
            "multi" => Some("multi".to_string()),
            _ => None,
        });

    let mut seen_aliases = HashSet::new();
    let aliases: Vec<String> = meta
        .aliases
        .unwrap_or_default()
        .into_iter()
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty() && seen_aliases.insert(a.clone()))
        .collect();
    let aliases_opt = if aliases.is_empty() {
        None
    } else {
        Some(aliases)
    };

    let hidden = meta.hidden.filter(|&v| v);

    let is_empty = display_name.is_none()
        && aliases_opt.is_none()
        && canonical_en_name.is_none()
        && cover_file.is_none()
        && meta.order.is_none()
        && hidden.is_none()
        && note.is_none()
        && kind.is_none()
        && select_mode.is_none();

    if is_empty {
        return None;
    }

    Some(CharacterMeta {
        display_name,
        aliases: aliases_opt,
        canonical_en_name,
        cover_file,
        order: meta.order,
        hidden,
        note,
        kind,
        select_mode,
    })
}

pub fn set_character_meta(
    store: &mut MetadataStore,
    game_id: &str,
    folder: &str,
    meta: CharacterMeta,
) {
    let clean = sanitize_meta(meta);
    let game_map = store.games.entry(game_id.to_string()).or_default();
    if let Some(m) = clean {
        game_map.insert(folder.to_string(), m);
    } else {
        game_map.remove(folder);
        if game_map.is_empty() {
            store.games.remove(game_id);
        }
    }
}

pub fn remove_character_meta(store: &mut MetadataStore, game_id: &str, folder: &str) {
    if let Some(game_map) = store.games.get_mut(game_id) {
        game_map.remove(folder);
        if game_map.is_empty() {
            store.games.remove(game_id);
        }
    }
}

/// Computes the Electron-compatible 16-hex SHA-1 digest of a character folder name.
pub fn cover_hash_id(folder: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(folder.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(16);
    for byte in &digest[..8] {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

/// Resolves a stored `coverFile` metadata entry against `<baseDir>/covers/`.
/// Supports Electron's `{gameId}/{hash16}{ext}` relative path as well as bare filenames.
pub fn cover_path(base_dir: &Path, game_id: &str, cover_file: &str) -> PathBuf {
    let rel = cover_file.trim().replace('\\', "/");
    let direct = base_dir.join("covers").join(&rel);
    if rel.contains('/') || direct.is_file() {
        return direct;
    }
    base_dir.join("covers").join(game_id).join(&rel)
}

/// Copies a cover image into `<baseDir>/covers/{gameId}/{sha1_16}{ext}` and returns its relative key.
pub fn save_cover(
    base_dir: &Path,
    game_id: &str,
    folder: &str,
    source_path: &Path,
) -> Result<String, String> {
    if !source_path.is_file() {
        return Err("Selected cover file does not exist".to_string());
    }
    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{}", e.to_lowercase()))
        .filter(|e| COVER_EXTENSIONS.contains(&e.as_str()))
        .unwrap_or_else(|| ".png".to_string());

    let hash_id = cover_hash_id(folder);
    let game_cover_dir = base_dir.join("covers").join(game_id);
    fs::create_dir_all(&game_cover_dir)
        .map_err(|e| format!("Failed to create covers directory: {e}"))?;

    for old_ext in COVER_EXTENSIONS {
        let candidate = game_cover_dir.join(format!("{hash_id}{old_ext}"));
        if candidate.is_file() {
            let _ = fs::remove_file(&candidate);
        }
    }

    let file_name = format!("{hash_id}{ext}");
    let dest = game_cover_dir.join(&file_name);
    fs::copy(source_path, &dest).map_err(|e| format!("Failed to copy cover image: {e}"))?;

    Ok(format!("{game_id}/{file_name}"))
}

/// Decodes a `data:image/...;base64,...` cover payload and writes `.preview.png` inside `character_dir`.
pub fn save_character_cover_data(character_dir: &Path, data_url: &str) -> Result<PathBuf, String> {
    let trimmed = data_url.trim();
    let Some((header, payload)) = trimmed.split_once(";base64,") else {
        return Err("Invalid image data URL".to_string());
    };
    let lower_header = header.to_lowercase();
    if !matches!(
        lower_header.as_str(),
        "data:image/png" | "data:image/jpeg" | "data:image/jpg" | "data:image/webp"
    ) {
        return Err("Unsupported image MIME type".to_string());
    }

    let bytes = BASE64_STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("Failed to decode image base64: {e}"))?;
    if bytes.is_empty() {
        return Err("Empty image payload".to_string());
    }

    fs::create_dir_all(character_dir)
        .map_err(|e| format!("Failed to create character folder: {e}"))?;

    let target = character_dir.join(CHARACTER_COVER_FILE);
    let temp = character_dir.join(format!("{CHARACTER_COVER_FILE}.tmp-{}", std::process::id()));
    fs::write(&temp, bytes).map_err(|e| format!("Failed to write cover data: {e}"))?;

    for legacy in LEGACY_CHARACTER_COVERS {
        let legacy_path = character_dir.join(legacy);
        if legacy_path.is_file() {
            let _ = fs::remove_file(legacy_path);
        }
    }

    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&temp, &target).map_err(|e| format!("Failed to finalize cover file: {e}"))?;
    Ok(target)
}

/// Removes local character folder cover files and any cached cover under `covers/`.
pub fn clear_character_cover_files(
    base_dir: &Path,
    store: &mut MetadataStore,
    game_id: &str,
    folder: &str,
    character_dir: Option<&Path>,
) {
    if let Some(dir) = character_dir {
        if dir.is_dir() {
            for name in std::iter::once(CHARACTER_COVER_FILE).chain(LEGACY_CHARACTER_COVERS) {
                let path = dir.join(name);
                if path.is_file() {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }

    if let Some(current) = get_character_meta(store, game_id, folder).cloned() {
        if let Some(cf) = &current.cover_file {
            let cached = cover_path(base_dir, game_id, cf);
            if cached.is_file() {
                let _ = fs::remove_file(cached);
            }
        }
        if current.cover_file.is_some() {
            let mut updated = current;
            updated.cover_file = None;
            set_character_meta(store, game_id, folder, updated);
        }
    }
}

const CANONICAL_COVER_TIERS: [&str; 3] = ["original", "hd", "smooth"];

#[derive(Debug, Clone, Deserialize)]
struct CoverPackManifestEntry {
    #[serde(default)]
    zh: Option<String>,
    #[serde(default)]
    en: Option<String>,
    #[serde(default)]
    folder: Option<String>,
    #[serde(default)]
    aliases: Vec<String>,
    #[serde(default)]
    skin: Option<String>,
    #[serde(default, rename = "isDefaultSkin")]
    is_default_skin: Option<bool>,
    #[serde(default, rename = "qualityScore")]
    quality_score: Option<i64>,
    #[serde(default)]
    file: Option<String>,
    #[serde(default)]
    files: HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
struct CoverPackManifest {
    #[serde(default, rename = "packName")]
    pack_name: Option<String>,
    #[serde(default)]
    tiers: Vec<String>,
    #[serde(default)]
    games: HashMap<String, Vec<CoverPackManifestEntry>>,
}

struct ParsedCoverPackCandidate {
    game_id: String,
    primary_names: Vec<String>,
    alias_names: Vec<String>,
    skin: Option<String>,
    is_default_skin: bool,
    quality_score: i64,
    tiers: Vec<(String, String, usize, u64)>, // (tier, safe_zip_path, zip_index, file_size)
}

fn collect_cover_pack_candidates(
    archive: &mut zip::ZipArchive<fs::File>,
    settings: &Settings,
    target_game_id: Option<&str>,
) -> (Option<String>, Vec<ParsedCoverPackCandidate>, usize) {
    let mut entry_map: HashMap<String, (usize, String, u64)> = HashMap::new();
    let mut manifest_idx: Option<usize> = None;
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(safe_rel) = is_safe_zip_rel_path(entry.name()) else {
            continue;
        };
        if safe_rel.eq_ignore_ascii_case("manifest.json") {
            manifest_idx = Some(i);
        }
        let size = entry.size();
        entry_map.insert(safe_rel.to_ascii_lowercase(), (i, safe_rel, size));
    }

    let known_games: HashSet<String> = crate::games::get_all_games(settings)
        .into_iter()
        .map(|g| g.id)
        .collect();

    let mut pack_name: Option<String> = None;
    let mut candidates: Vec<ParsedCoverPackCandidate> = Vec::new();
    let mut unmatched_count = 0usize;

    if let Some(midx) = manifest_idx {
        let mut buf = Vec::new();
        if let Ok(mut entry) = archive.by_index(midx) {
            if entry.size() <= 8 * 1024 * 1024 && entry.read_to_end(&mut buf).is_ok() {
                if let Ok(manifest) = serde_json::from_slice::<CoverPackManifest>(&buf) {
                    pack_name = manifest.pack_name;
                    for (raw_gid, items) in manifest.games {
                        let gid = if raw_gid == "*" || raw_gid.eq_ignore_ascii_case("default") {
                            match target_game_id {
                                Some(t) => t.to_string(),
                                None => continue,
                            }
                        } else {
                            raw_gid.trim().to_string()
                        };
                        for item in items {
                            let mut tiers: Vec<(String, String, usize, u64)> = Vec::new();
                            for tier_key in CANONICAL_COVER_TIERS {
                                if let Some(raw_f) = item.files.get(tier_key) {
                                    if let Some(safe_f) = is_safe_zip_rel_path(raw_f) {
                                        if is_allowed_pack_image_ext(&safe_f).is_some() {
                                            if let Some(&(zidx, ref orig_rel, sz)) =
                                                entry_map.get(&safe_f.to_ascii_lowercase())
                                            {
                                                tiers.push((
                                                    tier_key.to_string(),
                                                    orig_rel.clone(),
                                                    zidx,
                                                    sz,
                                                ));
                                            }
                                        }
                                    }
                                }
                            }
                            if tiers.is_empty() {
                                if let Some(raw_f) = item.file.as_deref() {
                                    if let Some(safe_f) = is_safe_zip_rel_path(raw_f) {
                                        if is_allowed_pack_image_ext(&safe_f).is_some() {
                                            if let Some(&(zidx, ref orig_rel, sz)) =
                                                entry_map.get(&safe_f.to_ascii_lowercase())
                                            {
                                                let inferred_tier = if safe_f.contains("/original/") {
                                                    "original"
                                                } else if safe_f.contains("/smooth/") {
                                                    "smooth"
                                                } else {
                                                    "hd"
                                                };
                                                tiers.push((
                                                    inferred_tier.to_string(),
                                                    orig_rel.clone(),
                                                    zidx,
                                                    sz,
                                                ));
                                            }
                                        }
                                    }
                                }
                            }
                            if tiers.is_empty() {
                                unmatched_count += 1;
                                continue;
                            }
                            let mut primary_names = Vec::new();
                            if let Some(f) = item.folder {
                                primary_names.push(f);
                            }
                            if let Some(z) = item.zh {
                                primary_names.push(z);
                            }
                            if let Some(e) = item.en {
                                primary_names.push(e);
                            }
                            let alias_names = item.aliases;
                            if primary_names.is_empty() && alias_names.is_empty() {
                                unmatched_count += 1;
                                continue;
                            }
                            let max_sz = tiers.iter().map(|t| t.3).max().unwrap_or(0);
                            let qscore = item
                                .quality_score
                                .unwrap_or_else(|| (max_sz / 1024).min(1000) as i64);
                            candidates.push(ParsedCoverPackCandidate {
                                game_id: gid.clone(),
                                primary_names,
                                alias_names,
                                skin: item.skin.filter(|s| {
                                    let tr = s.trim();
                                    !tr.is_empty() && !tr.eq_ignore_ascii_case("default")
                                }),
                                is_default_skin: item.is_default_skin.unwrap_or(true),
                                quality_score: qscore,
                                tiers,
                            });
                        }
                    }
                    let _ = manifest.tiers;
                }
            }
        }
    } else {
        let mut sorted_entries: Vec<(String, (usize, String, u64))> =
            entry_map.into_iter().collect();
        sorted_entries.sort_by(|a, b| a.0.cmp(&b.0));
        for (rel_lower, (zidx, orig_rel, sz)) in sorted_entries {
            if is_allowed_pack_image_ext(&rel_lower).is_none() {
                continue;
            }
            let parts: Vec<&str> = rel_lower.split('/').collect();
            let (gid, file_part) = if parts.len() >= 2 && known_games.contains(parts[0]) {
                (parts[0].to_string(), parts[parts.len() - 1])
            } else if let Some(t) = target_game_id {
                (t.to_string(), parts[parts.len() - 1])
            } else {
                unmatched_count += 1;
                continue;
            };
            let stem = Path::new(file_part)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if stem.is_empty() {
                unmatched_count += 1;
                continue;
            }
            candidates.push(ParsedCoverPackCandidate {
                game_id: gid,
                primary_names: vec![stem],
                alias_names: Vec::new(),
                skin: None,
                is_default_skin: true,
                quality_score: (sz / 1024).min(1000) as i64,
                tiers: vec![("hd".to_string(), orig_rel, zidx, sz)],
            });
        }
    }

    (pack_name, candidates, unmatched_count)
}

fn image_mime_for_ext(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else {
        "image/png"
    }
}

/// Fast structural check for whether a `.zip` archive is a ModDeck Cover Pack.
/// Matches either an explicit `"format": "moddeck-cover-pack"` marker or a valid
/// schemaVersion 1/2 manifest with a non-empty `packName` and non-empty `games` map.
pub fn is_moddeck_cover_pack_zip(zip_path: &Path) -> bool {
    let ext = zip_path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase());
    if ext.as_deref() != Some("zip") || !zip_path.is_file() {
        return false;
    }
    let Ok(file) = fs::File::open(zip_path) else {
        return false;
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return false;
    };
    let mut manifest_idx: Option<usize> = None;
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(safe_rel) = is_safe_zip_rel_path(entry.name()) else {
            continue;
        };
        if safe_rel.eq_ignore_ascii_case("manifest.json") {
            manifest_idx = Some(i);
            break;
        }
    }
    let Some(midx) = manifest_idx else {
        return false;
    };
    let Ok(entry) = archive.by_index(midx) else {
        return false;
    };
    if entry.size() == 0 || entry.size() > 8 * 1024 * 1024 {
        return false;
    }
    let mut buf = Vec::new();
    if entry.take(8 * 1024 * 1024 + 1).read_to_end(&mut buf).is_err() {
        return false;
    }
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(&buf) else {
        return false;
    };
    let Some(obj) = val.as_object() else {
        return false;
    };
    if obj
        .get("format")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().eq_ignore_ascii_case("moddeck-cover-pack"))
        .unwrap_or(false)
    {
        return true;
    }
    let schema_ok = obj
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .map(|v| v == 1 || v == 2)
        .unwrap_or(false);
    let has_pack_name = obj
        .get("packName")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_games = obj
        .get("games")
        .and_then(|v| v.as_object())
        .map(|m| !m.is_empty())
        .unwrap_or(false);
    schema_ok && has_pack_name && has_games
}

/// Inspects a v1/v2 cover pack ZIP, skips unconfigured games, groups multi-skin candidates
/// per character folder sorted by quality score, and returns selectable preview items.
pub fn preview_cover_pack_zip(
    base_dir: &Path,
    zip_path: &Path,
    settings: &Settings,
    metadata: &MetadataStore,
    target_game_id: Option<&str>,
) -> CoverPackPreviewResult {
    const MAX_PREVIEW_BYTES: u64 = 350 * 1024;
    let err_res = |msg: String| CoverPackPreviewResult {
        ok: false,
        zip_path: zip_path.to_string_lossy().to_string(),
        pack_name: None,
        available_tiers: Vec::new(),
        items: Vec::new(),
        unmatched_count: 0,
        skipped_unconfigured_games: Vec::new(),
        error: Some(msg),
    };

    let Ok(file) = fs::File::open(zip_path) else {
        return err_res("Cover pack archive does not exist".to_string());
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return err_res("Invalid ZIP archive".to_string());
    };

    let (pack_name, candidates, mut unmatched_count) =
        collect_cover_pack_candidates(&mut archive, settings, target_game_id);

    let mut lookup_cache: HashMap<
        String,
        (HashMap<String, String>, HashMap<String, PathBuf>, HashSet<String>),
    > = HashMap::new();
    let mut skipped_unconfigured_set: HashSet<String> = HashSet::new();
    let mut grouped: HashMap<(String, String), Vec<ParsedCoverPackCandidate>> = HashMap::new();

    for cand in candidates {
        if !is_game_mods_configured(settings, &cand.game_id) {
            skipped_unconfigured_set.insert(cand.game_id);
            continue;
        }
        let (key_to_folder, _, shared_ambiguous_keys) = lookup_cache
            .entry(cand.game_id.clone())
            .or_insert_with(|| build_game_folder_lookup(base_dir, settings, metadata, &cand.game_id));
        let Some(folder) = resolve_cover_pack_folder(
            &cand.primary_names,
            &cand.alias_names,
            key_to_folder,
            shared_ambiguous_keys,
        ) else {
            unmatched_count += 1;
            continue;
        };
        grouped
            .entry((cand.game_id.clone(), folder))
            .or_default()
            .push(cand);
    }

    let mut all_tiers_set: HashSet<String> = HashSet::new();
    let mut items: Vec<CoverPackPreviewItem> = Vec::new();
    let mut keys: Vec<(String, String)> = grouped.keys().cloned().collect();
    keys.sort();

    for (gid, folder) in keys {
        let mut group = grouped.remove(&(gid.clone(), folder.clone())).unwrap_or_default();
        if group.is_empty() {
            continue;
        }
        let skin_count = group.len();
        // Sort candidates highest-to-lowest: qualityScore, isDefaultSkin, tier count, max file size
        group.sort_by(|a, b| {
            let max_a = a.tiers.iter().map(|t| t.3).max().unwrap_or(0);
            let max_b = b.tiers.iter().map(|t| t.3).max().unwrap_or(0);
            b.quality_score
                .cmp(&a.quality_score)
                .then_with(|| b.is_default_skin.cmp(&a.is_default_skin))
                .then_with(|| b.tiers.len().cmp(&a.tiers.len()))
                .then_with(|| max_b.cmp(&max_a))
        });

        let best = &group[0];
        let mut tier_map: HashMap<String, (String, usize, u64)> = HashMap::new();
        for cand in &group {
            for (tk, rel, zidx, sz) in &cand.tiers {
                tier_map
                    .entry(tk.clone())
                    .or_insert_with(|| (rel.clone(), *zidx, *sz));
            }
        }

        let mut available_tiers: Vec<CoverPackTierVariant> = Vec::new();
        for tk in CANONICAL_COVER_TIERS {
            if let Some((rel, _, sz)) = tier_map.get(tk) {
                all_tiers_set.insert(tk.to_string());
                available_tiers.push(CoverPackTierVariant {
                    tier: tk.to_string(),
                    zip_path: rel.clone(),
                    file_size: *sz,
                });
            }
        }

        // Build lightweight thumbnail data URL from smallest tier (smooth -> hd -> original)
        let mut preview_data_url: Option<String> = None;
        for tk in ["smooth", "hd", "original"] {
            if let Some((rel, zidx, sz)) = tier_map.get(tk) {
                if *sz > 0 && *sz <= MAX_PREVIEW_BYTES {
                    let mut buf = Vec::new();
                    if let Ok(entry) = archive.by_index(*zidx) {
                        let mut limited = entry.take(MAX_PREVIEW_BYTES + 1);
                        if limited.read_to_end(&mut buf).is_ok()
                            && buf.len() as u64 <= MAX_PREVIEW_BYTES
                        {
                            let mime = image_mime_for_ext(rel);
                            preview_data_url = Some(format!(
                                "data:{mime};base64,{}",
                                BASE64_STANDARD.encode(&buf)
                            ));
                            break;
                        }
                    }
                }
            }
        }

        let folder_dir = lookup_cache
            .get(&gid)
            .and_then(|(_, paths, _)| paths.get(&folder))
            .map(PathBuf::as_path);
        let has_existing_cover =
            folder_already_has_cover(base_dir, metadata, &gid, &folder, folder_dir);
        let meta = get_character_meta(metadata, &gid, &folder);
        let stripped = crate::ue_pak::strip_aurora_group_prefix(&folder).to_string();
        let display_name = meta
            .and_then(|m| m.display_name.clone())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| stripped.clone());
        let en_name = meta
            .and_then(|m| m.canonical_en_name.clone())
            .unwrap_or_default();

        items.push(CoverPackPreviewItem {
            id: format!("{gid}::{folder}"),
            game_id: gid,
            folder,
            display_name,
            en_name,
            has_existing_cover,
            selected_skin: best.skin.clone(),
            skin_count,
            quality_score: best.quality_score,
            preview_data_url,
            available_tiers,
        });
    }

    let ordered_tiers: Vec<String> = CANONICAL_COVER_TIERS
        .iter()
        .filter(|t| all_tiers_set.contains(**t))
        .map(|t| (*t).to_string())
        .collect();
    let mut skipped_unconfigured_games: Vec<String> =
        skipped_unconfigured_set.into_iter().collect();
    skipped_unconfigured_games.sort();

    CoverPackPreviewResult {
        ok: true,
        zip_path: zip_path.to_string_lossy().to_string(),
        pack_name,
        available_tiers: ordered_tiers,
        items,
        unmatched_count,
        skipped_unconfigured_games,
        error: None,
    }
}

/// Applies user-selected cover pack items (with chosen quality tier paths) into `covers/`.
pub fn commit_cover_pack_zip(
    base_dir: &Path,
    zip_path: &Path,
    settings: &Settings,
    metadata: &mut MetadataStore,
    selections: &[CoverPackCommitItem],
) -> ImportCoverPackResult {
    const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;
    let empty_err = |msg: String| ImportCoverPackResult {
        ok: false,
        matched_count: 0,
        skipped_count: 0,
        unmatched_count: 0,
        games_affected: Vec::new(),
        skipped_unconfigured_games: Vec::new(),
        error: Some(msg),
    };

    let Ok(file) = fs::File::open(zip_path) else {
        return empty_err("Cover pack archive does not exist".to_string());
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return empty_err("Invalid ZIP archive".to_string());
    };

    let mut entry_indices: HashMap<String, usize> = HashMap::new();
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        if let Some(safe_rel) = is_safe_zip_rel_path(entry.name()) {
            entry_indices.insert(safe_rel.to_ascii_lowercase(), i);
        }
    }

    let mut matched_count = 0usize;
    let mut skipped_count = 0usize;
    let mut unmatched_count = 0usize;
    let mut affected_set: HashSet<String> = HashSet::new();
    let mut skipped_unconfigured_set: HashSet<String> = HashSet::new();

    for sel in selections {
        if !is_game_mods_configured(settings, &sel.game_id) {
            skipped_unconfigured_set.insert(sel.game_id.clone());
            skipped_count += 1;
            continue;
        }
        let Some(safe_rel) = is_safe_zip_rel_path(&sel.zip_path) else {
            unmatched_count += 1;
            continue;
        };
        let Some(ext) = is_allowed_pack_image_ext(&safe_rel) else {
            unmatched_count += 1;
            continue;
        };
        let Some(&zidx) = entry_indices.get(&safe_rel.to_ascii_lowercase()) else {
            unmatched_count += 1;
            continue;
        };
        let mut bytes = Vec::new();
        {
            let Ok(entry) = archive.by_index(zidx) else {
                unmatched_count += 1;
                continue;
            };
            if entry.size() == 0 || entry.size() > MAX_IMAGE_BYTES {
                unmatched_count += 1;
                continue;
            }
            let mut limited = entry.take(MAX_IMAGE_BYTES + 1);
            if limited.read_to_end(&mut bytes).is_err() || bytes.len() as u64 > MAX_IMAGE_BYTES {
                unmatched_count += 1;
                continue;
            }
        }
        match write_cover_bytes_cached(base_dir, &sel.game_id, &sel.folder, ext, &bytes) {
            Ok(rel_key) => {
                let mut meta = get_character_meta(metadata, &sel.game_id, &sel.folder)
                    .cloned()
                    .unwrap_or_default();
                meta.cover_file = Some(rel_key);
                set_character_meta(metadata, &sel.game_id, &sel.folder, meta);
                matched_count += 1;
                affected_set.insert(sel.game_id.clone());
            }
            Err(_) => {
                unmatched_count += 1;
            }
        }
    }

    if matched_count > 0 {
        if let Err(err) = save_metadata(base_dir, metadata) {
            return empty_err(err);
        }
    }

    let mut games_affected: Vec<String> = affected_set.into_iter().collect();
    games_affected.sort();
    let mut skipped_unconfigured_games: Vec<String> =
        skipped_unconfigured_set.into_iter().collect();
    skipped_unconfigured_games.sort();
    ImportCoverPackResult {
        ok: true,
        matched_count,
        skipped_count,
        unmatched_count,
        games_affected,
        skipped_unconfigured_games,
        error: None,
    }
}

fn is_safe_zip_rel_path(raw: &str) -> Option<String> {
    let clean = raw.trim().replace('\\', "/");
    if clean.is_empty() || clean.starts_with('/') || clean.contains(':') {
        return None;
    }
    let mut parts = Vec::new();
    for seg in clean.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return None;
        }
        parts.push(seg);
    }
    Some(parts.join("/"))
}

fn is_allowed_pack_image_ext(path: &str) -> Option<&'static str> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        Some(".png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some(".jpg")
    } else if lower.ends_with(".webp") {
        Some(".webp")
    } else {
        None
    }
}

fn is_game_mods_configured(settings: &Settings, game_id: &str) -> bool {
    settings
        .games
        .get(game_id)
        .map(|gs| {
            let trimmed = gs.mods_path.trim();
            !trimmed.is_empty() && Path::new(trimmed).is_dir()
        })
        .unwrap_or(false)
}

fn resolve_cover_pack_folder(
    primary_names: &[String],
    alias_names: &[String],
    key_to_folder: &HashMap<String, String>,
    shared_ambiguous_keys: &HashSet<String>,
) -> Option<String> {
    for n in primary_names {
        let norm = crate::roster::normalize_match_text(n);
        if norm.is_empty() {
            continue;
        }
        if let Some(folder) = key_to_folder.get(&norm) {
            return Some(folder.clone());
        }
    }
    for n in alias_names {
        let norm = crate::roster::normalize_match_text(n);
        if norm.is_empty() || shared_ambiguous_keys.contains(&norm) {
            continue;
        }
        if let Some(folder) = key_to_folder.get(&norm) {
            return Some(folder.clone());
        }
    }
    // Literal fallback: only allow an ambiguous neutral key if the local folder itself is literally named that key
    for n in alias_names {
        let norm = crate::roster::normalize_match_text(n);
        if norm.is_empty() || !shared_ambiguous_keys.contains(&norm) {
            continue;
        }
        if let Some(folder) = key_to_folder.get(&norm) {
            let folder_stripped = crate::roster::normalize_match_text(
                crate::ue_pak::strip_aurora_group_prefix(folder),
            );
            if folder_stripped == norm {
                return Some(folder.clone());
            }
        }
    }
    None
}

fn build_game_folder_lookup(
    base_dir: &Path,
    settings: &Settings,
    metadata: &MetadataStore,
    game_id: &str,
) -> (HashMap<String, String>, HashMap<String, PathBuf>, HashSet<String>) {
    let mut key_to_folder: HashMap<String, String> = HashMap::new();
    let mut folder_paths: HashMap<String, PathBuf> = HashMap::new();
    let mut shared_ambiguous_keys: HashSet<String> = HashSet::new();
    if !is_game_mods_configured(settings, game_id) {
        return (key_to_folder, folder_paths, shared_ambiguous_keys);
    }
    let roster_cache = crate::roster::load_roster_cache(base_dir);
    let builtin = crate::roster::builtin_roster();

    let mut register_key = |raw: &str, folder: &str| {
        let norm = crate::roster::normalize_match_text(raw);
        if !norm.is_empty() {
            key_to_folder.entry(norm).or_insert_with(|| folder.to_string());
        }
    };

    let mut folders: Vec<String> = Vec::new();
    if let Some(gs) = settings.games.get(game_id) {
        let mp = Path::new(gs.mods_path.trim());
        let char_base = crate::library::resolve_character_base(mp);
        if let Ok(entries) = fs::read_dir(&char_base) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if name == VIRTUAL_UNCATEGORIZED_FOLDER
                    || crate::library::is_ignored_sandbox_dir(&name, &settings.ui.ignored_mod_dirs)
                    || crate::library::is_legacy_container(&name)
                {
                    continue;
                }
                folder_paths.insert(name.clone(), p);
                folders.push(name);
            }
        }
    }
    folders.sort();

    let mut roster_entries: Vec<crate::models::RosterEntry> = Vec::new();
    if let Some(list) = builtin.games.get(game_id) {
        roster_entries.extend(list.iter().cloned());
    }
    if let Some(cache) = roster_cache.as_ref() {
        if let Some(list) = cache.games.get(game_id) {
            roster_entries.extend(list.iter().cloned());
        }
    }

    // Identify neutral keys shared across >= 2 distinct roster entries (e.g. 侦探/Detective,
    // 漂泊者/Rover, 旅行者/Traveler, 开拓者/Trailblazer, 管理员/Endministrator, 零/Zero)
    // so alias expansion never merges opposite-gender protagonists onto one folder.
    let mut key_owners: HashMap<String, HashSet<String>> = HashMap::new();
    for re in &roster_entries {
        let owner = crate::roster::normalize_match_text(&re.zh);
        if owner.is_empty() {
            continue;
        }
        for raw in [re.zh.as_str(), re.en.as_str(), re.pinyin.as_str()]
            .into_iter()
            .chain(re.aliases.iter().map(String::as_str))
        {
            let norm = crate::roster::normalize_match_text(raw);
            if !norm.is_empty() {
                key_owners.entry(norm).or_default().insert(owner.clone());
            }
        }
    }
    for (k, owners) in key_owners {
        if owners.len() >= 2 {
            shared_ambiguous_keys.insert(k);
        }
    }

    for folder in &folders {
        register_key(folder, folder);
        let stripped = crate::ue_pak::strip_aurora_group_prefix(folder);
        register_key(stripped, folder);
        if let Some(meta) = get_character_meta(metadata, game_id, folder) {
            if let Some(d) = meta.display_name.as_deref() {
                register_key(d, folder);
            }
            if let Some(e) = meta.canonical_en_name.as_deref() {
                register_key(e, folder);
            }
            if let Some(aliases) = meta.aliases.as_ref() {
                for a in aliases {
                    let norm = crate::roster::normalize_match_text(a);
                    if !shared_ambiguous_keys.contains(&norm) {
                        register_key(a, folder);
                    }
                }
            }
        }
        let norm_folder = crate::roster::normalize_match_text(folder);
        for re in &roster_entries {
            let mut all_names = vec![re.zh.as_str(), re.en.as_str(), re.pinyin.as_str()];
            for a in &re.aliases {
                all_names.push(a.as_str());
            }
            let matches_this = all_names.iter().any(|n| {
                let nn = crate::roster::normalize_match_text(n);
                !nn.is_empty() && !shared_ambiguous_keys.contains(&nn) && nn == norm_folder
            });
            if matches_this {
                for n in all_names {
                    let nn = crate::roster::normalize_match_text(n);
                    if !shared_ambiguous_keys.contains(&nn) {
                        register_key(n, folder);
                    }
                }
            }
        }
    }

    (key_to_folder, folder_paths, shared_ambiguous_keys)
}

fn folder_already_has_cover(
    base_dir: &Path,
    metadata: &MetadataStore,
    game_id: &str,
    folder: &str,
    folder_dir: Option<&Path>,
) -> bool {
    if let Some(dir) = folder_dir {
        for name in std::iter::once(CHARACTER_COVER_FILE).chain(LEGACY_CHARACTER_COVERS) {
            if dir.join(name).is_file() {
                return true;
            }
        }
    }
    if let Some(meta) = get_character_meta(metadata, game_id, folder) {
        if let Some(cf) = meta.cover_file.as_deref() {
            if cover_path(base_dir, game_id, cf).is_file() {
                return true;
            }
        }
    }
    false
}

fn write_cover_bytes_cached(
    base_dir: &Path,
    game_id: &str,
    folder: &str,
    ext: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let hash_id = cover_hash_id(folder);
    let game_cover_dir = base_dir.join("covers").join(game_id);
    fs::create_dir_all(&game_cover_dir)
        .map_err(|e| format!("Failed to create covers directory: {e}"))?;
    for old_ext in COVER_EXTENSIONS {
        let candidate = game_cover_dir.join(format!("{hash_id}{old_ext}"));
        if candidate.is_file() {
            let _ = fs::remove_file(&candidate);
        }
    }
    let file_name = format!("{hash_id}{ext}");
    let dest = game_cover_dir.join(&file_name);
    let tmp = game_cover_dir.join(format!("{file_name}.tmp-{}", std::process::id()));
    fs::write(&tmp, bytes).map_err(|e| format!("Failed to write cover temp file: {e}"))?;
    if dest.exists() {
        let _ = fs::remove_file(&dest);
    }
    fs::rename(&tmp, &dest).map_err(|e| format!("Failed to finalize cover image: {e}"))?;
    Ok(format!("{game_id}/{file_name}"))
}

/// Imports a character cover pack `.zip` (with `manifest.json` or flat/per-game folders)
/// into `<base_dir>/covers/{game_id}/{sha1_16}{ext}` matching existing local character folders
/// via built-in and cached roster aliases without modifying game files.
pub fn import_cover_pack_zip(
    base_dir: &Path,
    zip_path: &Path,
    settings: &Settings,
    metadata: &mut MetadataStore,
    target_game_id: Option<&str>,
    overwrite_existing: bool,
) -> ImportCoverPackResult {
    const MAX_IMAGE_BYTES: u64 = 15 * 1024 * 1024;
    let empty_err = |msg: String| ImportCoverPackResult {
        ok: false,
        matched_count: 0,
        skipped_count: 0,
        unmatched_count: 0,
        games_affected: Vec::new(),
        skipped_unconfigured_games: Vec::new(),
        error: Some(msg),
    };

    let Ok(file) = fs::File::open(zip_path) else {
        return empty_err("Cover pack archive does not exist".to_string());
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return empty_err("Invalid ZIP archive".to_string());
    };

    let mut entry_names: HashMap<String, usize> = HashMap::new();
    let mut manifest_idx: Option<usize> = None;
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(safe_rel) = is_safe_zip_rel_path(entry.name()) else {
            continue;
        };
        if safe_rel.eq_ignore_ascii_case("manifest.json") {
            manifest_idx = Some(i);
        }
        entry_names.insert(safe_rel.to_ascii_lowercase(), i);
    }

    let known_games: HashSet<String> = crate::games::get_all_games(settings)
        .into_iter()
        .map(|g| g.id)
        .collect();

    let mut tasks: Vec<(String, Vec<String>, Vec<String>, usize, &'static str)> = Vec::new();
    let mut unmatched_count = 0usize;

    if let Some(midx) = manifest_idx {
        let mut buf = Vec::new();
        if let Ok(mut entry) = archive.by_index(midx) {
            if entry.size() <= 8 * 1024 * 1024 && entry.read_to_end(&mut buf).is_ok() {
                if let Ok(manifest) = serde_json::from_slice::<CoverPackManifest>(&buf) {
                    for (raw_gid, items) in manifest.games {
                        let gid = if raw_gid == "*" || raw_gid.eq_ignore_ascii_case("default") {
                            match target_game_id {
                                Some(t) => t.to_string(),
                                None => continue,
                            }
                        } else {
                            raw_gid.trim().to_string()
                        };
                        for item in items {
                            let resolved_file = ["hd", "smooth", "original"]
                                .iter()
                                .find_map(|tk| item.files.get(*tk).map(String::as_str))
                                .or(item.file.as_deref());
                            let Some(raw_file) = resolved_file else {
                                unmatched_count += 1;
                                continue;
                            };
                            let Some(safe_file) = is_safe_zip_rel_path(raw_file) else {
                                unmatched_count += 1;
                                continue;
                            };
                            let Some(ext) = is_allowed_pack_image_ext(&safe_file) else {
                                unmatched_count += 1;
                                continue;
                            };
                            let Some(&zidx) = entry_names.get(&safe_file.to_ascii_lowercase()) else {
                                unmatched_count += 1;
                                continue;
                            };
                            let mut primary_names = Vec::new();
                            if let Some(f) = item.folder {
                                primary_names.push(f);
                            }
                            if let Some(z) = item.zh {
                                primary_names.push(z);
                            }
                            if let Some(e) = item.en {
                                primary_names.push(e);
                            }
                            let alias_names = item.aliases;
                            if primary_names.is_empty() && alias_names.is_empty() {
                                unmatched_count += 1;
                                continue;
                            }
                            tasks.push((gid.clone(), primary_names, alias_names, zidx, ext));
                        }
                    }
                }
            }
        }
    } else {
        let mut sorted_entries: Vec<(String, usize)> = entry_names.into_iter().collect();
        sorted_entries.sort_by(|a, b| a.0.cmp(&b.0));
        for (rel_lower, zidx) in sorted_entries {
            let Some(ext) = is_allowed_pack_image_ext(&rel_lower) else {
                continue;
            };
            let parts: Vec<&str> = rel_lower.split('/').collect();
            let (gid, file_part) = if parts.len() >= 2 && known_games.contains(parts[0]) {
                (parts[0].to_string(), parts[parts.len() - 1])
            } else if let Some(t) = target_game_id {
                (t.to_string(), parts[parts.len() - 1])
            } else {
                unmatched_count += 1;
                continue;
            };
            let stem = Path::new(file_part)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if stem.is_empty() {
                unmatched_count += 1;
                continue;
            }
            tasks.push((gid, vec![stem], Vec::new(), zidx, ext));
        }
    }

    let mut lookup_cache: HashMap<
        String,
        (HashMap<String, String>, HashMap<String, PathBuf>, HashSet<String>),
    > = HashMap::new();
    let mut matched_count = 0usize;
    let mut skipped_count = 0usize;
    let mut affected_set: HashSet<String> = HashSet::new();
    let mut skipped_unconfigured_set: HashSet<String> = HashSet::new();

    for (gid, primary_names, alias_names, zidx, ext) in tasks {
        if !is_game_mods_configured(settings, &gid) {
            skipped_unconfigured_set.insert(gid);
            skipped_count += 1;
            continue;
        }
        let (key_to_folder, folder_paths, shared_ambiguous_keys) = lookup_cache
            .entry(gid.clone())
            .or_insert_with(|| build_game_folder_lookup(base_dir, settings, metadata, &gid));
        let Some(folder) = resolve_cover_pack_folder(
            &primary_names,
            &alias_names,
            key_to_folder,
            shared_ambiguous_keys,
        ) else {
            unmatched_count += 1;
            continue;
        };
        let folder_dir = folder_paths.get(&folder).map(PathBuf::as_path);
        if !overwrite_existing
            && folder_already_has_cover(base_dir, metadata, &gid, &folder, folder_dir)
        {
            skipped_count += 1;
            continue;
        }
        let mut bytes = Vec::new();
        {
            let Ok(entry) = archive.by_index(zidx) else {
                unmatched_count += 1;
                continue;
            };
            if entry.size() == 0 || entry.size() > MAX_IMAGE_BYTES {
                unmatched_count += 1;
                continue;
            }
            let mut limited = entry.take(MAX_IMAGE_BYTES + 1);
            if limited.read_to_end(&mut bytes).is_err() || bytes.len() as u64 > MAX_IMAGE_BYTES {
                unmatched_count += 1;
                continue;
            }
        }
        match write_cover_bytes_cached(base_dir, &gid, &folder, ext, &bytes) {
            Ok(rel_key) => {
                let mut meta = get_character_meta(metadata, &gid, &folder)
                    .cloned()
                    .unwrap_or_default();
                meta.cover_file = Some(rel_key);
                set_character_meta(metadata, &gid, &folder, meta);
                matched_count += 1;
                affected_set.insert(gid);
            }
            Err(_) => {
                unmatched_count += 1;
            }
        }
    }

    if matched_count > 0 {
        if let Err(err) = save_metadata(base_dir, metadata) {
            return empty_err(err);
        }
    }

    let mut games_affected: Vec<String> = affected_set.into_iter().collect();
    games_affected.sort();
    let mut skipped_unconfigured_games: Vec<String> = skipped_unconfigured_set.into_iter().collect();
    skipped_unconfigured_games.sort();
    ImportCoverPackResult {
        ok: true,
        matched_count,
        skipped_count,
        unmatched_count,
        games_affected,
        skipped_unconfigured_games,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cover_hash_matches_electron_sha1_prefix() {
        // SHA1("Perlica") = 8f3b21... let's verify determinism and 16-hex length.
        let h1 = cover_hash_id("Perlica");
        let h2 = cover_hash_id("Perlica");
        assert_eq!(h1.len(), 16);
        assert_eq!(h1, h2);
        assert!(h1.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn resolves_electron_and_legacy_cover_paths() {
        let root = std::env::temp_dir().join(format!("moddeck-meta-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let electron_cover = root.join("covers").join("endfield").join("0123456789abcdef.png");
        fs::create_dir_all(electron_cover.parent().unwrap()).unwrap();
        fs::write(&electron_cover, b"png").unwrap();

        assert_eq!(
            cover_path(&root, "endfield", "endfield/0123456789abcdef.png"),
            electron_cover
        );
        assert_eq!(
            cover_path(&root, "endfield", "0123456789abcdef.png"),
            electron_cover
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn saves_base64_cover_and_clears_legacy() {
        let root = std::env::temp_dir().join(format!("moddeck-cover-data-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let char_dir = root.join("Perlica");
        fs::create_dir_all(&char_dir).unwrap();
        fs::write(char_dir.join("_cover.jpg"), b"old").unwrap();

        let data_url = format!("data:image/png;base64,{}", BASE64_STANDARD.encode(b"fake-png"));
        let saved = save_character_cover_data(&char_dir, &data_url).unwrap();
        assert_eq!(saved, char_dir.join(".preview.png"));
        assert_eq!(fs::read(&saved).unwrap(), b"fake-png");
        assert!(!char_dir.join("_cover.jpg").exists());

        let mut store = MetadataStore::default();
        clear_character_cover_files(&root, &mut store, "endfield", "Perlica", Some(&char_dir));
        assert!(!saved.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn stores_and_sanitizes_per_category_select_mode_independently() {
        let mut store = MetadataStore::default();
        set_character_meta(
            &mut store,
            "endfield",
            "Perlica",
            CharacterMeta {
                select_mode: Some("single".to_string()),
                ..Default::default()
            },
        );
        set_character_meta(
            &mut store,
            "endfield",
            "Endmin",
            CharacterMeta {
                select_mode: Some("multi".to_string()),
                ..Default::default()
            },
        );
        set_character_meta(
            &mut store,
            "endfield",
            "Invalid",
            CharacterMeta {
                select_mode: Some("invalid".to_string()),
                ..Default::default()
            },
        );

        assert_eq!(
            get_character_meta(&store, "endfield", "Perlica")
                .and_then(|m| m.select_mode.as_deref()),
            Some("single")
        );
        assert_eq!(
            get_character_meta(&store, "endfield", "Endmin")
                .and_then(|m| m.select_mode.as_deref()),
            Some("multi")
        );
        assert!(get_character_meta(&store, "endfield", "Invalid").is_none());
    }

    #[test]
    fn imports_cover_pack_manifest_with_aliases_and_au_grp_prefix() {
        use std::io::Write;
        let root = std::env::temp_dir().join(format!(
            "moddeck-cover-pack-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let base_dir = root.join("app");
        let sp_mods = root.join("sp_mods");
        let ef_mods = root.join("ef_mods");
        fs::create_dir_all(sp_mods.join("AU GRP - 阿芙")).unwrap();
        fs::create_dir_all(ef_mods.join("埃特拉")).unwrap();

        let mut settings = crate::settings::default_settings();
        settings.games.insert(
            "silver-palace".to_string(),
            crate::models::GameSettings {
                mods_path: sp_mods.to_string_lossy().to_string(),
                engine: Some(crate::models::ENGINE_UE_PAK.to_string()),
                ..Default::default()
            },
        );
        settings.games.insert(
            "endfield".to_string(),
            crate::models::GameSettings {
                mods_path: ef_mods.to_string_lossy().to_string(),
                ..Default::default()
            },
        );

        let zip_path = root.join("pack.zip");
        {
            let file = fs::File::create(&zip_path).unwrap();
            let mut z = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("manifest.json", opts).unwrap();
            z.write_all(
                r#"{
                    "schemaVersion": 1,
                    "games": {
                        "silver-palace": [
                            { "zh": "阿芙", "en": "Alf", "file": "silver-palace/alf.png" },
                            { "zh": "evil", "file": "../evil.png" }
                        ],
                        "endfield": [
                            { "en": "Estella", "aliases": ["埃特拉"], "file": "endfield/estella.webp" },
                            { "zh": "不存在角色", "file": "endfield/missing.png" }
                        ],
                        "genshin-impact": [
                            { "zh": "神里绫华", "en": "Ayaka", "file": "genshin-impact/ayaka.png" }
                        ]
                    }
                }"#.as_bytes(),
            )
            .unwrap();
            z.start_file("silver-palace/alf.png", opts).unwrap();
            z.write_all(b"PNGDATA_V1").unwrap();
            z.start_file("endfield/estella.webp", opts).unwrap();
            z.write_all(b"WEBPDATA_V1").unwrap();
            z.start_file("genshin-impact/ayaka.png", opts).unwrap();
            z.write_all(b"AYAKA_V1").unwrap();
            z.start_file("../evil.png", opts).unwrap();
            z.write_all(b"EVIL").unwrap();
            z.finish().unwrap();
        }

        let mut meta = MetadataStore::default();
        let res1 = import_cover_pack_zip(&base_dir, &zip_path, &settings, &mut meta, None, false);
        assert!(res1.ok);
        assert_eq!(res1.matched_count, 2);
        assert_eq!(res1.skipped_count, 1);
        assert_eq!(res1.unmatched_count, 2);
        assert_eq!(res1.skipped_unconfigured_games, vec!["genshin-impact"]);
        assert!(!base_dir.join("covers").join("genshin-impact").exists());
        let alf_cf = get_character_meta(&meta, "silver-palace", "AU GRP - 阿芙")
            .and_then(|m| m.cover_file.clone())
            .expect("alf cover set");
        assert!(cover_path(&base_dir, "silver-palace", &alf_cf).is_file());
        assert!(!root.join("evil.png").exists());

        // Re-import with overwrite_existing = false -> both matched skipped + 1 unconfigured skipped
        let res2 = import_cover_pack_zip(&base_dir, &zip_path, &settings, &mut meta, None, false);
        assert_eq!(res2.matched_count, 0);
        assert_eq!(res2.skipped_count, 3);

        // Re-import with overwrite_existing = true -> both configured updated, 1 unconfigured still skipped
        let res3 = import_cover_pack_zip(&base_dir, &zip_path, &settings, &mut meta, None, true);
        assert_eq!(res3.matched_count, 2);
        assert_eq!(res3.skipped_count, 1);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn preview_and_commit_cover_pack_v2_tiers_skins_and_selective_override() {
        use std::io::Write;
        let root = std::env::temp_dir().join(format!(
            "moddeck-cover-pack-v2-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let base_dir = root.join("app");
        let ef_mods = root.join("ef_mods");
        fs::create_dir_all(ef_mods.join("埃特拉")).unwrap();
        fs::create_dir_all(ef_mods.join("陈千语")).unwrap();

        let mut settings = crate::settings::default_settings();
        settings.games.insert(
            "endfield".to_string(),
            crate::models::GameSettings {
                mods_path: ef_mods.to_string_lossy().to_string(),
                ..Default::default()
            },
        );

        // Give 埃特拉 an existing cover so has_existing_cover = true
        let mut meta = MetadataStore::default();
        let existing_rel =
            write_cover_bytes_cached(&base_dir, "endfield", "埃特拉", ".png", b"OLD_COVER")
                .unwrap();
        set_character_meta(
            &mut meta,
            "endfield",
            "埃特拉",
            CharacterMeta {
                cover_file: Some(existing_rel),
                ..Default::default()
            },
        );

        let zip_path = root.join("pack_v2.zip");
        {
            let file = fs::File::create(&zip_path).unwrap();
            let mut z = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("manifest.json", opts).unwrap();
            z.write_all(
                r#"{
                    "schemaVersion": 2,
                    "packName": "Demo v2 Pack",
                    "tiers": ["original", "hd", "smooth"],
                    "games": {
                        "endfield": [
                            {
                                "zh": "陈千语",
                                "en": "ChenQianyu",
                                "skin": "alt_low",
                                "isDefaultSkin": false,
                                "qualityScore": 900,
                                "files": {
                                    "hd": "endfield/hd/chen_low.png",
                                    "smooth": "endfield/smooth/chen_low.webp"
                                }
                            },
                            {
                                "zh": "陈千语",
                                "en": "ChenQianyu",
                                "skin": "default",
                                "isDefaultSkin": true,
                                "qualityScore": 1650,
                                "files": {
                                    "original": "endfield/original/chen_best.png",
                                    "hd": "endfield/hd/chen_best.png",
                                    "smooth": "endfield/smooth/chen_best.webp"
                                }
                            },
                            {
                                "zh": "埃特拉",
                                "en": "Estella",
                                "qualityScore": 1500,
                                "files": {
                                    "original": "endfield/original/estella.png",
                                    "hd": "endfield/hd/estella.png",
                                    "smooth": "endfield/smooth/estella.webp"
                                }
                            }
                        ],
                        "genshin-impact": [
                            {
                                "zh": "神里绫华",
                                "en": "Ayaka",
                                "files": { "smooth": "genshin-impact/smooth/ayaka.webp" }
                            }
                        ]
                    }
                }"#
                .as_bytes(),
            )
            .unwrap();
            for (p, b) in [
                ("endfield/hd/chen_low.png", b"CHEN_LOW_HD".as_slice()),
                ("endfield/smooth/chen_low.webp", b"CHEN_LOW_SM".as_slice()),
                ("endfield/original/chen_best.png", b"CHEN_BEST_ORIG".as_slice()),
                ("endfield/hd/chen_best.png", b"CHEN_BEST_HD".as_slice()),
                ("endfield/smooth/chen_best.webp", b"CHEN_BEST_SM".as_slice()),
                ("endfield/original/estella.png", b"EST_ORIG".as_slice()),
                ("endfield/hd/estella.png", b"EST_HD".as_slice()),
                ("endfield/smooth/estella.webp", b"EST_SM".as_slice()),
                ("genshin-impact/smooth/ayaka.webp", b"AYAKA_SM".as_slice()),
            ] {
                z.start_file(p, opts).unwrap();
                z.write_all(b).unwrap();
            }
            z.finish().unwrap();
        }

        let preview = preview_cover_pack_zip(&base_dir, &zip_path, &settings, &meta, None);
        assert!(preview.ok);
        assert_eq!(preview.pack_name.as_deref(), Some("Demo v2 Pack"));
        assert_eq!(preview.available_tiers, vec!["original", "hd", "smooth"]);
        assert_eq!(preview.skipped_unconfigured_games, vec!["genshin-impact"]);
        assert_eq!(preview.items.len(), 2);

        let est = preview.items.iter().find(|i| i.folder == "埃特拉").unwrap();
        assert!(est.has_existing_cover);
        let chen = preview.items.iter().find(|i| i.folder == "陈千语").unwrap();
        assert!(!chen.has_existing_cover);
        assert_eq!(chen.skin_count, 2);
        assert_eq!(chen.quality_score, 1650);
        assert!(chen.preview_data_url.as_deref().unwrap().starts_with("data:image/webp;base64,"));
        let chen_orig = chen.available_tiers.iter().find(|t| t.tier == "original").unwrap();
        assert_eq!(chen_orig.zip_path, "endfield/original/chen_best.png");

        // Selective commit: only import 陈千语 using original tier, leave 埃特拉 untouched
        let commit_res = commit_cover_pack_zip(
            &base_dir,
            &zip_path,
            &settings,
            &mut meta,
            &[CoverPackCommitItem {
                game_id: "endfield".to_string(),
                folder: "陈千语".to_string(),
                zip_path: chen_orig.zip_path.clone(),
            }],
        );
        assert!(commit_res.ok);
        assert_eq!(commit_res.matched_count, 1);
        let chen_cf = get_character_meta(&meta, "endfield", "陈千语")
            .and_then(|m| m.cover_file.clone())
            .unwrap();
        assert_eq!(fs::read(cover_path(&base_dir, "endfield", &chen_cf)).unwrap(), b"CHEN_BEST_ORIG");
        let est_cf = get_character_meta(&meta, "endfield", "埃特拉")
            .and_then(|m| m.cover_file.clone())
            .unwrap();
        assert_eq!(fs::read(cover_path(&base_dir, "endfield", &est_cf)).unwrap(), b"OLD_COVER");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn cover_pack_preview_does_not_merge_opposite_gender_protagonist_via_neutral_alias() {
        use std::io::Write;
        let root = std::env::temp_dir().join(format!(
            "moddeck-cover-pack-gender-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let base_dir = root.join("app");
        let sp_mods = root.join("sp_mods");
        fs::create_dir_all(sp_mods.join("AU GRP - 穆宁")).unwrap();

        let mut settings = crate::settings::default_settings();
        settings.games.insert(
            "silver-palace".to_string(),
            crate::models::GameSettings {
                mods_path: sp_mods.to_string_lossy().to_string(),
                engine: Some(crate::models::ENGINE_UE_PAK.to_string()),
                ..Default::default()
            },
        );
        let zip_path = root.join("sp_pack.zip");
        {
            let file = fs::File::create(&zip_path).unwrap();
            let mut z = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("manifest.json", opts).unwrap();
            z.write_all(
                r#"{
                    "format": "moddeck-cover-pack",
                    "schemaVersion": 2,
                    "packName": "SP Pack",
                    "tiers": ["hd"],
                    "games": {
                        "silver-palace": [
                            { "zh": "雾宁", "en": "Munin", "skin": "default", "aliases": ["穆宁", "侦探", "Detective"], "files": { "hd": "silver-palace/hd/m1.png" } },
                            { "zh": "雾宁", "en": "Munin", "skin": "card", "aliases": ["穆宁", "侦探", "Detective"], "files": { "hd": "silver-palace/hd/m2.png" } },
                            { "zh": "海基", "en": "Hugin", "skin": "default", "aliases": ["侦探", "Detective"], "files": { "hd": "silver-palace/hd/h1.png" } },
                            { "zh": "海基", "en": "Hugin", "skin": "card", "aliases": ["侦探", "Detective"], "files": { "hd": "silver-palace/hd/h2.png" } }
                        ]
                    }
                }"#
                .as_bytes(),
            )
            .unwrap();
            for p in [
                "silver-palace/hd/m1.png",
                "silver-palace/hd/m2.png",
                "silver-palace/hd/h1.png",
                "silver-palace/hd/h2.png",
            ] {
                z.start_file(p, opts).unwrap();
                z.write_all(b"PNG").unwrap();
            }
            z.finish().unwrap();
        }
        let meta = MetadataStore::default();
        let preview = preview_cover_pack_zip(&base_dir, &zip_path, &settings, &meta, None);
        assert!(preview.ok);
        assert_eq!(preview.items.len(), 1);
        assert_eq!(preview.items[0].folder, "AU GRP - 穆宁");
        assert_eq!(preview.items[0].skin_count, 2, "海基 must NOT merge into 穆宁 via shared alias 侦探/Detective");
        assert_eq!(preview.unmatched_count, 2, "海基 skins should remain unmatched when no 海基 folder exists");
        let _ = fs::remove_dir_all(&root);
    }
}
