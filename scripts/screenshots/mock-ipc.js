// Zero-intrusion Tauri IPC mock sandbox injected ONLY by scripts/screenshots/capture.mjs.
// Never bundled into ModDeck production builds.
;(function installModDeckMockIpc() {
  const cfg = window.__MODDECK_MOCK__ || {}
  const lang = cfg.language === 'en-US' ? 'en-US' : 'zh-CN'
  const isEn = lang === 'en-US'
  const activeGameId = cfg.gameId || 'endfield'
  const coversMap = cfg.covers || {}

  function svgAvatar(badge, sub, c1, c2) {
    const safeBadge = String(badge || '?').replace(/[<>&"]/g, '')
    const safeSub = String(sub || '').replace(/[<>&"]/g, '')
    const fontSize = safeBadge.length > 1 ? 66 : 86
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="32%" r="58%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.28)"/>
          <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="#101520"/>
      <rect width="512" height="512" fill="url(#bg)" opacity="0.38"/>
      <rect width="512" height="512" fill="url(#glow)"/>
      <circle cx="256" cy="208" r="100" fill="rgba(15,23,42,0.48)" stroke="rgba(255,255,255,0.2)" stroke-width="2.5"/>
      <path d="M126 424 C126 324 386 324 386 424" fill="rgba(15,23,42,0.44)" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
      <text x="256" y="232" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="${fontSize}" font-weight="700" fill="rgba(248,250,252,0.94)" text-anchor="middle">${safeBadge}</text>
      <text x="256" y="458" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="22" font-weight="600" fill="rgba(226,232,240,0.72)" text-anchor="middle">${safeSub}</text>
    </svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  }

  function svgModThumb(label, sub, c1, c2) {
    const safeLabel = String(label || 'MOD').replace(/[<>&"]/g, '')
    const safeSub = String(sub || '').replace(/[<>&"]/g, '')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
      <defs>
        <linearGradient id="mbg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
        <radialGradient id="mglow" cx="72%" cy="24%" r="60%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.22)"/>
          <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill="#0d1320"/>
      <rect width="640" height="400" fill="url(#mbg)" opacity="0.46"/>
      <rect width="640" height="400" fill="url(#mglow)"/>
      <rect x="34" y="34" width="572" height="332" rx="22" fill="rgba(15,23,42,0.34)" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>
      <circle cx="508" cy="128" r="68" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
      <rect x="74" y="218" width="160" height="10" rx="5" fill="rgba(255,255,255,0.22)"/>
      <rect x="74" y="242" width="104" height="8" rx="4" fill="rgba(255,255,255,0.14)"/>
      <text x="74" y="160" font-family="Segoe UI, sans-serif" font-size="76" font-weight="800" fill="rgba(248,250,252,0.94)">${safeLabel}</text>
      <text x="74" y="316" font-family="Segoe UI, sans-serif" font-size="24" font-weight="600" fill="rgba(226,232,240,0.72)">${safeSub}</text>
    </svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  }

  // Original procedural vector icons for Utility & Open World categories (MIT-safe, zero third-party assets)
  function svgUtilIcon(kind) {
    if (kind === 'gear') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="ug" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f59e0b"/>
            <stop offset="100%" stop-color="#78350f"/>
          </linearGradient>
          <radialGradient id="ugl" cx="50%" cy="35%" r="55%">
            <stop offset="0%" stop-color="rgba(253,224,71,0.26)"/>
            <stop offset="100%" stop-color="rgba(253,224,71,0)"/>
          </radialGradient>
        </defs>
        <rect width="512" height="512" fill="#101520"/>
        <rect width="512" height="512" fill="url(#ug)" opacity="0.28"/>
        <rect width="512" height="512" fill="url(#ugl)"/>
        <g transform="translate(256 244)" fill="none" stroke="#fbbf24" stroke-width="22" stroke-linecap="round" stroke-linejoin="round">
          <circle r="54" fill="rgba(251,191,36,0.12)"/>
          <path d="M0-118v26M0 92v26M-118 0h26M92 0h26M-83-83l18 18M65 65l18 18M83-83l-18 18M-65 65l-18 18"/>
          <circle r="92" stroke-dasharray="36 22" stroke-width="14" stroke="rgba(251,191,36,0.65)"/>
        </g>
        <text x="256" y="454" font-family="Segoe UI, sans-serif" font-size="22" font-weight="600" fill="rgba(254,243,199,0.78)" text-anchor="middle">${isEn ? 'UTILITY' : 'TOOLS'}</text>
      </svg>`
      return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="wg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#10b981"/>
          <stop offset="100%" stop-color="#064e3b"/>
        </linearGradient>
        <radialGradient id="wgl" cx="50%" cy="35%" r="55%">
          <stop offset="0%" stop-color="rgba(52,211,153,0.28)"/>
          <stop offset="100%" stop-color="rgba(52,211,153,0)"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="#101520"/>
      <rect width="512" height="512" fill="url(#wg)" opacity="0.28"/>
      <rect width="512" height="512" fill="url(#wgl)"/>
      <g transform="translate(256 244)" fill="none" stroke="#34d399" stroke-width="18" stroke-linecap="round">
        <circle r="102" fill="rgba(16,185,129,0.1)"/>
        <ellipse rx="50" ry="102"/>
        <path d="M-100 0h200M-88-48h176M-88 48h176"/>
      </g>
      <text x="256" y="454" font-family="Segoe UI, sans-serif" font-size="22" font-weight="600" fill="rgba(209,250,229,0.78)" text-anchor="middle">${isEn ? 'WORLD' : 'WORLD'}</text>
    </svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  }

  function coverFor(gameId, enName, badgeZh, badgeEn, sub, c1, c2, utilIcon) {
    if (utilIcon) return svgUtilIcon(utilIcon)
    if (coversMap[gameId] && coversMap[gameId][enName]) return coversMap[gameId][enName]
    return svgAvatar(isEn ? badgeEn : badgeZh, sub, c1, c2)
  }

  const games = [
    { id: 'endfield', name: '明日方舟：终末地', nameEn: 'Arknights: Endfield', shortName: '终末地', shortNameEn: 'Endfield', loader: 'EFMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi'], accent: '#f59e0b' },
    { id: 'wuthering-waves', name: '鸣潮', nameEn: 'Wuthering Waves', shortName: '鸣潮', shortNameEn: 'WuWa', loader: 'WWMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi', 'ue-pak'], accent: '#14b8a6' },
    { id: 'zzz', name: '绝区零', nameEn: 'Zenless Zone Zero', shortName: '绝区零', shortNameEn: 'ZZZ', loader: 'ZZMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi'], accent: '#f97316' },
    { id: 'honkai-star-rail', name: '崩坏：星穹铁道', nameEn: 'Honkai: Star Rail', shortName: '星穹铁道', shortNameEn: 'HSR', loader: 'SRMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi'], accent: '#8b5cf6' },
    { id: 'genshin-impact', name: '原神', nameEn: 'Genshin Impact', shortName: '原神', shortNameEn: 'Genshin', loader: 'GIMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi'], accent: '#38bdf8' },
    { id: 'honkai-impact-3', name: '崩坏3', nameEn: 'Honkai Impact 3rd', shortName: '崩坏3', shortNameEn: 'HI3', loader: 'HIMI', defaultEngine: 'xxmi', supportedEngines: ['xxmi'], accent: '#ec4899' },
    { id: 'silver-palace', name: '白银之城', nameEn: 'Silver Palace', shortName: '白银之城', shortNameEn: 'Silver Palace', loader: 'Aurora', defaultEngine: 'ue-pak', supportedEngines: ['ue-pak'], auroraGameKey: 'sp', accent: '#94a3b8' },
    { id: 'neverness-to-everness', name: '异环', nameEn: 'Neverness to Everness', shortName: '异环', shortNameEn: 'NTE', loader: 'Aurora', defaultEngine: 'ue-pak', supportedEngines: ['ue-pak'], auroraGameKey: 'nte', accent: '#a78bfa' }
  ]

  const F = {
    zf: isEn ? 'Zhuang Fangyi' : '庄方宜',
    ef: isEn ? 'Endmin F' : '女主',
    pl: isEn ? 'Perlica' : '佩丽卡',
    cq: isEn ? 'Chen Qianyu' : '陈千语',
    yv: isEn ? 'Yvonne' : '伊冯',
    es: isEn ? 'Estella' : '埃特拉',
    tt: isEn ? 'Tangtang' : '汤汤',
    em: isEn ? 'Ember' : '余烬',
    ut: isEn ? 'Utility' : '功能',
    ow: isEn ? 'Open World' : '大世界',
    al: isEn ? 'AU GRP - Alf' : 'AU GRP - 阿芙',
    as: isEn ? 'AU GRP - Ashley' : 'AU GRP - 厄什栗',
    cd: isEn ? 'AU GRP - Cordelia' : 'AU GRP - 科迪莉亚',
    fy: isEn ? 'AU GRP - Feys' : 'AU GRP - 菲斯',
    mn: isEn ? 'AU GRP - Munin' : 'AU GRP - 穆宁',
    rs: isEn ? 'AU GRP - Rosy' : 'AU GRP - 红蔷薇',
    ft: isEn ? 'AU GRP - Firtho' : 'AU GRP - 法索'
  }

  const endfieldChars = [
    { folder: F.zf, zh: '庄方宜', en: 'Zhuang Fangyi', aliases: ['Fangyi'], modCount: 3, enabledCount: 2, hiddenCount: 1, kind: 'character', c: ['#0ea5e9', '#1e3a8a'], bz: '庄', be: 'ZF' },
    { folder: F.ef, zh: '女主', en: 'Endmin F', aliases: ['Endmin'], modCount: 4, enabledCount: 2, hiddenCount: 2, kind: 'character', c: ['#f59e0b', '#7c2d12'], bz: '女', be: 'EF' },
    { folder: F.pl, zh: '佩丽卡', en: 'Perlica', aliases: ['Perlica'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#2dd4bf', '#134e4a'], bz: '佩', be: 'PL' },
    { folder: F.cq, zh: '陈千语', en: 'Chen Qianyu', aliases: ['Chen'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#f43f5e', '#4c0519'], bz: '陈', be: 'CQ' },
    { folder: F.yv, zh: '伊冯', en: 'Yvonne', aliases: ['Yvonne'], modCount: 3, enabledCount: 1, hiddenCount: 2, kind: 'character', c: ['#a855f7', '#3b0764'], bz: '伊', be: 'YV' },
    { folder: F.es, zh: '埃特拉', en: 'Estella', aliases: ['Estella'], modCount: 1, enabledCount: 1, hiddenCount: 0, kind: 'character', c: ['#64748b', '#1e293b'], bz: '埃', be: 'ES' },
    { folder: F.tt, zh: '汤汤', en: 'Tangtang', aliases: ['Tangtang'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#fb923c', '#7c2d12'], bz: '汤', be: 'TT' },
    { folder: F.em, zh: '余烬', en: 'Ember', aliases: ['Ember'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#ef4444', '#450a0a'], bz: '余', be: 'EM' },
    { folder: F.ut, zh: '功能', en: 'Utility', aliases: ['Utility', 'Tools'], modCount: 5, enabledCount: 5, hiddenCount: 0, kind: 'utility', utilIcon: 'gear' },
    { folder: F.ow, zh: '大世界', en: 'Open World', aliases: ['World'], modCount: 6, enabledCount: 6, hiddenCount: 0, kind: 'utility', utilIcon: 'world' }
  ].map((c, idx) => ({
    folder: c.folder,
    displayName: isEn ? c.en : c.zh,
    canonicalZhName: c.zh,
    canonicalEnName: c.en,
    aliases: c.aliases,
    modCount: c.modCount,
    enabledCount: c.enabledCount,
    hiddenCount: c.hiddenCount,
    hasCover: true,
    coverUrl: coverFor('endfield', c.en, c.bz, c.be, c.en, (c.c || ['#334155', '#0f172a'])[0], (c.c || ['#334155', '#0f172a'])[1], c.utilIcon),
    known: true,
    order: idx,
    kind: c.kind,
    selectMode: c.kind === 'utility' ? 'multi' : 'single'
  }))

  const silverPalaceChars = [
    { folder: F.al, zh: '阿芙', en: 'Alf', aliases: ['Alf'], modCount: 3, enabledCount: 1, hiddenCount: 2, kind: 'character', c: ['#f472b6', '#4a044e'], bz: '阿', be: 'AL' },
    { folder: F.as, zh: '厄什栗', en: 'Ashley', aliases: ['Ashley'], modCount: 2, enabledCount: 2, hiddenCount: 0, kind: 'character', c: ['#38bdf8', '#0c4a6e'], bz: '厄', be: 'AS' },
    { folder: F.cd, zh: '科迪莉亚', en: 'Cordelia', aliases: ['Cordelia'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#a78bfa', '#2e1065'], bz: '科', be: 'CD' },
    { folder: F.fy, zh: '菲斯', en: 'Feys', aliases: ['Feys'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#34d399', '#064e3b'], bz: '菲', be: 'FY' },
    { folder: F.mn, zh: '穆宁', en: 'Munin', aliases: ['Munin'], modCount: 1, enabledCount: 1, hiddenCount: 0, kind: 'character', c: ['#94a3b8', '#0f172a'], bz: '穆', be: 'MN' },
    { folder: F.rs, zh: '红蔷薇', en: 'Rosy', aliases: ['Rosy'], modCount: 2, enabledCount: 1, hiddenCount: 1, kind: 'character', c: ['#fb7185', '#4c0519'], bz: '蔷', be: 'RS' },
    { folder: F.ft, zh: '法索', en: 'Firtho', aliases: ['Firtho'], modCount: 1, enabledCount: 1, hiddenCount: 0, kind: 'character', c: ['#c084fc', '#3b0764'], bz: '法', be: 'FT' },
    { folder: '_uncategorized', zh: '未归类', en: 'Uncategorized', aliases: [], modCount: 1, enabledCount: 0, hiddenCount: 1, kind: 'utility', isVirtual: true, c: ['#64748b', '#1e293b'], bz: '?', be: '?' }
  ].map((c, idx) => ({
    folder: c.folder,
    displayName: isEn ? c.en : c.zh,
    canonicalZhName: c.zh,
    canonicalEnName: c.en,
    aliases: c.aliases,
    modCount: c.modCount,
    enabledCount: c.enabledCount,
    hiddenCount: c.hiddenCount,
    hasCover: !c.isVirtual,
    coverUrl: c.isVirtual ? null : coverFor('silver-palace', c.en, c.bz, c.be, c.en, c.c[0], c.c[1]),
    known: true,
    order: idx,
    kind: c.kind,
    isVirtual: c.isVirtual || false,
    selectMode: c.kind === 'utility' ? 'multi' : 'single'
  }))

  const nowTs = Date.now() - 86400 * 1000
  const ashleyMods = [
    {
      characterFolder: F.as,
      folderName: 'Ashley_Mod1',
      name: 'Ashley_Mod1',
      enabled: true,
      hasIni: true,
      previewUrl: svgModThumb('MOD 01', 'UE5 IoStore · Pak / Ucas / Utoc', '#0284c7', '#1e3a8a'),
      updatedAt: nowTs,
      fileCount: 6,
      modKind: 'ue-pak',
      pakFiles: ['Ashley_Mod1_100_P.pak', 'Ashley_Mod1_100_P.ucas', 'Ashley_Mod1_100_P.utoc'],
      requiresRestart: true
    },
    {
      characterFolder: F.as,
      folderName: 'Ashley_Mod2',
      name: 'Ashley_Mod2',
      enabled: true,
      hasIni: false,
      previewUrl: svgModThumb('MOD 02', 'UE5 Blueprint Hotkey Demo', '#7c3aed', '#312e81'),
      updatedAt: nowTs - 86400 * 1000,
      fileCount: 5,
      modKind: 'ue-pak',
      pakFiles: ['Ashley_Mod2_100_P.pak', 'Ashley_Mod2_100_P.ucas', 'Ashley_Mod2_100_P.utoc'],
      requiresRestart: true
    }
  ]

  const endfieldMods = [
    {
      characterFolder: F.zf,
      folderName: 'ZhuangFangyi_Mod1',
      name: 'ZhuangFangyi_Mod1',
      enabled: true,
      hasIni: true,
      previewUrl: svgModThumb('MOD 01', 'XXMI / 3DMigoto Demo', '#0ea5e9', '#1e3a8a'),
      updatedAt: nowTs,
      fileCount: 42,
      modKind: 'xxmi'
    },
    {
      characterFolder: F.zf,
      folderName: 'DISABLED_ZhuangFangyi_Mod2',
      name: 'ZhuangFangyi_Mod2',
      enabled: false,
      hasIni: true,
      previewUrl: svgModThumb('MOD 02', 'Disabled Sample Mod', '#475569', '#0f172a'),
      updatedAt: nowTs - 86400 * 3000,
      fileCount: 38,
      modKind: 'xxmi'
    }
  ]

  const settings = {
    schemaVersion: 4,
    activeGameId,
    onlyShowConfiguredGames: false,
    xxmiRoot: 'D:\\Games\\XXMI',
    auroraRoot: 'D:\\Games\\Aurora',
    games: {
      endfield: { modsPath: 'D:\\Games\\XXMI\\EFMI\\Mods', gamePath: 'D:\\Games\\Hypergryph Launcher\\Launcher.exe', loaderPath: 'D:\\Games\\XXMI\\Resources\\Bin\\XXMI Launcher.exe', engine: 'xxmi' },
      'wuthering-waves': {
        modsPath: 'D:\\Games\\XXMI\\WWMI\\Mods',
        gamePath: 'D:\\Games\\Wuthering Waves\\launcher.exe',
        loaderPath: 'D:\\Games\\XXMI\\Resources\\Bin\\XXMI Launcher.exe',
        engine: 'xxmi',
        engineProfiles: {
          xxmi: { modsPath: 'D:\\Games\\XXMI\\WWMI\\Mods', loaderPath: 'D:\\Games\\XXMI\\Resources\\Bin\\XXMI Launcher.exe' },
          'ue-pak': { modsPath: 'D:\\Games\\Wuthering Waves\\Client\\Content\\Paks\\~mods' }
        }
      },
      'silver-palace': { modsPath: 'D:\\Games\\SilverPalace\\SilverPalace\\Content\\Paks\\AuroraMods', gamePath: 'D:\\Games\\SilverPalace\\SilverPalaceLauncher.exe', loaderPath: 'D:\\Games\\Aurora\\Aurora.exe', engine: 'ue-pak' },
      'neverness-to-everness': { modsPath: '', engine: 'ue-pak' }
    },
    hiddenGameIds: [],
    characterOrders: {},
    modOrders: {},
    recentMods: [
      {
        gameId: activeGameId,
        characterFolder: activeGameId === 'silver-palace' ? F.as : F.zf,
        folderName: activeGameId === 'silver-palace' ? 'Ashley_Mod1' : 'ZhuangFangyi_Mod1',
        name: activeGameId === 'silver-palace' ? 'Ashley_Mod1' : 'ZhuangFangyi_Mod1',
        usedAt: nowTs
      }
    ],
    ui: {
      language: lang,
      sortCharacters: 'custom',
      sortMods: 'recent',
      showHidden: false,
      characterFilter: 'all',
      overlayHotkey: 'Alt+\\',
      reloadHotkey: 'F10',
      overlayPinned: true,
      modSelectMode: 'single',
      allowHotkeySend: true,
      autoReloadModToggle: true,
      autoReloadModPreset: true,
      autoReloadRosterPreset: true,
      autoReloadF10: true,
      autoReloadDelayMs: 600,
      closeBehavior: 'exit',
      envCheckEnabled: true,
      envCheckNeverPrompt: false,
      recentModsLimit: 8,
      autoCheckUpdates: false,
      updateMirrorMode: 'none',
      updateCustomMirror: '',
      includePrereleases: true,
      ignoredUpdateVersion: '',
      ignoredModDirs: [],
      variableIgnoreRules: [],
      presetGamesExpanded: true,
      customGamesExpanded: false
    }
  }

  function snapshotFor(gid) {
    const game = games.find((g) => g.id === gid) || games[0]
    const chars = gid === 'silver-palace' ? silverPalaceChars : endfieldChars
    const totalMods = chars.reduce((s, c) => s + c.modCount, 0)
    const enabledMods = chars.reduce((s, c) => s + c.enabledCount, 0)
    return {
      game,
      settings: settings.games[gid] || { modsPath: '', engine: game.defaultEngine },
      characters: chars,
      totalMods,
      enabledMods,
      modsPathExists: true
    }
  }

  const endfieldAudit = {
    gameId: 'endfield',
    modsPath: 'D:\\Games\\XXMI\\EFMI\\Mods',
    scannedAt: Math.floor(Date.now() / 1000),
    scannedMods: 16,
    scannedIniFiles: 48,
    summary: { high: 1, warning: 3, info: 1 },
    environment: {
      gameId: 'endfield',
      engine: 'xxmi',
      root: 'D:\\Games\\XXMI\\EFMI',
      modsPath: 'D:\\Games\\XXMI\\EFMI\\Mods',
      d3dxPath: 'D:\\Games\\XXMI\\EFMI\\d3dx.ini',
      status: 'ok',
      reloadConfigKey: 'no_modifiers VK_F10',
      reloadConfigDisplay: 'F10',
      loaderVersion: '1.3.2',
      shaderCache: { enabledInIni: true, dirExists: true, fileCount: 1280, totalBytes: 18 * 1024 * 1024 },
      shaderFixes: { dirExists: true, fileCount: 6, sampleFiles: ['a1b2c3d4.hlsl'] }
    },
    items: [
      {
        id: 'hash-intra-1',
        severity: 'high',
        category: 'hash-collision',
        scope: 'intra',
        hash: '7c4e91a2',
        message: isEn ? 'Same-character texture hash overlap: 7c4e91a2 (2 mods)' : '同角色贴图 Hash 重叠：7c4e91a2（涉及 2 个 Mod）',
        detail: isEn ? 'Both enabled mods override the same diffuse texture hash.' : '同一角色下两个已启用 Mod 声明了相同的 Diffuse 贴图 Hash。',
        locations: [
          { characterFolder: F.zf, folderName: 'ZhuangFangyi_Mod1', name: 'ZhuangFangyi_Mod1', file: 'mod.ini', line: 124, section: 'TextureOverrideBody' },
          { characterFolder: F.zf, folderName: 'ZhuangFangyi_Mod2', name: 'ZhuangFangyi_Mod2', file: 'mod.ini', line: 98, section: 'TextureOverrideBody' }
        ]
      },
      {
        id: 'reg-cross-1',
        severity: 'warning',
        category: 'iniparams-contention',
        scope: 'cross',
        register: 'IniParams[120]',
        message: isEn ? 'Global IniParam register contention: IniParams[120] (2 mods)' : '全局 IniParams 寄存器竞争：IniParams[120]（涉及 2 个 Mod）',
        detail: isEn ? 'Cross-character write may leak shared state between scenes.' : '跨角色无门控写入共享寄存器，切人渲染时可能互相影响。',
        locations: [
          { characterFolder: F.ef, folderName: 'Endmin_Mod1', name: 'Endmin_Mod1', file: 'mod.ini', line: 210, section: 'Present' },
          { characterFolder: F.es, folderName: 'Estella_Mod1', name: 'Estella_Mod1', file: 'mod.ini', line: 185, section: 'Present' }
        ]
      },
      {
        id: 'hk-cross-unguarded',
        severity: 'warning',
        category: 'hotkey-collision',
        scope: 'cross',
        hotkey: 'no_modifiers \\',
        message: isEn ? 'Unguarded global hotkey collision: no_modifiers \\ (2 mods)' : '全局无门控快捷键冲突：no_modifiers \\（涉及 2 个 Mod）',
        detail: isEn ? 'At least one utility mod lacks condition/$active guards; flagged in blue on the source category.' : '至少有一个功能 Mod 缺少 condition / $active 门控；主界面仅在源头分类标蓝色键盘。',
        locations: [
          { characterFolder: F.ut, folderName: 'Utility_FX_Mod1', name: 'Utility_FX_Mod1', file: 'plugin.ini', line: 12, section: 'KeyToggle', unguarded: true },
          { characterFolder: F.yv, folderName: 'Yvonne_Mod1', name: 'Yvonne_Mod1', file: 'mod.ini', line: 645, section: 'KeyVariant', unguarded: false }
        ]
      },
      {
        id: 'hk-intra-world',
        severity: 'warning',
        category: 'hotkey-collision',
        scope: 'intra',
        hotkey: 'alt 1',
        message: isEn ? 'Same-category hotkey collision: alt 1 (2 mods)' : '同分类热键冲突：alt 1（涉及 2 个 Mod）',
        detail: isEn ? 'Both active utility mods bind Alt+1 and will toggle simultaneously.' : '同一分类内两个已启用 Mod 绑定了相同按键。',
        locations: [
          { characterFolder: F.ow, folderName: 'OpenWorld_HUD_Mod1', name: 'OpenWorld_HUD_Mod1', file: 'hud.ini', line: 19, section: 'KeyToggle', unguarded: true },
          { characterFolder: F.ow, folderName: 'OpenWorld_Camera_Mod2', name: 'OpenWorld_Camera_Mod2', file: 'camera.ini', line: 27, section: 'KeyToggle', unguarded: true }
        ]
      },
      {
        id: 'hk-cross-guarded',
        severity: 'info',
        category: 'hotkey-collision',
        scope: 'cross',
        hotkey: 'ctrl 9',
        message: isEn ? 'Cross-character guarded hotkey reuse: ctrl 9 (2 mods)' : '跨角色条件门控热键复用：ctrl 9（涉及 2 个 Mod）',
        locations: [
          { characterFolder: F.pl, folderName: 'Perlica_Mod1', name: 'Perlica_Mod1', file: 'mod.ini', line: 88, section: 'KeyVar', unguarded: false },
          { characterFolder: F.cq, folderName: 'ChenQianyu_Mod1', name: 'ChenQianyu_Mod1', file: 'mod.ini', line: 91, section: 'KeyVar', unguarded: false }
        ]
      }
    ]
  }

  const spAudit = {
    gameId: 'silver-palace',
    modsPath: 'D:\\Games\\SilverPalace\\SilverPalace\\Content\\Paks\\AuroraMods',
    scannedAt: Math.floor(Date.now() / 1000),
    scannedMods: 8,
    scannedIniFiles: 8,
    summary: { high: 1, warning: 2, info: 1 },
    environment: {
      gameId: 'silver-palace',
      engine: 'ue-pak',
      root: 'D:\\Games\\SilverPalace\\SilverPalace\\Content\\Paks\\AuroraMods',
      modsPath: 'D:\\Games\\SilverPalace\\SilverPalace\\Content\\Paks\\AuroraMods',
      d3dxPath: '',
      status: 'ok',
      auroraExe: 'D:\\Games\\Aurora\\Aurora.exe',
      everlightReady: true,
      auroraAddons: [
        { key: 'csn_rem', label: isEn ? 'Censorship Remover' : '反虚化 (Censorship Remover)', enabled: true },
        { key: 'uid_rem', label: isEn ? 'Hide UID' : '隐藏 UID', enabled: true }
      ],
      conflictingWin64Files: []
    },
    items: [
      {
        id: 'ue-asset-1',
        severity: 'high',
        category: 'pak-asset-collision',
        scope: 'intra',
        message: isEn ? '2 overlapping UE asset path(s) across 2 mods' : '2 个 Mod 存在 2 处重叠的 UE 资产路径覆盖',
        detail: isEn ? 'Examples: SilverPalace/Content/ArtRes/Ashley/SK_Ashley_Body.uasset' : '示例路径：SilverPalace/Content/ArtRes/Ashley/SK_Ashley_Body.uasset',
        locations: [
          { characterFolder: F.as, folderName: 'Ashley_Mod1', name: 'Ashley_Mod1', file: 'Ashley_Mod1_100_P.pak', line: 0 },
          { characterFolder: F.as, folderName: 'Ashley_Mod2', name: 'Ashley_Mod2', file: 'Ashley_Mod2_100_P.pak', line: 0 }
        ]
      },
      {
        id: 'ue-spf-1',
        severity: 'warning',
        category: 'ue-plugin-overlap',
        scope: 'env',
        message: isEn ? 'Duplicate anti-dithering active: SPF.asi and Aurora (Censorship Remover)' : '反虚化功能重复启用：SPF.asi 与 Aurora（反虚化）同时开启',
        detail: isEn ? 'Both SPF ([Runtime] disable_camera_fade = true) and Aurora (csn_rem) are enabled.' : 'SPF 与 Aurora 反虚化同时开启，建议在 _SPF/spf.ini 或 Aurora 中关闭其中一侧。',
        locations: []
      },
      {
        id: 'ue-hk-intra',
        severity: 'warning',
        category: 'hotkey-collision',
        scope: 'intra',
        hotkey: 'NumPad1',
        message: isEn ? 'Same-character UE hotkey conflict: NumPad1 (2 mods)' : '同角色 UE 热键冲突：NumPad1（涉及 2 个 Mod）',
        locations: [
          { characterFolder: F.as, folderName: 'Ashley_Mod1', name: 'Ashley_Mod1', file: 'mod.ini', line: 12, section: 'ToggleOutfit', unguarded: true },
          { characterFolder: F.as, folderName: 'Ashley_Mod2', name: 'Ashley_Mod2', file: 'Ashley_Mod2_100_P.utoc', line: 0, section: 'BP_SP_MeshToggleActor', unguarded: true }
        ]
      },
      {
        id: 'ue-hk-cross',
        severity: 'info',
        category: 'hotkey-collision',
        scope: 'cross',
        hotkey: '/',
        message: isEn ? 'Cross-character UE hotkey reuse: / (2 mods)' : '跨角色 UE 热键复用：/（涉及 2 个 Mod）',
        locations: [
          { characterFolder: F.ft, folderName: 'Firtho_Mod1', name: 'Firtho_Mod1', file: 'Firtho_Mod1_100_P.utoc', line: 0, section: 'ABP_Demo', unguarded: false },
          { characterFolder: F.al, folderName: 'Alf_Mod1', name: 'Alf_Mod1', file: 'Alf_Mod1_100_P.utoc', line: 0, section: 'ABP_Demo', unguarded: false }
        ]
      }
    ]
  }

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }

  const callbacks = new Map()
  let nextCbId = 1

  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: cfg.windowLabel || 'main' },
      currentWebview: { label: cfg.windowLabel || 'main' }
    },
    convertFileSrc: (path) => path,
    transformCallback: (cb) => {
      const id = nextCbId++
      callbacks.set(id, cb)
      return id
    },
    unregisterCallback: (id) => {
      callbacks.delete(id)
    },
    invoke: async (cmd, args = {}) => {
      switch (cmd) {
        case 'bootstrap':
          return { settings, games, snapshot: snapshotFor(activeGameId), appVersion: '4.0.0-beta.1', pendingPresetCount: 0, rosterMap: {}, customLocales: [] }
        case 'scan_game':
          return snapshotFor(args.gameId || activeGameId)
        case 'switch_game':
          settings.activeGameId = args.gameId || activeGameId
          return snapshotFor(settings.activeGameId)
        case 'get_mods':
          if (args.gameId === 'silver-palace') return ashleyMods
          return endfieldMods
        case 'get_mod_details_cmd':
          if (args.gameId === 'silver-palace') {
            return {
              characterFolder: F.as,
              folderName: 'Ashley_Mod1',
              name: 'Ashley_Mod1',
              path: `D:\\Games\\SilverPalace\\SilverPalace\\Content\\Paks\\AuroraMods\\${F.as}\\Ashley_Mod1`,
              enabled: true,
              fileCount: 6,
              sizeBytes: 184 * 1024 * 1024,
              updatedAt: nowTs,
              iniFiles: ['mod.ini'],
              hotkeys: [
                { section: isEn ? 'Outfit Variant' : '外套与裙摆', key: 'NumPad1', keyType: 'spf-ini', sourceFile: 'mod.ini', line: 12 },
                { section: isEn ? 'Accessory Toggle' : '配饰款式', key: 'Alt+NumPad3', keyType: 'spf-ini', sourceFile: 'mod.ini', line: 18 },
                { section: 'BP_SP_MeshToggleActor', key: '0', keyType: 'ue-blueprint', sourceFile: 'Ashley_Mod1_100_P.utoc' }
              ],
              previewUrl: svgModThumb('MOD 01', 'UE5 IoStore · Pak / Ucas / Utoc', '#0284c7', '#1e3a8a'),
              modKind: 'ue-pak',
              pakFiles: ['Ashley_Mod1_100_P.pak', 'Ashley_Mod1_100_P.ucas', 'Ashley_Mod1_100_P.utoc'],
              pakMissingCompanions: false,
              modMeta: { author: 'DemoAuthor', version: '1.2.0', supportLink: 'https://example.com' },
              docFiles: ['README.txt', 'CHANGELOG.md'],
              requiresRestart: true
            }
          }
          return {
            characterFolder: F.zf,
            folderName: 'ZhuangFangyi_Mod1',
            name: 'ZhuangFangyi_Mod1',
            path: `D:\\Games\\XXMI\\EFMI\\Mods\\${F.zf}\\ZhuangFangyi_Mod1`,
            enabled: true,
            fileCount: 42,
            sizeBytes: 92 * 1024 * 1024,
            updatedAt: nowTs,
            iniFiles: ['mod.ini'],
            hotkeys: [
              { section: 'KeyOutfit', key: 'Alt+1', sourceFile: 'mod.ini', line: 42 },
              { section: 'KeyHair', key: 'Alt+2', sourceFile: 'mod.ini', line: 56 }
            ],
            previewUrl: svgModThumb('MOD 01', 'XXMI / 3DMigoto Demo', '#0ea5e9', '#1e3a8a'),
            modKind: 'xxmi'
          }
        case 'audit_game_conflicts':
          return (args.gameId || activeGameId) === 'silver-palace' ? spAudit : endfieldAudit
        case 'scan_character_hash_conflicts':
          return []
        case 'check_environment':
          return [endfieldAudit.environment, spAudit.environment]
        case 'get_mod_presets':
        case 'list_mod_presets':
          return []
        case 'get_roster_presets':
        case 'list_roster_presets':
          return [{ id: 'p1', name: isEn ? 'Daily Outfit' : '日常穿搭', gameId: activeGameId, updatedAt: nowTs, assignments: [] }]
        case 'get_pending_preset_count':
          return 0
        case 'get_overlay_hotkey':
          return 'Alt+\\'
        case 'app_info':
          return { version: '4.0.0-beta.1', electron: 'tauri-2', node: 'rust', chrome: 'webview2', platform: 'windows', userData: 'C:\\Users\\Demo\\AppData\\Roaming\\ModDeck' }
        case 'get_install_mode':
          return { mode: 'installer', exeDir: 'C:\\Program Files\\ModDeck' }
        case 'get_roster_status':
          return { remoteUrl: 'https://raw.githubusercontent.com/yuzhoujun/ModDeck/main/roster.json', updatedAt: '2026-12-27', gameCounts: { endfield: 24, 'silver-palace': 21 }, hasRemoteCache: true }
        case 'get_storage_overview':
          return { categories: [], backups: [], totalBytes: 0 }
        case 'get_d3dx_sync_status':
          return { pendingCount: 0, isDirty: false }
        case 'analyze_mod_ini':
          return { totalVars: 0, transientCount: 0, ignoreFileExists: false, localIgnoreRules: [], variables: [], dependencies: [], hashes: [], oversizedDds: [] }
        case 'plugin:event|listen':
          return 1
        case 'plugin:event|unlisten':
          return null
        default:
          return { ok: true }
      }
    }
  }
})()
