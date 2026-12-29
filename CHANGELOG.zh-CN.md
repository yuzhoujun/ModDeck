# 更新日志

[English (CHANGELOG.md)](CHANGELOG.md) | [v1.0.0 ~ v2.5.0 历史归档](docs/CHANGELOG_V2_ARCHIVE.md)

本项目采用 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 结构与标准 [SemVer 2.0.0](https://semver.org/lang/zh-CN/) 语义化版本规范。

## [Unreleased]

## [4.0.0] - 2026-12-29

### 新增（Added）

- **多引擎架构（`schemaVersion: 4`）**：引入 `ModEngine`（`xxmi` / `ue-pak`）抽象与分引擎 `engineProfiles`（支持从 v3 无损迁移），内置游戏目录扩展至 **8 款**（`EFMI`、双引擎 `WWMI`、`ZZMI`、`SRMI`、`GIMI`、`HIMI`、`白银之城`、纯 UE Pak `异环`），自定义通用游戏同步支持双引擎切换。
- **UE4/UE5 Pak 与 Aurora 互通（`ue_pak.rs`）**：仅切换 `.pak` ↔ `.pak.disabled`（不动 `.ucas`/`.utoc`），兼容一级平铺（虚拟 `_uncategorized` 与一键「按角色智能归类」）及 Aurora 分组前缀 `AU GRP - `，支持一键「统一目录语言」、`mod.json` 元信息与随包文档预览，以及三档启动对齐（`Aurora --quick-start` 前自动原子同步 `selected_game`）。
- **智能多游戏导入工作台与分片流式拖入**：识别 `xxmi` / `ue-pak` / `asi`（拦截指引）/ `unknown` 载荷，支持同批混合导入逐项独立切换目标游戏与角色、自动剥离 `MOD\` / `AuroraMods\` 套娃层并保留上层说明与元信息、校验 IoStore 三件套完整性，并将拖入文件改为 **8 MiB 分片流式传输（上限 4 GiB）**，彻底解决大体积压缩包导致的 WebView2 OOM 白屏崩溃。
- **离线零注入 UE5 蓝图热键提取与 SPF `mod.ini` 解析**：纯 Rust 只读解析未加密 `.utoc`/`.ucas` Zen Package `FNameMap` 提取蓝图按键，并优先解析声明式 SPF `mod.ini`，同步接入 `ModDetailsPanel` 与恢复的 UE Pak `overlay-detail` 副窗口。
- **Aurora 快捷悬浮窗热键**：为 Aurora 游戏接入 `F9 显隐` 与 `F10 重载`，同步「仅显示已配置游戏」筛选。
- **UE5 `.utoc` 资产重叠与插件功能重叠审计**：第一层结构检查 + 第二层经典 `.pak` 及已启用 `.utoc` `.uasset`/`.umap` 路径重叠（忽略禁用态 `.pak.disabled`）+ **`SPF.asi`/`spf.ini` 与 Aurora 精确重叠检测** + 通用功能桶重叠启发式检测 + UE 热键冲突审计（功能目录 `utility` 撞键升级为 `warning` + 蓝色键盘）。
- **角色头像包（`.zip`）导入与主窗口拖拽识别**：入口置于 **设置 -> 导入与扫描**，支持直接拖入带 `"format": "moddeck-cover-pack"`（或含 `packName` 与非空 `games` 的有效 v1/v2 `manifest.json`）的头像包（独立或与 Mod 混拖）。单行置顶显示在导入工作台顶部，默认按非覆盖、仅已配置游戏直接导入；点击「自定义导入」进入交互面板，支持 `原画 / 高清 / 流畅` 三档画质、多皮肤自动择优、分游戏可折叠吸顶卡片与独立快捷勾选（兼容 `AU GRP - ` 前缀，不修改游戏目录）。
- **8 游戏男女主角名录补全与中性别名防碰撞**：补齐全部 8 款内置游戏独立男女主角条目（`空`/`荧`、`穹`/`星`、`哲`/`铃`、`海基`/`雾宁`、`男漂泊者`/`女漂泊者`、`男主`/`女主`、`寻梦者`），并在头像包匹配时排除多角色共享的中性别名（如 `侦探` / `漂泊者` / `旅行者` / `开拓者` / `管理员` / `零`），防止跨性别误合并。
- **自定义右键菜单与同引擎移动**：禁用 WebView2 默认右键菜单，新增单 Mod 自定义右键菜单与同引擎跨分类 / 跨游戏移动（`move_mod`）。
- **零侵入 2× 自动截图流水线**：新增 `scripts/screenshots/`（IPC 模拟沙箱 + 本机无头 Edge 2× Retina），一条命令 `npm run docs:screenshots` 生成中英双语高清 WebP 截图，不改动业务代码与安装包体积。
- **设置页重构**：升级为 6 栏左侧垂直导航、拆分为「游戏加载器 / 可折叠预设游戏 / 可折叠其他游戏」独立圆角卡片，并支持双引擎环境卡片并行展示。

### 变更（Changed）

- **双引擎冲突视觉语言统一**：UE 冲突作用域统一为 `"intra"` / `"cross"` / `"env"`，补齐 UE 角色详情页横幅与语义标签，XXMI 角色横幅同步「冲突审计」按钮，区分黄/蓝键盘悬停提示与 UE 折叠区标题，并将更新区重装按钮细分为最新版 / 最新正式版 / 最新预发布版。
- **全链路性能与流畅度优化**：重盘 I/O Tauri 命令（`bootstrap` / `scan_game` / `get_mods` / `get_mod_details_cmd` / `toggle_mod_cmd` / `scan_character_hash_conflicts` / `audit_game_conflicts` / `clear_shader_cache`）全面异步化至 `spawn_blocking`，消除本地切换双重刷新风暴，增加 350ms 防抖与状态签名门控审计、`ShaderCache` 30s TTL 缓存、单次 `.utoc` 复用解析与隐藏态 `OverlayApp` 懒刷新。

### 修复（Fixed）

- **修复头像包导入面板无法滚动**：为 `.cover-pack-group` 补充 `flex-shrink: 0` 并移除 `overflow: hidden`，修复 Flexbox 压缩裁切导致滚轮失效的问题，并新增不透明吸顶分组标题栏。

### 移除（Removed）

- 移除历史旧版 Electron v2 残留清理横幅、卡片与 IPC，以及旧版 `docs/ModDeck.*.png` 截图（已由 `docs/screenshots/*.webp` 取代）。

## [3.2.0] - 2026-12-03

### 新增（Added）

- **非 API 更新兜底链路补全更新明细（`releases.atom`）**：新增对 `github-atom` 与 `mirror-atom` 源中 `<content type="html">` 的安全提取与清洗转写，在 `api.github.com` 触发限流或不可达回退至 Atom 链路时，「设置 -> 关于」仍能按当前语言正常渲染版本更新日志。
- **双语 README 新增第 9 节「关联仓库与致谢」并清理冗余目录**：在双语 README 正式列出前置仓库 [SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher) 与参考仓库 [BakaMai/EFMI-Conflict-Auditor](https://github.com/BakaMai/EFMI-Conflict-Auditor)，并清理未被引用的 `docs/image/` 残留目录。
- **按分类独立持久化「单选 / 多选」切换模式（`#10`）**：在 `characters.json` 元数据中为每个角色/功能分类独立保存 `selectMode`（`'single' | 'multi'`，未单独配置过的分类自动继承默认策略 `ui.modSelectMode`），主界面分类页与游戏内快捷浮窗实时双向同步，互不串联。
- **全局 `<GlobalTooltip />` 暗色玻璃浮层接管**：在主窗口与两个快捷浮窗入口统一挂载顶层 Portal 提示组件，自动接管全软件既有与后续新增的 `title` 悬停提示，彻底消除系统白底默认提示框及父子重叠双重提示，支持 `data-tooltip-instant` 瞬时响应与屏幕边界自适应防裁切。
- **「设置 -> 关于」支持「接收预发布版本」开关与联动重装**：新增 **接收预发布测试版本（Pre-release）** 持久化勾选框（默认关闭，严格决定检测更新与「重装」按钮的目标版本池：关闭仅限「正式版」池，开启为「正式版 + 预发布测试版」池），并按目标版本池展示 **重装当前最新版 / 重装最新正式版** 一键操作。
- **跨 Mod `IniParams`（`x100..x255`）寄存器竞争与 `[Present]` 门控审计**：沿着 `[Present]` -> `CommandList*` 调用链与各配置段静态扫描 `x/y/z/w 100..255` 全局寄存器读写，按 Mod 合并汇总无条件 `[Present]` 写入、按相同参与 Mod 集合合并跨 Mod 寄存器竞争提示（大幅消除单 Mod 数十条重复刷屏），并在「冲突审计」弹窗新增「变量寄存器」分类过滤芯片。
- **无门控小索引 `handling = skip` 与终末地 EFMI 专项兼容提醒**：为 `match_index_count <= 24` 且缺少 `$` 条件保护的 `[TextureOverride*]` `handling = skip` 段生成低噪提示；仅针对终末地 / EFMI 目录检测遗留接口引用（`CrossIBClassifier`、`record_bones_cs`、`redirect_cb1_cs`）及 `$required_efmi_version` 高于本地已安装 EFMI 版本的提醒。
- **超大 `.dds` 贴图（> 32 MiB）加载提示与脱敏 Markdown 诊断摘要一键复制**：基于文件元数据零解码扫描单文件超过 32 MiB 的 `.dds` 贴图并在「Mod 详情 -> 静态诊断」与「冲突审计」中展示；审计弹窗底部新增「复制诊断摘要」按钮（`format_conflict_audit_markdown`），生成不含本地绝对磁盘路径的精简 Markdown 诊断上下文。
- **主界面三通道正交冲突提示与角标直达审计（`#8`）**：将角色卡外框（仅同分类内渲染/FX 插件冲突）、右上角圆点（仅跨分类/全局渲染冲突，且仅高危脉冲呼吸，警告全部静态）与小键盘微标（仅快捷键冲突，不染边框、不闪烁）各司其职拆分开；悬停卡片或角标可查看结构化分项摘要，点击圆点或小键盘可直接打开「冲突审计」弹窗并自动筛选至对应分类及问题类型；主界面筛选下拉框同步新增「仅看有冲突」。
- **`.ini` 源文件一键打开（`open_mod_ini_file`）**：在「冲突审计」明细行与「Mod 详情」的热键绑定行 / INI 列表芯片上新增快捷入口，经路径越界与扩展名校验后直接调用系统默认编辑器打开对应 `.ini` 文件。
- **逐游戏自动识别 `d3dx.ini` 重载键与刷盘间隔迁移（「设置 -> 环境」）**：后端自动从各游戏根目录 `d3dx.ini` 解析 `reload_config`（触发重载时按当前游戏实际配置发送对应按键）与 `settings_auto_save_interval`；移除「高级」页的全局手动改键与单游戏刷盘下拉框，改在「设置 -> 高级」展示自动识别结果与跨游戏键位不一致提醒，并在「设置 -> 环境」各游戏卡片中就地配置各游戏的 `settings_auto_save_interval`（支持多游戏一键「同步全部游戏」）。
- **快捷键分级碰撞审计与弹窗分类筛选**：`audit_game_mods_conflicts` 现会归一化扫描所有 `[Key*]` 绑定，将同角色撞键及跨角色无 `condition` 门控撞键标为 `warning`，将带条件门控的跨角色热键复用归入默认折叠的 `info` 分区；审计弹窗新增「全部 / 渲染与插件 / 快捷键」分类过滤芯片。
- **批量导入同批重名目标防覆盖校验**：在导入预览弹窗检测同一次勾选内指向同一角色下同一目标/覆盖目录的多项候选，标出「同批目标冲突」并禁止直接提交，避免前项被后项静默顶进备份。
- **Mod 覆盖备份历史与目录快捷打开（`#9`）**：在「设置 -> 存储与备份」的「本地数据与存储」及「Mod 覆盖备份历史」标题栏均新增「打开备份目录」按钮（`open_path("backups")`），并在每条历史备份条目补充「打开该备份目录」图标按钮（`open_backup_folder`）直接定位具体备份文件夹。
- **内置角色词库更新与逗号分隔别名支持**：同步更新 5 款内置游戏截至 `2026-11-25` 的官方中英文角色数据（含终末地 `Typhoeus` 与旧别名 `Tiphlos`），为全部条目显式保留 `"aliases"` 键并支持 `,` / `，` 分隔字符串反序列化。

### 变更（Changed）

- **冲突审计支持按当前筛选结果导出与复制**：按当前选中角色分类联动刷新顶部严重级别计数；当启用任意筛选条件（角色、分类或严重度）时，底部「导出 TXT 报告」与「复制诊断摘要」将按当前筛选视图导出并显式标注筛选条目数。
- **环境检查卡片根目录直达与「同步全部游戏」按钮常显**：将「设置 -> 环境」卡片右上角 `Root:` 路径胶囊改为可点击直接打开对应加载器根目录，移除底部冗余的打开目录按钮；在每条 `d3dx.ini` 刷盘间隔下拉框旁常驻显示「同步全部游戏」按钮（仅配置单个游戏时置灰并在悬停提示需要至少 2 个已配置 `d3dx.ini` 的游戏）。
- **启动前冲突拦截降噪与快捷窗口按钮文案明确化**：启动游戏或加载器前的确认弹窗改为仅针对高危或渲染/插件类冲突拦截提示（纯快捷键冲突不再打断启动）；将「设置 -> 高级 -> 快捷窗口」中清空呼出热键按钮的文案由「已禁用」更正为「清除」（为空时置灰禁用）。

### 修复（Fixed）

- **修复仅含寄存器警告的角色卡点击黄点跳转至空列表**：为角色卡片分开统计纯渲染/插件跨分类警告与 `IniParams` 寄存器警告，点击角标按需精准定位至「渲染与插件」「变量寄存器」或「全部」，并用 `<GlobalTooltip />` 替换角标临时 CSS `::after` 气泡彻底消除双提示框重叠。
- **修复英文界面角标悬停提示缺失并优化提示框显示**：在 `i18n` 查找链中补充先回退对应激活语言内置词典，并将角色卡右上角冲突圆点/小键盘提示移出封面裁剪区改用自适应悬停气泡，修复英文模式下小键盘角标无法正常弹出悬停提示的问题。
- **修复跨分类无门控热键冲突“连坐”主界面角色卡（`#8`）**：在 `hotkey:global-unguarded:*` 审计结果中按 Mod 单独记录是否缺少 `condition` / `$active` 门控（`unguarded`），主界面小键盘角标仅点亮真正缺少门控的源头分类，不再连坐已规范配置条件门控的其它无辜角色，并在审计弹窗中显式标出「缺少 condition」条目。

- **修复文件夹 Mod 拖入导入失效并补充多选提示（`#6`）**：为浏览器主窗口拖放流程补充 `webkitGetAsEntry` 目录树递归解析与后端 `stage_dropped_folder_file` 暂存（支持提交/取消自动清理及 2 GiB 体积保护），使直接拖入 Mod 文件夹无需改动内部拖拽排序即可正常导入解析；同时在「导入文件夹」菜单项补充可按 `Ctrl` / `Shift` 多选的提示。
- **修复同名 Mod 冲突检测失效及保留禁用状态（`#7`）**：导入预览弹窗自动按去除 `DISABLED_` 前缀的纯净名匹配角色目录下已有 Mod 并标出「检测到同名 Mod」（提供显式「新增并保留原有」选项）；后端在未指定替换且不覆盖时校验纯净名冲突避免同一 Mod 启用/禁用副本并存，覆盖已禁用 Mod 时备份旧目录并保持 `DISABLED_` 禁用状态。

## [3.1.0] - 2026-11-23

### 新增（Added）

- **全角色方案分游戏拆分存储与无感自动迁移**：启动或访问预设方案时，自动将根目录遗留的 `%APPDATA%\ModDeck\roster-presets.json` 无感拆分迁移至各游戏独立文件 `%APPDATA%\ModDeck\presets\<gameId>\roster-presets.json` 并按条目 ID 合并去重；完全兼容导入旧版 `.moddeck-bundle` 配置迁移包。
- **`d3dx.ini` 规则直连开关与环境检查重排版（「设置 -> 环境」）**：新增 `[Include]` `exclude_recursive = DISABLED*` 与 `[Rendering]` `cache_shaders = 1 / 0` 一键切换按钮，采用绿/黄底纹规则行直观区分状态，并在卡片右上角展示完整根目录；将 `EFMI-MCP`、`_*`、`.*` 及自定义「**ModDeck 库扫描与冲突审计忽略目录**」拆分为独立卡片，明确区分 ModDeck 自身过滤与 XXMI 加载器规则。
- **在线版本检测、国内镜像加速与一键升级（「设置 -> 关于」）**：遵循默认严格离线原则（默认关闭后台检查，仅在手动点击或用户主动勾选开启后联网）；构建四级抗限流检测链路（`api.github.com` REST API -> 无 API 速率限制的 `github.com/releases/latest` 重定向与 `releases.atom` 订阅 -> 镜像代理 Atom / `raw.githubusercontent.com` -> 区分稳定/预发布信道的 `jsDelivr` CDN）；启动检测到新版时仅在每次软件启动（托盘呼出主窗口不重复弹出）在右下角展示不阻塞点击的轻浮窗提醒，支持悬停暂停、延时自动淡出、关闭以及按版本号生效的「不再提醒此版本」；内置官方直连、`ghfast.top`、`gh-proxy.org` 与自定义镜像，安装版升级调起完整 NSIS 安装向导以保留完成页的启动与桌面快捷方式选项，便携版支持无注册表原地覆盖并前置拉起窗口展示升级成功轻提示，并在「关于」卡片中自动截取当前语言对应段落渲染 Markdown 更新明细。

### 修复（Fixed）

- **修复 NSIS 安装版「打开语言包目录」指向空数据目录（`#4`）**：在 `tauri.conf.json` `bundle.resources` 中将 `languages/*.json` 一并打包至安装包程序同级目录，与便携版目录结构保持一致，同时保留 `%APPDATA%\ModDeck\languages\` 更高优先级的用户自定义覆盖机制。
- **修复零持久化变量 Mod 串读其他 Mod 变量导致默认预设无重复保护（`#5`）**：修复 `read_active_d3dx_user_variables` 在 Mod 无 `persist` 变量声明时未校验路径归属当前 Mod 文件夹，误把 `d3dx_user.ini` 内其他 Mod 变量写入新预设从而绕过与 `__default__` 重复校验的问题。
- **修复英文界面保存预设提示硬编码中文 `"默认"` 并禁止占用保留名**：当实机状态与出厂默认预设一致时，前端结合 `duplicatePresetId` 与当前语言精确本地化提示为 `"Default"` / `"默认"`；前后端同步禁止新建或保存以 `Default`、`默认`、`默认 (初始)` 等保留名称命名的自定义预设。
- 统一 `ini_analysis` 全局冲突审计与 `library` 扫描忽略逻辑，避免 `_ModDeck_Preset_Bridge` 等下划线内部桥接目录及外部沙盒目录产生误报。

## [3.0.1] - 2026-11-19

### 新增（Added）

- **Windows NSIS 安装/卸载包（`ModDeck-<version>-win-x64-setup.exe`）**：新增标准 NSIS 安装包构建脚本 `npm run package:installer`，与便携 ZIP 并行提供下载；支持中英文界面随系统匹配、基于注册表自动定位原安装路径实现后续无感覆盖升级，并通过 `src-tauri/windows/hooks.nsh` 在真实卸载且勾选「删除应用数据」时同步清理 `%APPDATA%\ModDeck\`。
- **旧版 Electron 数据目录检测与一键规范清理**：新增后端命令 `clean_legacy_electron_data` 及主界面横幅 /「设置 -> 存储与备份」清理卡片，自动识别旧版 `v2.x` Electron 浏览器缓存、`ModDeckKeyHelper-v2`、已废弃的 `mod-presets.json` 与 v2 旧日志并安全清除，不触碰任何现用预设、封面、配置与 Mod 备份。
- **仓库内持久化路线图与灵感记录**：新增 `docs/ROADMAP.md` 与 `docs/ROADMAP.zh-CN.md`，记录 `v3.1.0`（全角色池分游戏拆目录无感迁移、支持镜像加速的在线升级）及后续功能待办。

### 修复（Fixed）

- 修正「设置 -> 关于」页中的运行时字段标签（「应用框架」/「后端内核」），移除遗留的 Electron / Node.js 文案标注。

## [3.0.0] - 2026-11-19

### 新增（Added）

- **Tauri 2 + Rust 原生后端架构**：以 Tauri 2、Rust 与系统 WebView2 替代原 Electron 主进程、内置 Chromium 运行时及外部 `ModDeckKeyHelper` 辅助程序，打包为单文件 `ModDeck.exe`。
- **原生压缩包与多编码解析引擎**：内置 `.zip` / `.7z` / `.rar` 流式解析解压、多字符集乱码纠偏（`UTF-8`、`CP437`、`GB18030`、`Big5`、`Shift-JIS`、`EUC-KR`）、加密压缩包密码弹窗重试以及拖放暂存目录自动回收。
- **导入升级目标手选与重命名**：在 `ImportPreviewModal` 中支持单条编辑目标文件夹名，以及从所属角色现有 Mod 列表中手选需要覆盖升级的旧版条目（自动备份旧目录，并兼容 `DISABLED_<同名>` 目录触发覆盖备份）。
- **INI 热键类型识别与提醒**：解析 `[Section]` 内的 `type` 属性，在 Mod 详情与 `overlay-detail` 中为 `type = hold`、纯修饰键组合（如 `CTRL ALT`）和鼠标交互键（如 `VK_LBUTTON`）展示轻量标签与提示，防止误触发或报错。
- **WebView2 运行库启动前置检测**：启动前检索 Windows 注册表 Evergreen WebView2 运行库状态，缺失时弹出双语提示并引导打开微软官方下载页面。
- **Win32 原生联动与监听**：实现原生 `SendInput` 扫描码发送（覆盖标点符号键、`VK_*`、十六进制虚拟键与 `no_*` 修饰键释放）、`CreateToolhelp32Snapshot` 进程检测、`ShellExecuteW` UAC 提权启动、`FindFirstChangeNotificationW` 实时目录与 `d3dx_user.ini` 监听、系统回收站删除及双语托盘菜单。

### 变更（Changed）

- **便携分发包结构**：便携 ZIP 精简为单文件 `ModDeck.exe` 搭配 `languages/` 词典目录与 `README.txt`，移除 `ModDeck.cmd` 与 Chromium `--no-sandbox` 兼容启动逻辑，并完整沿用原有 `%APPDATA%\ModDeck\` 用户数据。
- **管理界面与交互优化**：Mod 删除改为先弹窗确认再移入回收站，多选模式补充全选 / 取消全选 / 批量删除，变量与静态诊断详情移入可纵向滚动的弹窗展示，精简 Mod 卡片副行展示；将默认快捷悬浮窗呼出热键调整为 `Alt+\`，并取消方案池批量按钮的 `Alt+U` / `Alt+R` 键盘快捷键绑定。
- **文档与 CI 体系升级**：调整为英文主入口文档与完整简体中文平行文档结构（`README.md` / `README.zh-CN.md`、`CHANGELOG.md` / `CHANGELOG.zh-CN.md`），并将 GitHub CI 更新为校检 `typecheck`、`i18n:check`、`cargo test` 与 `tauri build --no-bundle`。

### 修复（Fixed）

- 修复部分目录权限受限环境下 WebView2 初始化失败的问题，增加 `AppData\Local` 隔离恢复目录回退机制。
- 修复在 Windows 同步命令内创建 `overlay-detail` 窗口导致主消息循环死锁与界面持续转圈的问题，改为 `async` 异步窗口管理并在启动阶段预创建。
- 修复 `open_path` 对 `"data"`、`"logs"`、`"languages"`、`"game"`、`"loader"` 路径的定位逻辑（对 `.exe` 文件改用 `explorer.exe /select` 高亮定位，避免误启动程序）。
- 补充 `set_overlay_hotkey` 与 `set_reload_hotkey` 冲突校验，避免与重载快捷键冲突。
- 修复预设池未保存实机改动（`is-dirty`）下拉框在 WebView2 弹出层中底色发白导致选项文字难以辨认的问题。

### 移除（Removed）

- 在 `main` 主干分支彻底移除 Electron 旧主进程/预加载源码（`src/main`、`src/preload`）、构建与类型配置（`electron.vite.config.ts`、`tsconfig.node.json`、`scripts/prepare-smoke.mjs`）、Electron 相关 npm 依赖（`electron`、`electron-builder`、`electron-vite`、`7zip-bin`、`node-unrar-js`）、`ModDeck.cmd` 启动包装脚本及外部按键 helper 依赖（完整 Electron v2 代码保留在 `legacy/electron` 分支归档）。
