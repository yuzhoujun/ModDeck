use crate::models::{GameDef, GameSettings, Settings, ENGINE_UE_PAK, ENGINE_XXMI};

pub fn normalize_engine(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "ue-pak" | "ue_pak" | "uepak" | "pak" | "aurora" => ENGINE_UE_PAK,
        _ => ENGINE_XXMI,
    }
}

pub fn effective_game_engine(game: &GameDef, gs: Option<&GameSettings>) -> &'static str {
    if let Some(requested) = gs.and_then(|s| s.engine.as_deref()) {
        let normalized = normalize_engine(requested);
        if game.supported_engines.is_empty()
            || game
                .supported_engines
                .iter()
                .any(|e| normalize_engine(e) == normalized)
        {
            return normalized;
        }
    }
    normalize_engine(&game.default_engine)
}

#[allow(dead_code)]
pub fn effective_game_loader_label(game: &GameDef, engine: &str) -> String {
    if normalize_engine(engine) == ENGINE_UE_PAK {
        if game.aurora_game_key.is_some() {
            return "Aurora".to_string();
        }
        let upper = game.loader.trim().to_ascii_uppercase();
        if matches!(
            upper.as_str(),
            "XXMI" | "3DMIGOTO" | "WWMI" | "SRMI" | "ZZMI" | "EFMI" | "GIMI" | "HIMI" | "UE PAK"
        ) {
            return "UE Paks".to_string();
        }
        return game.loader.clone();
    }
    if game.loader.trim().eq_ignore_ascii_case("aurora")
        || game.loader.trim().eq_ignore_ascii_case("ue paks")
        || game.loader.trim().eq_ignore_ascii_case("ue pak")
    {
        return match game.id.as_str() {
            "wuthering-waves" => "WWMI".to_string(),
            _ => "3DMigoto".to_string(),
        };
    }
    game.loader.clone()
}

pub fn builtin_games() -> Vec<GameDef> {
    vec![
        GameDef {
            id: "wuthering-waves".into(),
            name: "鸣潮".into(),
            name_en: Some("Wuthering Waves".into()),
            short_name: "鸣潮".into(),
            short_name_en: Some("WuWa".into()),
            loader: "WWMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into(), ENGINE_UE_PAK.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("Wuthering Waves.exe".into()),
            accent: Some("#5eead4".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "honkai-star-rail".into(),
            name: "崩坏：星穹铁道".into(),
            name_en: Some("Honkai: Star Rail".into()),
            short_name: "星穹铁道".into(),
            short_name_en: Some("Star Rail".into()),
            loader: "SRMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("StarRail.exe".into()),
            accent: Some("#a78bfa".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "zzz".into(),
            name: "绝区零".into(),
            name_en: Some("Zenless Zone Zero".into()),
            short_name: "绝区零".into(),
            short_name_en: Some("ZZZ".into()),
            loader: "ZZMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("ZenlessZoneZero.exe".into()),
            accent: Some("#facc15".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "endfield".into(),
            name: "明日方舟：终末地".into(),
            name_en: Some("Arknights: Endfield".into()),
            short_name: "终末地".into(),
            short_name_en: Some("Endfield".into()),
            loader: "EFMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("Endfield.exe".into()),
            accent: Some("#fb923c".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "genshin-impact".into(),
            name: "原神".into(),
            name_en: Some("Genshin Impact".into()),
            short_name: "原神".into(),
            short_name_en: Some("Genshin".into()),
            loader: "GIMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("GenshinImpact.exe".into()),
            accent: Some("#60a5fa".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "honkai-impact-3".into(),
            name: "崩坏3".into(),
            name_en: Some("Honkai Impact 3rd".into()),
            short_name: "崩坏3".into(),
            short_name_en: Some("HI3".into()),
            loader: "HIMI".into(),
            default_engine: ENGINE_XXMI.into(),
            supported_engines: vec![ENGINE_XXMI.into()],
            aurora_game_key: None,
            default_mods_subpath: None,
            exe_hint: Some("BH3.exe".into()),
            accent: Some("#f472b6".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "silver-palace".into(),
            name: "白银之城".into(),
            name_en: Some("Silver Palace".into()),
            short_name: "白银之城".into(),
            short_name_en: Some("Silver Palace".into()),
            loader: "Aurora".into(),
            default_engine: ENGINE_UE_PAK.into(),
            supported_engines: vec![ENGINE_UE_PAK.into()],
            aurora_game_key: Some("sp".into()),
            default_mods_subpath: Some("SilverPalace\\Content\\Paks\\AuroraMods".into()),
            exe_hint: Some("SilverPalaceClient-Win64-Shipping.exe|SilverPalaceClient.exe".into()),
            accent: Some("#cbd5e1".into()),
            is_custom: None,
            locales: None,
        },
        GameDef {
            id: "neverness-to-everness".into(),
            name: "异环".into(),
            name_en: Some("Neverness to Everness".into()),
            short_name: "异环".into(),
            short_name_en: Some("NTE".into()),
            loader: "Aurora".into(),
            default_engine: ENGINE_UE_PAK.into(),
            supported_engines: vec![ENGINE_UE_PAK.into()],
            aurora_game_key: Some("nte".into()),
            default_mods_subpath: Some("HT\\Content\\Paks\\AuroraMods".into()),
            exe_hint: Some("HT-Win64-Shipping.exe|NTE.exe|NTELauncher.exe".into()),
            accent: Some("#38bdf8".into()),
            is_custom: None,
            locales: None,
        },
    ]
}

pub fn get_all_games(settings: &Settings) -> Vec<GameDef> {
    let mut list = builtin_games();
    list.extend(settings.custom_games.iter().cloned());
    list
}

pub fn get_game(settings: &Settings, game_id: &str) -> Option<GameDef> {
    let trimmed = game_id.trim();
    if trimmed.is_empty() {
        return None;
    }
    get_all_games(settings)
        .into_iter()
        .find(|g| g.id == trimmed)
}

pub fn is_builtin_game(game_id: &str) -> bool {
    builtin_games().iter().any(|g| g.id == game_id)
}

pub fn slugify_game_id(name: &str, existing_ids: &[String]) -> String {
    let mut slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    while slug.contains("--") {
        slug = slug.replace("--", "-");
    }
    let trimmed = slug.trim_matches('-');
    let base = if trimmed.is_empty() {
        "custom-game".to_string()
    } else {
        trimmed.to_string()
    };

    if !existing_ids.iter().any(|id| id == &base) && !is_builtin_game(&base) {
        return base;
    }

    let mut suffix = 2usize;
    loop {
        let candidate = format!("{base}-{suffix}");
        if !existing_ids.iter().any(|id| id == &candidate) && !is_builtin_game(&candidate) {
            return candidate;
        }
        suffix += 1;
    }
}

pub fn sanitize_custom_game(
    input: &serde_json::Value,
    existing_ids: &[String],
) -> Result<GameDef, String> {
    let obj = input
        .as_object()
        .ok_or_else(|| "Invalid custom game payload".to_string())?;
    let name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Game name is required".to_string())?;

    let requested_id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let id = match requested_id {
        Some(req) => {
            if is_builtin_game(&req) {
                return Err("Cannot overwrite a built-in game".to_string());
            }
            req
        }
        None => slugify_game_id(&name, existing_ids),
    };

    let short_name = obj
        .get("shortName")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| name.clone());

    let name_en = obj
        .get("nameEn")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let short_name_en = obj
        .get("shortNameEn")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let default_engine = obj
        .get("defaultEngine")
        .and_then(|v| v.as_str())
        .map(normalize_engine)
        .unwrap_or(ENGINE_XXMI)
        .to_string();

    let mut supported_engines: Vec<String> = vec![ENGINE_XXMI.to_string(), ENGINE_UE_PAK.to_string()];
    if !supported_engines.contains(&default_engine) {
        supported_engines.insert(0, default_engine.clone());
    }

    let loader = obj
        .get("loader")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if default_engine == ENGINE_UE_PAK {
                "UE Paks".to_string()
            } else {
                "3DMigoto".to_string()
            }
        });

    let exe_hint = obj
        .get("exeHint")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let accent = obj
        .get("accent")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| Some("#5ce1e6".to_string()));

    let aurora_game_key = obj
        .get("auroraGameKey")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let default_mods_subpath = obj
        .get("defaultModsSubpath")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let locales = obj
        .get("locales")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok());

    Ok(GameDef {
        id,
        name,
        name_en,
        short_name,
        short_name_en,
        loader,
        default_engine,
        supported_engines,
        aurora_game_key,
        default_mods_subpath,
        exe_hint,
        accent,
        is_custom: Some(true),
        locales,
    })
}
