use crate::models::{
    normalize_roster_aliases, GameDef, RosterCacheFile, RosterEntry, RosterSyncResult,
    RosterSyncStatus,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const BUILTIN_ROSTER_JSON: &str = include_str!("../../roster.json");
const ROSTER_CACHE_FILE: &str = "roster-cache.json";

static BUILTIN_ROSTER: OnceLock<RosterCacheFile> = OnceLock::new();

/// Parses and caches the embedded `roster.json` once for the process lifetime.
pub fn builtin_roster() -> &'static RosterCacheFile {
    BUILTIN_ROSTER.get_or_init(|| {
        serde_json::from_str::<RosterCacheFile>(BUILTIN_ROSTER_JSON).unwrap_or_default()
    })
}

/// Normalizes a character/folder identifier for fuzzy dictionary matching.
pub fn normalize_match_text(text: &str) -> String {
    let trimmed = text.trim();
    let without_prefix = if trimmed.len() > 9
        && trimmed.as_bytes()[..9].eq_ignore_ascii_case(b"au grp - ")
    {
        trimmed[9..].trim()
    } else if trimmed.len() >= 9
        && trimmed.as_bytes()[..9].eq_ignore_ascii_case(b"disabled_")
    {
        &trimmed[9..]
    } else {
        trimmed
    };

    without_prefix
        .chars()
        .filter(|c| {
            !c.is_whitespace()
                && !matches!(
                    c,
                    '_' | '-' | '·' | '・' | '&' | '(' | ')' | '（' | '）' | '【' | '】' | '[' | ']' | '「' | '」'
                )
        })
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Returns a sanitized roster entry, dropping blank `zh` rows.
pub fn sanitize_roster_entry(entry: &RosterEntry) -> Option<RosterEntry> {
    let zh = entry.zh.trim().to_string();
    if zh.is_empty() {
        return None;
    }
    let en = entry.en.trim().to_string();
    let pinyin = entry.pinyin.trim().to_lowercase();
    let aliases = normalize_roster_aliases(entry.aliases.iter().map(String::as_str));
    let kind = match entry.kind.as_deref() {
        Some("utility") => Some("utility".to_string()),
        Some("character") => Some("character".to_string()),
        _ => None,
    };
    Some(RosterEntry {
        zh,
        en,
        pinyin,
        aliases,
        kind,
    })
}

pub fn roster_cache_path(base_dir: &Path) -> PathBuf {
    base_dir.join(ROSTER_CACHE_FILE)
}

pub fn load_roster_cache(base_dir: &Path) -> Option<RosterCacheFile> {
    let path = roster_cache_path(base_dir);
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<RosterCacheFile>(&raw).ok()
}

fn save_roster_cache(base_dir: &Path, cache: &RosterCacheFile) -> Result<(), String> {
    fs::create_dir_all(base_dir).map_err(|e| format!("Failed to create config dir: {e}"))?;
    let target = roster_cache_path(base_dir);
    let temp = base_dir.join(format!("{ROSTER_CACHE_FILE}.tmp-{}", std::process::id()));
    let content =
        serde_json::to_string_pretty(cache).map_err(|e| format!("Serialize roster failed: {e}"))?;
    fs::write(&temp, content).map_err(|e| format!("Write roster temp failed: {e}"))?;
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&temp, &target).map_err(|e| format!("Rename roster cache failed: {e}"))?;
    Ok(())
}

/// Merges built-in roster entries with remote cached entries by normalized `zh`.
pub fn get_merged_roster(game_id: &str, cache: Option<&RosterCacheFile>) -> Vec<RosterEntry> {
    let builtin = builtin_roster()
        .games
        .get(game_id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let remote = cache
        .and_then(|c| c.games.get(game_id))
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    if remote.is_empty() {
        return builtin.to_vec();
    }

    let mut merged: Vec<RosterEntry> = Vec::with_capacity(builtin.len() + remote.len());
    let mut index_by_key: HashMap<String, usize> = HashMap::new();

    for item in builtin {
        let key = normalize_match_text(&item.zh);
        if key.is_empty() || index_by_key.contains_key(&key) {
            continue;
        }
        index_by_key.insert(key, merged.len());
        merged.push(item.clone());
    }

    for raw_remote in remote {
        let Some(entry) = sanitize_roster_entry(raw_remote) else {
            continue;
        };
        let key = normalize_match_text(&entry.zh);
        if key.is_empty() {
            continue;
        }
        if let Some(&idx) = index_by_key.get(&key) {
            let existing = &mut merged[idx];
            if !entry.en.is_empty() {
                existing.en = entry.en;
            }
            if !entry.pinyin.is_empty() {
                existing.pinyin = entry.pinyin;
            }
            if entry.kind.is_some() {
                existing.kind = entry.kind;
            }
            let mut seen: HashSet<String> = existing.aliases.iter().cloned().collect();
            for alias in entry.aliases {
                if seen.insert(alias.clone()) {
                    existing.aliases.push(alias);
                }
            }
        } else {
            index_by_key.insert(key, merged.len());
            merged.push(entry);
        }
    }

    merged
}

/// Builds the localized roster name list map exposed to the renderer on bootstrap.
pub fn get_roster_map(
    games: &[GameDef],
    cache: Option<&RosterCacheFile>,
    prefer_en: bool,
) -> HashMap<String, Vec<String>> {
    let mut map = HashMap::new();
    for game in games {
        let merged = get_merged_roster(&game.id, cache);
        let mut names = Vec::with_capacity(merged.len() + 1);
        let mut seen = HashSet::new();
        let others = if prefer_en { "Others" } else { "其他" }.to_string();
        seen.insert(others.clone());
        names.push(others);

        for item in merged {
            if item.zh == "其他" {
                continue;
            }
            let label = if prefer_en && !item.en.is_empty() {
                item.en
            } else {
                item.zh
            };
            if seen.insert(label.clone()) {
                names.push(label);
            }
        }
        map.insert(game.id.clone(), names);
    }
    map
}

fn entry_matches(entry: &RosterEntry, normalized_needle: &str) -> bool {
    if normalized_needle.is_empty() {
        return false;
    }
    if normalize_match_text(&entry.zh) == normalized_needle
        || (!entry.en.is_empty() && normalize_match_text(&entry.en) == normalized_needle)
        || (!entry.pinyin.is_empty() && normalize_match_text(&entry.pinyin) == normalized_needle)
    {
        return true;
    }
    entry
        .aliases
        .iter()
        .any(|alias| normalize_match_text(alias) == normalized_needle)
}

pub fn find_roster_entry(
    game_id: &str,
    folder_or_name: &str,
    cache: Option<&RosterCacheFile>,
) -> Option<RosterEntry> {
    let needle = normalize_match_text(folder_or_name);
    if needle.is_empty() {
        return None;
    }
    get_merged_roster(game_id, cache)
        .into_iter()
        .find(|entry| entry_matches(entry, &needle))
}

pub fn find_canonical_en(
    game_id: &str,
    folder_or_name: &str,
    cache: Option<&RosterCacheFile>,
) -> Option<String> {
    find_roster_entry(game_id, folder_or_name, cache)
        .map(|entry| entry.en)
        .filter(|en| !en.is_empty())
}

pub fn find_canonical_zh(
    game_id: &str,
    folder_or_name: &str,
    cache: Option<&RosterCacheFile>,
) -> Option<String> {
    find_roster_entry(game_id, folder_or_name, cache)
        .map(|entry| entry.zh)
        .filter(|zh| !zh.is_empty())
}

/// Determines whether a character folder represents a regular character or a utility category.
pub fn infer_character_kind(
    game_id: &str,
    folder: &str,
    meta_kind: Option<&str>,
    cache: Option<&RosterCacheFile>,
) -> String {
    if meta_kind == Some("utility") {
        return "utility".to_string();
    }
    if meta_kind == Some("character") {
        return "character".to_string();
    }
    if let Some(entry) = find_roster_entry(game_id, folder, cache) {
        if entry.kind.as_deref() == Some("utility") {
            return "utility".to_string();
        }
    }
    let lower = folder.to_lowercase();
    if [
        "ui",
        "interface",
        "界面",
        "功能",
        "工具",
        "其他",
        "其它",
        "大世界",
        "世界",
        "npc",
        "武器",
        "weapon",
        "glider",
        "vehicle",
        "载具",
        "other",
        "others",
        "tool",
        "tools",
        "function",
        "functions",
        "openworld",
    ]
    .iter()
    .any(|kw| lower == *kw || lower.contains(kw))
    {
        return "utility".to_string();
    }
    "character".to_string()
}

pub fn get_roster_status(
    remote_url: &str,
    games: &[GameDef],
    cache: Option<&RosterCacheFile>,
) -> RosterSyncStatus {
    let mut game_counts = HashMap::new();
    for game in games {
        game_counts.insert(game.id.clone(), get_merged_roster(&game.id, cache).len());
    }
    let has_remote_cache = cache.map(|c| !c.games.is_empty()).unwrap_or(false);
    let updated_at = cache
        .map(|c| c.updated_at.trim().to_string())
        .filter(|s| !s.is_empty());

    RosterSyncStatus {
        remote_url: remote_url.to_string(),
        updated_at,
        game_counts,
        has_remote_cache,
    }
}

fn parse_remote_roster_payload(raw_json: Value) -> Result<RosterCacheFile, String> {
    let obj = raw_json
        .as_object()
        .ok_or_else(|| "Remote roster payload must be a JSON object".to_string())?;

    let games_value = if let Some(games) = obj.get("games") {
        games.clone()
    } else {
        raw_json.clone()
    };

    let games_map = games_value
        .as_object()
        .ok_or_else(|| "Remote roster payload missing valid games map".to_string())?;

    let mut sanitized_games: HashMap<String, Vec<RosterEntry>> = HashMap::new();
    for (game_id, list_val) in games_map {
        let Some(arr) = list_val.as_array() else {
            continue;
        };
        let mut entries = Vec::new();
        for item in arr {
            if let Ok(parsed) = serde_json::from_value::<RosterEntry>(item.clone()) {
                if let Some(clean) = sanitize_roster_entry(&parsed) {
                    entries.push(clean);
                }
            }
        }
        if !entries.is_empty() {
            sanitized_games.insert(game_id.clone(), entries);
        }
    }

    if sanitized_games.is_empty() {
        return Err("Remote roster contained zero valid entries".to_string());
    }

    let updated_at = obj
        .get("updatedAt")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(today_iso_date);

    Ok(RosterCacheFile {
        schema_version: 1,
        updated_at,
        games: sanitized_games,
    })
}

fn today_iso_date() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Howard Hinnant's civil-from-days algorithm in pure std.
    let days = (secs / 86_400) as i64 + 719_468;
    let era = if days >= 0 { days } else { days - 146_096 } / 146_097;
    let doe = days - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}-{m:02}-{d:02}")
}

/// Fetches a remote roster JSON document, persists `roster-cache.json`, and returns delta counts.
pub fn sync_remote_roster(
    base_dir: &Path,
    target_url: &str,
    games: &[GameDef],
) -> RosterSyncResult {
    let url = target_url.trim();
    if url.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
        return RosterSyncResult {
            ok: false,
            updated_at: None,
            added_or_updated: None,
            created_folders_count: None,
            error: Some("Invalid remote roster URL".to_string()),
            status: Some(get_roster_status(
                url,
                games,
                load_roster_cache(base_dir).as_ref(),
            )),
        };
    }

    let response = match ureq::get(url).timeout(Duration::from_secs(15)).call() {
        Ok(resp) => resp,
        Err(err) => {
            return RosterSyncResult {
                ok: false,
                updated_at: None,
                added_or_updated: None,
                created_folders_count: None,
                error: Some(format!("Network request failed: {err}")),
                status: Some(get_roster_status(
                    url,
                    games,
                    load_roster_cache(base_dir).as_ref(),
                )),
            };
        }
    };

    let payload: Value = match response.into_json() {
        Ok(val) => val,
        Err(err) => {
            return RosterSyncResult {
                ok: false,
                updated_at: None,
                added_or_updated: None,
                created_folders_count: None,
                error: Some(format!("Invalid remote roster JSON: {err}")),
                status: Some(get_roster_status(
                    url,
                    games,
                    load_roster_cache(base_dir).as_ref(),
                )),
            };
        }
    };

    let new_cache = match parse_remote_roster_payload(payload) {
        Ok(parsed) => parsed,
        Err(err) => {
            return RosterSyncResult {
                ok: false,
                updated_at: None,
                added_or_updated: None,
                created_folders_count: None,
                error: Some(err),
                status: Some(get_roster_status(
                    url,
                    games,
                    load_roster_cache(base_dir).as_ref(),
                )),
            };
        }
    };

    let prev_cache = load_roster_cache(base_dir);
    let mut added_or_updated = 0usize;
    for (game_id, entries) in &new_cache.games {
        let previous = get_merged_roster(game_id, prev_cache.as_ref());
        let prev_by_key: HashMap<String, &RosterEntry> = previous
            .iter()
            .map(|e| (normalize_match_text(&e.zh), e))
            .collect();
        for entry in entries {
            let key = normalize_match_text(&entry.zh);
            match prev_by_key.get(&key) {
                None => added_or_updated += 1,
                Some(old) => {
                    let changed = (!entry.en.is_empty() && entry.en != old.en)
                        || entry.aliases.iter().any(|a| !old.aliases.contains(a))
                        || (entry.kind.is_some() && entry.kind != old.kind);
                    if changed {
                        added_or_updated += 1;
                    }
                }
            }
        }
    }

    if let Err(err) = save_roster_cache(base_dir, &new_cache) {
        return RosterSyncResult {
            ok: false,
            updated_at: None,
            added_or_updated: None,
            created_folders_count: None,
            error: Some(err),
            status: Some(get_roster_status(url, games, prev_cache.as_ref())),
        };
    }

    let status = get_roster_status(url, games, Some(&new_cache));
    RosterSyncResult {
        ok: true,
        updated_at: Some(new_cache.updated_at.clone()),
        added_or_updated: Some(added_or_updated),
        created_folders_count: None,
        error: None,
        status: Some(status),
    }
}

fn contains_token(haystack_raw: &str, token_raw: &str) -> bool {
    let token = token_raw.trim();
    if token.is_empty() {
        return false;
    }
    let is_ascii_ident = token
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c.is_ascii_whitespace() || c == '_' || c == '-');
    if is_ascii_ident {
        let clean = normalize_match_text(token);
        if clean.is_empty() {
            return false;
        }
        if clean.len() <= 2 {
            // Short ASCII tokens like "ui", "si", "yi" require non-alphanumeric word boundaries.
            let lower_hay = haystack_raw.to_ascii_lowercase();
            let lower_tok = token.to_ascii_lowercase();
            let h_bytes = lower_hay.as_bytes();
            let t_bytes = lower_tok.as_bytes();
            if t_bytes.is_empty() || h_bytes.len() < t_bytes.len() {
                return false;
            }
            for i in 0..=(h_bytes.len() - t_bytes.len()) {
                if &h_bytes[i..i + t_bytes.len()] == t_bytes {
                    let left_ok = i == 0 || !h_bytes[i - 1].is_ascii_alphanumeric();
                    let right_ok = i + t_bytes.len() == h_bytes.len()
                        || !h_bytes[i + t_bytes.len()].is_ascii_alphanumeric();
                    if left_ok && right_ok {
                        return true;
                    }
                }
            }
            return false;
        }
        return normalize_match_text(haystack_raw).contains(&clean);
    }

    haystack_raw
        .to_lowercase()
        .contains(&token.to_lowercase())
        || normalize_match_text(haystack_raw).contains(&normalize_match_text(token))
}

#[derive(Debug, Clone)]
pub struct CharacterMatchScore {
    pub folder: String,
    pub reason: String,
    pub score: usize,
    pub matched: bool,
    pub protagonist_gender_ambiguous: bool,
}

struct ProtagonistPair {
    female_zh: &'static str,
    female_en: &'static str,
    female_explicit: &'static [&'static str],
    male_zh: &'static str,
    male_en: &'static str,
    male_explicit: &'static [&'static str],
    neutral: &'static [&'static str],
}

fn protagonist_pair_for_game(game_id: &str) -> Option<ProtagonistPair> {
    match game_id {
        "silver-palace" => Some(ProtagonistPair {
            female_zh: "雾宁",
            female_en: "Munin",
            female_explicit: &["雾宁", "穆宁", "女侦探", "女主", "Munin", "Muninn", "DetectiveF", "LiliaMare", "Lilia Mare"],
            male_zh: "海基",
            male_en: "Hugin",
            male_explicit: &["海基", "胡宁", "福金", "男侦探", "男主", "Hugin", "Huginn", "Hunin", "Haikai", "DetectiveM"],
            neutral: &["侦探", "Detective"],
        }),
        "wuthering-waves" => Some(ProtagonistPair {
            female_zh: "女漂泊者",
            female_en: "RoverFemale",
            female_explicit: &["女主", "女漂泊者", "女漂", "RoverF", "RoverFemale", "FemaleRover", "FRover"],
            male_zh: "男漂泊者",
            male_en: "RoverMale",
            male_explicit: &["男主", "男漂泊者", "男漂", "RoverM", "RoverMale", "MaleRover", "MRover"],
            neutral: &["漂泊者", "Rover", "piaobozhe"],
        }),
        "honkai-star-rail" => Some(ProtagonistPair {
            female_zh: "星",
            female_en: "Stelle",
            female_explicit: &["女主", "星", "女开", "Stelle", "TrailblazerF", "TrailblazerFemale", "女开拓者"],
            male_zh: "穹",
            male_en: "Caelus",
            male_explicit: &["男主", "穹", "男开", "Caelus", "TrailblazerM", "TrailblazerMale", "男开拓者"],
            neutral: &["开拓者", "Trailblazer"],
        }),
        "endfield" => Some(ProtagonistPair {
            female_zh: "女主",
            female_en: "EndministratorFemale",
            female_explicit: &["女主", "女管理员", "女管", "EndministratorF", "EndministratorFemale", "EndminF"],
            male_zh: "男主",
            male_en: "EndministratorMale",
            male_explicit: &["男主", "男管理员", "男管", "EndministratorM", "EndministratorMale", "EndminM"],
            neutral: &["管理员", "Endministrator", "Endmin"],
        }),
        "genshin-impact" => Some(ProtagonistPair {
            female_zh: "荧",
            female_en: "Lumine",
            female_explicit: &["女主", "荧", "女旅", "Lumine", "TravelerF", "TravelerFemale", "PlayerGirl", "女旅行者"],
            male_zh: "空",
            male_en: "Aether",
            male_explicit: &["男主", "空", "男旅", "Aether", "TravelerM", "TravelerMale", "PlayerBoy", "男旅行者"],
            neutral: &["旅行者", "Traveler"],
        }),
        "neverness-to-everness" => Some(ProtagonistPair {
            female_zh: "女主",
            female_en: "ZeroFemale",
            female_explicit: &["女主", "ZeroFemale", "zero-female", "Zero (Female)", "女零"],
            male_zh: "男主",
            male_en: "ZeroMale",
            male_explicit: &["男主", "ZeroMale", "zero-male", "Zero (Male)", "男零"],
            neutral: &["零", "Zero"],
        }),
        "zzz" => Some(ProtagonistPair {
            female_zh: "铃",
            female_en: "Belle",
            female_explicit: &["女主", "铃", "玲", "绳匠女", "Belle", "ProxyFemale"],
            male_zh: "哲",
            male_en: "Wise",
            male_explicit: &["男主", "哲", "绳匠男", "Wise", "ProxyMale"],
            neutral: &["绳匠", "Proxy"],
        }),
        _ => None,
    }
}

fn char_matches_explicit_keys(ch: &crate::models::CharacterInfo, keys: &[&str]) -> bool {
    let mut fields = vec![ch.folder.as_str(), ch.display_name.as_str()];
    for a in &ch.aliases {
        fields.push(a.as_str());
    }
    let key_norms: HashSet<String> = keys
        .iter()
        .map(|k| normalize_match_text(k))
        .filter(|s| !s.is_empty())
        .collect();
    fields.iter().any(|f| {
        let nf = normalize_match_text(f);
        !nf.is_empty() && key_norms.contains(&nf)
    })
}

/// Scores a candidate mod against existing character directories and the merged roster.
pub fn score_character_for_mod(
    game_id: &str,
    cache: Option<&RosterCacheFile>,
    existing_characters: &[crate::models::CharacterInfo],
    texts_to_match: &[&str],
    prefer_en: bool,
) -> CharacterMatchScore {
    let combined_raw = texts_to_match
        .iter()
        .copied()
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>()
        .join(" / ");
    if combined_raw.trim().is_empty() {
        return CharacterMatchScore {
            folder: if prefer_en { "Others" } else { "其他" }.to_string(),
            reason: if prefer_en {
                "Unmatched (default Others)"
            } else {
                "未匹配（默认其他）"
            }
            .to_string(),
            score: 0,
            matched: false,
            protagonist_gender_ambiguous: false,
        };
    }

    let roster = get_merged_roster(game_id, cache);
    let mut existing_by_norm: HashMap<String, &crate::models::CharacterInfo> = HashMap::new();
    for ch in existing_characters {
        let fn_norm = normalize_match_text(&ch.folder);
        if !fn_norm.is_empty() {
            existing_by_norm.insert(fn_norm, ch);
        }
        let dn_norm = normalize_match_text(&ch.display_name);
        if !dn_norm.is_empty() {
            existing_by_norm.entry(dn_norm).or_insert(ch);
        }
        for alias in &ch.aliases {
            let an_norm = normalize_match_text(alias);
            if !an_norm.is_empty() {
                existing_by_norm.entry(an_norm).or_insert(ch);
            }
        }
    }

    struct CandidateScore {
        folder: String,
        reason: String,
        score: usize,
    }
    let mut best: Option<CandidateScore> = None;

    let mut consider = |folder: &str, token: &str, label: &str, bonus: usize| {
        if !contains_token(&combined_raw, token) {
            return;
        }
        let norm_len = normalize_match_text(token).chars().count();
        let is_cjk = token.chars().any(|c| ('\u{4e00}'..='\u{9fa5}').contains(&c));
        let score = (if is_cjk { norm_len * 12 } else { norm_len * 6 }) + bonus;
        if best.as_ref().map(|b| score > b.score).unwrap_or(true) {
            best = Some(CandidateScore {
                folder: folder.to_string(),
                reason: if prefer_en {
                    format!("Matched \"{label}\"")
                } else {
                    format!("匹配「{label}」")
                },
                score,
            });
        }
    };

    for ch in existing_characters {
        if ch.folder == "其他" {
            continue;
        }
        consider(&ch.folder, &ch.folder, &ch.display_name, 20);
        if ch.display_name != ch.folder {
            consider(&ch.folder, &ch.display_name, &ch.display_name, 20);
        }
        for alias in &ch.aliases {
            consider(
                &ch.folder,
                alias,
                &format!("{} ({alias})", ch.display_name),
                15,
            );
        }
    }

    for entry in &roster {
        if entry.zh == "其他" {
            continue;
        }
        let matched_existing = existing_by_norm
            .get(&normalize_match_text(&entry.zh))
            .or_else(|| existing_by_norm.get(&normalize_match_text(&entry.en)))
            .or_else(|| existing_by_norm.get(&normalize_match_text(&entry.pinyin)))
            .copied();

        let target_folder = if let Some(existing) = matched_existing {
            existing.folder.as_str()
        } else if prefer_en && !entry.en.is_empty() {
            entry.en.as_str()
        } else {
            entry.zh.as_str()
        };
        let bonus = if matched_existing.is_some() { 15 } else { 0 };

        consider(target_folder, &entry.zh, &entry.zh, bonus + 10);
        if !entry.en.is_empty() {
            consider(
                target_folder,
                &entry.en,
                &format!("{} ({})", entry.zh, entry.en),
                bonus + 8,
            );
        }
        if entry.pinyin.len() >= 3 {
            consider(
                target_folder,
                &entry.pinyin,
                &format!("{} ({})", entry.zh, entry.pinyin),
                bonus + 5,
            );
        }
        for alias in &entry.aliases {
            consider(
                target_folder,
                alias,
                &format!("{} ({alias})", entry.zh),
                bonus + 6,
            );
        }
    }

    // Ensure protagonist explicit & neutral tokens work even for games not listed in roster.json (e.g. genshin-impact)
    if let Some(pair) = protagonist_pair_for_game(game_id) {
        let female_existing = existing_characters
            .iter()
            .find(|ch| char_matches_explicit_keys(ch, pair.female_explicit));
        let male_existing = existing_characters
            .iter()
            .find(|ch| char_matches_explicit_keys(ch, pair.male_explicit));
        let female_target = female_existing
            .map(|c| c.folder.as_str())
            .unwrap_or(if prefer_en { pair.female_en } else { pair.female_zh });
        let male_target = male_existing
            .map(|c| c.folder.as_str())
            .unwrap_or(if prefer_en { pair.male_en } else { pair.male_zh });
        let f_bonus = if female_existing.is_some() { 15 } else { 0 };
        let m_bonus = if male_existing.is_some() { 15 } else { 0 };

        for tok in pair.female_explicit {
            consider(female_target, tok, tok, f_bonus + 12);
        }
        for tok in pair.male_explicit {
            consider(male_target, tok, tok, m_bonus + 12);
        }
        for tok in pair.neutral {
            consider(female_target, tok, tok, f_bonus + 6);
        }
    }

    if let Some(mut m) = best {
        let mut ambiguous = false;
        if let Some(pair) = protagonist_pair_for_game(game_id) {
            let female_existing = existing_characters
                .iter()
                .find(|ch| char_matches_explicit_keys(ch, pair.female_explicit));
            let male_existing = existing_characters
                .iter()
                .find(|ch| char_matches_explicit_keys(ch, pair.male_explicit));

            let m_norm = normalize_match_text(&m.folder);
            let is_female_winner = female_existing
                .map(|c| normalize_match_text(&c.folder) == m_norm)
                .unwrap_or(false)
                || m_norm == normalize_match_text(pair.female_zh)
                || m_norm == normalize_match_text(pair.female_en);
            let is_male_winner = male_existing
                .map(|c| normalize_match_text(&c.folder) == m_norm)
                .unwrap_or(false)
                || m_norm == normalize_match_text(pair.male_zh)
                || m_norm == normalize_match_text(pair.male_en);

            if is_female_winner || is_male_winner {
                let explicit_female = pair
                    .female_explicit
                    .iter()
                    .any(|tok| contains_token(&combined_raw, tok));
                let explicit_male = pair
                    .male_explicit
                    .iter()
                    .any(|tok| contains_token(&combined_raw, tok));
                let matched_neutral = pair
                    .neutral
                    .iter()
                    .find(|tok| contains_token(&combined_raw, tok))
                    .copied();

                if !explicit_female && !explicit_male && matched_neutral.is_some() {
                    ambiguous = true;
                    let female_mods = female_existing.map(|c| c.mod_count).unwrap_or(0);
                    let male_mods = male_existing.map(|c| c.mod_count).unwrap_or(0);
                    let choose_male = male_mods > 0 && male_mods > female_mods;
                    m.folder = if choose_male {
                        male_existing
                            .map(|c| c.folder.clone())
                            .unwrap_or_else(|| if prefer_en { pair.male_en } else { pair.male_zh }.to_string())
                    } else {
                        female_existing
                            .map(|c| c.folder.clone())
                            .unwrap_or_else(|| if prefer_en { pair.female_en } else { pair.female_zh }.to_string())
                    };
                    let tok = matched_neutral.unwrap_or("");
                    m.reason = if prefer_en {
                        format!("Matched \"{tok}\" (gender unspecified)")
                    } else {
                        format!("匹配「{tok}」（未指定性别）")
                    };
                }
            }
        }

        return CharacterMatchScore {
            folder: m.folder,
            reason: m.reason,
            score: m.score,
            matched: true,
            protagonist_gender_ambiguous: ambiguous,
        };
    }

    let existing_other = existing_by_norm
        .get(&normalize_match_text("其他"))
        .or_else(|| existing_by_norm.get(&normalize_match_text("others")))
        .copied();
    let default_folder = existing_other
        .map(|c| c.folder.clone())
        .unwrap_or_else(|| if prefer_en { "Others" } else { "其他" }.to_string());
    CharacterMatchScore {
        folder: default_folder,
        reason: if prefer_en {
            "Unmatched (default Others)"
        } else {
            "未匹配（默认其他）"
        }
        .to_string(),
        score: 0,
        matched: false,
        protagonist_gender_ambiguous: false,
    }
}

/// Matches a candidate mod against existing character directories and the merged roster.
pub fn match_character_for_mod(
    game_id: &str,
    cache: Option<&RosterCacheFile>,
    existing_characters: &[crate::models::CharacterInfo],
    texts_to_match: &[&str],
    prefer_en: bool,
) -> (String, String) {
    let res = score_character_for_mod(game_id, cache, existing_characters, texts_to_match, prefer_en);
    (res.folder, res.reason)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::games::builtin_games;

    #[test]
    fn embeds_builtin_roster_with_utility_entries() {
        let roster = builtin_roster();
        assert!(!roster.games.is_empty());
        assert_eq!(
            find_canonical_en("wuthering-waves", "Jinxi", None).as_deref(),
            Some("Jinhsi")
        );
        assert_eq!(
            find_canonical_zh("endfield", "Open World", None).as_deref(),
            Some("大世界")
        );
        assert_eq!(
            infer_character_kind("endfield", "OpenWorld", None, None),
            "utility"
        );
        assert_eq!(
            infer_character_kind("endfield", "Perlica", None, None),
            "character"
        );
    }

    #[test]
    fn merges_remote_roster_preserving_builtin_defaults() {
        let mut remote_games = HashMap::new();
        remote_games.insert(
            "endfield".to_string(),
            vec![
                RosterEntry {
                    zh: "佩丽卡".to_string(),
                    en: "".to_string(),
                    pinyin: "".to_string(),
                    aliases: vec!["PerlicaAlias".to_string()],
                    kind: None,
                },
                RosterEntry {
                    zh: "测试新角色".to_string(),
                    en: "TestHero".to_string(),
                    pinyin: "ceshixinjuese".to_string(),
                    aliases: vec![],
                    kind: None,
                },
            ],
        );
        let cache = RosterCacheFile {
            schema_version: 1,
            updated_at: "2026-11-14".to_string(),
            games: remote_games,
        };
        assert_eq!(
            find_canonical_en("endfield", "PerlicaAlias", Some(&cache)).as_deref(),
            Some("Perlica")
        );
        assert_eq!(
            find_canonical_zh("endfield", "TestHero", Some(&cache)).as_deref(),
            Some("测试新角色")
        );
        let map = get_roster_map(&builtin_games(), Some(&cache), false);
        assert!(map["endfield"].iter().any(|n| n == "测试新角色"));
    }

    #[test]
    fn parses_comma_separated_and_array_aliases() {
        let from_str: RosterEntry = serde_json::from_str(
            r#"{"zh":"提弗洛斯","en":"Typhoeus","pinyin":"tifuluosi","aliases":"Tiphlos, AltOne ， AltOne , AltTwo"}"#,
        )
        .unwrap();
        assert_eq!(from_str.aliases, vec!["Tiphlos", "AltOne", "AltTwo"]);

        let from_mixed_arr: RosterEntry = serde_json::from_str(
            r#"{"zh":"提弗洛斯","en":"Typhoeus","pinyin":"tifuluosi","aliases":["Tiphlos, AltOne","AltTwo"]}"#,
        )
        .unwrap();
        assert_eq!(from_mixed_arr.aliases, vec!["Tiphlos", "AltOne", "AltTwo"]);

        let from_null: RosterEntry =
            serde_json::from_str(r#"{"zh":"祀","en":"Si","pinyin":"si","aliases":null}"#).unwrap();
        assert!(from_null.aliases.is_empty());

        assert_eq!(
            find_canonical_en("endfield", "Tiphlos", None).as_deref(),
            Some("Typhoeus")
        );
    }

    #[test]
    fn disambiguates_neutral_protagonist_aliases_by_mod_count_then_female_default() {
        let mk = |folder: &str, mod_count: usize| crate::models::CharacterInfo {
            folder: folder.to_string(),
            display_name: folder.to_string(),
            aliases: vec![],
            canonical_en_name: None,
            canonical_zh_name: None,
            mod_count,
            enabled_count: mod_count,
            hidden_count: 0,
            has_cover: false,
            cover_url: None,
            known: true,
            order: 0,
            kind: "character".to_string(),
            select_mode: None,
            is_virtual: None,
        };

        // 1) Silver Palace: neutral "Detective" with no mods defaults to female (雾宁) and flags ambiguous
        let sp_empty = vec![mk("海基", 0), mk("雾宁", 0)];
        let r1 = score_character_for_mod("silver-palace", None, &sp_empty, &["Detective Outfit"], false);
        assert_eq!(r1.folder, "雾宁");
        assert!(r1.protagonist_gender_ambiguous);

        // 2) Silver Palace: neutral "侦探" when male (海基) has mods prefers 海基 while still flagging ambiguous
        let sp_male = vec![mk("AU GRP - 海基", 3), mk("AU GRP - 雾宁", 0)];
        let r2 = score_character_for_mod("silver-palace", None, &sp_male, &["侦探_新皮肤"], false);
        assert_eq!(r2.folder, "AU GRP - 海基");
        assert!(r2.protagonist_gender_ambiguous);

        // 3) Explicit gender never flags ambiguous (and legacy alias 穆宁 still matches cleanly)
        let r3 = score_character_for_mod("silver-palace", None, &sp_male, &["Hugin_DarkCoat"], false);
        assert_eq!(r3.folder, "AU GRP - 海基");
        assert!(!r3.protagonist_gender_ambiguous);
        let sp_legacy = vec![mk("AU GRP - 穆宁", 1)];
        let r3b = score_character_for_mod("silver-palace", None, &sp_legacy, &["Detective_Coat"], false);
        assert_eq!(r3b.folder, "AU GRP - 穆宁");
        assert!(r3b.protagonist_gender_ambiguous);

        // 4) Wuthering Waves: neutral "Rover" defaults to female (女漂泊者), RoverMale picks male without warning;
        //    legacy existing folders (男主/女主) still match cleanly.
        let ww_chars = vec![mk("男主", 0), mk("女主", 0)];
        let r4 = score_character_for_mod("wuthering-waves", None, &ww_chars, &["Rover_Skin"], false);
        assert_eq!(r4.folder, "女主");
        assert!(r4.protagonist_gender_ambiguous);
        let r5 = score_character_for_mod("wuthering-waves", None, &ww_chars, &["RoverMale_Skin"], false);
        assert_eq!(r5.folder, "男主");
        assert!(!r5.protagonist_gender_ambiguous);
        let r5b = score_character_for_mod("wuthering-waves", None, &[], &["Rover_Skin"], false);
        assert_eq!(r5b.folder, "女漂泊者");
        assert!(r5b.protagonist_gender_ambiguous);
        let r5c = score_character_for_mod("wuthering-waves", None, &[], &["男漂_Skin"], false);
        assert_eq!(r5c.folder, "男漂泊者");
        assert!(!r5c.protagonist_gender_ambiguous);

        // 5) Genshin Impact: neutral "Traveler" defaults to Lumine / 荧 and flags ambiguous
        let r6 = score_character_for_mod("genshin-impact", None, &[], &["Traveler_Dress"], true);
        assert_eq!(r6.folder, "Lumine");
        assert!(r6.protagonist_gender_ambiguous);
        let r6b = score_character_for_mod("genshin-impact", None, &[], &["Traveler_Dress"], false);
        assert_eq!(r6b.folder, "荧");
        assert!(r6b.protagonist_gender_ambiguous);
    }
}
