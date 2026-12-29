# ModDeck

[![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078D4?logo=windows&logoColor=white)](#5-环境要求与兼容说明)
[![Stack](https://img.shields.io/badge/Arch-Tauri%202%20%7C%20Rust%20%7C%20React%20%7C%20TypeScript-FFC131?logo=tauri&logoColor=white)](docs/ARCHITECTURE.zh-CN.md)
[![Mode](https://img.shields.io/badge/Mode-Local--First-8B5CF6)](docs/ARCHITECTURE.zh-CN.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![CI](https://github.com/yuzhoujun/ModDeck/actions/workflows/ci.yml/badge.svg)](https://github.com/yuzhoujun/ModDeck/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yuzhoujun/ModDeck?label=release&cacheSeconds=300)](https://github.com/yuzhoujun/ModDeck/releases/latest)

[English Documentation (README.md)](README.md) | [v2 -> v3 无损迁移指南](docs/MIGRATION_V2_TO_V3.zh-CN.md)

面向 **3DMigoto / XXMI** 与 **UE4/UE5 Pak（Aurora）** 双引擎游戏的开源、本地优先（Local-First）Windows Mod 管理器与游戏内快捷悬浮工作台（基于 Tauri 2 + Rust 原生后端与系统 WebView2）。

ModDeck 专职在磁盘与配置层面管理 `Mods` / `AuroraMods` 目录：`DISABLED_` 与 `.pak.disabled` 启停、智能多引擎导入识别、单 Mod 变体预设（XXMI）、全角色池双分池搭配方案、离线零注入 UE5 IoStore `.utoc`/`.ucas` 蓝图热键提取与 SPF `mod.ini` 解析、跨引擎深度冲突审计与游戏内快捷浮窗。底层拦截与加载完全交给外部加载器（**XXMI** 或 **Aurora**）——ModDeck **绝不捆绑第三方加载器二进制、绝不注入 DLL、不读写游戏内存、不修改游戏本体可执行文件**。

---

## 1. 下载与快速上手

> [!IMPORTANT]
> **前置要求与零捆绑边界**：
> 本软件为纯本地 Mod 资源管理与快捷操作台，**不内置 XXMI、Aurora 或 Everlight 安装包**。请先从官方仓库完成对应加载器环境搭建：
> - **3DMigoto / XXMI 游戏**：[SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher)
> - **UE4/UE5 Pak 游戏（白银之城 / 异环）**：[Daturaxoxo/Aurora](https://github.com/Daturaxoxo/Aurora/)

1. 前往 [GitHub Releases](https://github.com/yuzhoujun/ModDeck/releases/latest) 下载 **Windows 安装包**（`ModDeck-<version>-win-x64-setup.exe`）或 **免安装便携包**（`ModDeck-<version>-win-x64.zip`）。
2. 运行安装向导或将便携 ZIP 完整解压到可写文件夹（依赖 Windows 内置 Microsoft Edge WebView2 运行库）。
3. 启动 `ModDeck.exe`，前往 **设置 -> 游戏与路径** 点击 **一键自动检测**（同步读取 `XXMI Launcher Config.json`、`%APPDATA%\Aurora\UserData\config.json` 与 Windows 注册表）。
4. 前往 **设置 -> 引擎与环境**，并行查看 **3DMigoto / XXMI**（`d3dx.ini` 规则、`ShaderCache`、`reload_config`）与 **UE Paks / Aurora**（`Everlight` 状态、`csn_rem` / `uid_rem` 附加组件、`Binaries\Win64` 冲突检查）：

   ![引擎与环境检查](docs/screenshots/settings-env.zh.webp)

---

## 2. 核心功能总览

### 1. 多引擎 Mod 库与 Aurora 磁盘级零冲突互通

- **双引擎无损启停**：
  - **XXMI / 3DMigoto**：`DISABLED_` 前缀启停，游戏运行锁定目录时自动降级重命名内部 `.ini`。
  - **UE4/UE5 Paks / Aurora**：仅切换 `.pak` ↔ `.pak.disabled`（不动 `.ucas` / `.utoc`，两端状态实时一致），同时兼容平铺目录 `AuroraMods/<Mod>/`（归入虚拟分类 `_uncategorized` 并支持一键「按角色智能归类」）与 Aurora 分组前缀 `AU GRP - <角色>/`，提供一键「统一目录语言」。
- **双形态游戏独立切换（方式 1）**：同时支持两种引擎的游戏（如《鸣潮》与自定义通用游戏）提供紧凑「Mod 引擎」下拉框，底层通过 `engineProfiles` 按引擎独立记忆路径互不覆盖。
- **三通道正交冲突提醒**：卡片外框提示同分类内高危/警告冲突、右上角圆点提示跨分类碰撞、黄/蓝小键盘角标区分「分类内热键冲突」与「跨分类热键冲突源」，点击角标直达对应筛选后的冲突审计视图。
- **角色头像包（`.zip`）一键导入**：可在 **设置 -> 导入与扫描** 中导入包含 `manifest.json` 的 `.zip` 头像包，也可直接将 ModDeck 头像包拖入主窗口（支持单独拖入或与 Mod 同批混拖）。识别后会单行置顶显示在导入工作台顶部，默认采用非覆盖策略且仅导入已配置游戏；点击「自定义导入」可切换 `原画 / 高清 / 流畅` 档位并按角色勾选覆盖（兼容 `AU GRP - ` 前缀），不修改任何游戏文件。
- **自定义右键菜单与同引擎移动**：禁用 WebView2 默认右键菜单，支持单 Mod 跨分类或同引擎跨游戏安全迁移。

| XXMI / 3DMigoto Mod 库（终末地） | UE Pak / Aurora Mod 库（白银之城） |
| :---: | :---: |
| ![XXMI Mod 库](docs/screenshots/library-xxmi.zh.webp) | ![UE Pak Mod 库](docs/screenshots/library-ue.zh.webp) |

### 2. 智能多游戏导入工作台

- **载荷自动识别**：识别 `.zip` / `.7z` / `.rar` 与拖入文件夹内的 `xxmi`、`ue-pak`、`asi`（拦截并指引正确放置目录）与 `unknown` 类型，支持多编码乱码自动修复与加密压缩包密码弹窗。
- **逐项独立目标切换与套娃剥离**：支持同批混合导入不同游戏的多个 Mod；自动剥离 `MOD\` / `AuroraMods\` 套娃层并保留上层 `mod.json`、`mod.ini`、预览图与说明文档。
- **完整性与防呆校验**：校验 IoStore 三件套缺件、同批目标重名冲突，以及保留 `DISABLED_*` 禁用状态并自动备份旧目录。

### 3. Mod 详情、变体预设与离线 UE5 热键

- **XXMI 单 Mod 变体预设引擎**：基于 `d3dx_user.ini` 中的 `persist` 变量捕获快照，内置出厂 `Default` 基线、`[Present]` 一帧桥接注入、异步 `F10 并保存` 与 `.moddeck-ignore` 规则过滤。
- **离线零注入 UE5 蓝图热键提取与 SPF `mod.ini` 解析**：纯 Rust 只读解析未加密 `.utoc`/`.ucas` Zen Package `FNameMap`（零注入！），精准提取含输入检测 API 的蓝图 `EKeys` 按键；若存在 SPF 声明式 `mod.ini` 则优先作为权威热键来源，同时展示 `mod.json` 元信息与随包 `.txt`/`.md` 文档预览。
- **角色详情页冲突横幅与语义标签**：XXMI 与 UE Pak 角色页均展示可展开的顶部冲突横幅（带直达「冲突审计」按钮），Mod 行右侧显示精准标签（`Hash 重叠` / `资产重叠` / `同名 Pak` / `Chunk 冲突` / `残留 .llc` / `热键冲突` / `功能重叠` / `多 Pak 共存`）。

![UE Pak 角色详情与 Mod 详情侧栏](docs/screenshots/details-ue.zh.webp)

### 4. 跨引擎深度冲突审计（XXMI + UE5 IoStore + 插件重叠）

- **XXMI 审计**：Hash 重叠、重复/互斥 FX 插件（`RabbitFX` / `CrossIBClassifier.ini` / `KatFXMatcap`）、`[ShaderRegex]`、`[ShaderOverride]`、跨 Mod `IniParams`（`x100..x255`）寄存器竞争与 `[Present]` 门控、小索引 `handling = skip`、超大 `.dds`（> 32 MiB）以及分级 `[Key*]` 热键冲突。
- **UE Pak / Aurora 审计**：第一层结构审计（同名 `.pak`、非零 `pakchunk` 碰撞、三件套缺件、残留 `.pak.llc`、同角色多 Pak 共存、`Binaries\Win64` 代理文件冲突）+ 第二层资产重叠（未加密经典 `.pak` 与已启用 UE5 `.utoc` 内 `.uasset`/`.umap` 路径重叠，自动忽略禁用态 `.pak.disabled`）+ **`SPF.asi` / `spf.ini` 与 Aurora 附加组件精确重叠比对** + **通用功能桶重叠启发式检测**（反虚化 / 隐藏 UID / ReShade / OptiScaler）+ **UE 热键冲突审计**（功能目录 `utility` 撞键升级为 `warning` 并标蓝色键盘）。
- **统一作用域与筛选导出**：双引擎统一使用 `intra` / `cross` / `env` 作用域；支持一键直达 `.ini` 源文件、`ShaderCache` 清理（30s TTL 统计缓存）、按筛选导出 TXT 报告及复制脱敏 Markdown 摘要。

![全局冲突审计弹窗](docs/screenshots/conflict-audit.zh.webp)

### 5. 双分池全角色方案与三档启动对齐

- **角色池与功能/UI 池隔离**：按游戏拆分保存 `presets/<gameId>/roster-presets.json`，独立记忆每分类单选/多选模式，支持 `.moddeck-scheme.json` 导出/导入分享。
- **三档快捷启动**：直接启动游戏、快捷启动加载器（`XXMI --nogui --xxmi <CODE>` 或在自动原子同步 Aurora `config.json` 中 `selected_game` 后执行 `Aurora --quick-start`）、或打开加载器界面。

### 6. 游戏内快捷悬浮窗与副窗口

- **全局呼出（`Alt+\`）与隐藏态懒刷新**：`Esc` 逐层关闭、同步主界面「仅显示已配置游戏」过滤；悬浮窗隐藏时不执行后台扫盘，仅置脏标记并在呼出时合并同步。
- **双引擎差异化操作**：XXMI 提供 `F10` 重载与变体预设切换；Aurora 游戏接入 `F9 显隐` / `F10 重载`，副窗口展示离线提取的蓝图 / SPF 热键（点击通过 Win32 `SendInput` 发送）、Mod 元信息及随包文档预览。

![游戏内快捷悬浮窗与副窗口](docs/screenshots/overlay.zh.webp)

### 7. 全链路异步流畅度与离线优先升级

- **异步不卡顿（`v4.0.0`）**：`bootstrap`、`scan_game`、`get_mods`、`get_mod_details_cmd`、`toggle_mod_cmd`、`audit_game_conflicts`、`clear_shader_cache` 全面异步化至 `spawn_blocking` 线程池，配合本地变更抑制双重刷新风暴、350ms 防抖与状态签名门控审计、单次 `.utoc` 复用解析与 30s `ShaderCache` 缓存。
- **离线优先升级（设置 -> 关于）**：默认关闭自动检查；支持 GitHub Releases / Atom / 代理镜像、`接收预发布测试版本` 开关，以及按目标版本区分的 `重装当前最新版 / 重装最新正式版 / 重装最新预发布版`。

---

## 3. UE 引擎能力边界与安全说明

> [!NOTE]
> **非 Pak 原生插件（`.asi` / 代理 `.dll`，如反虚化、`SPF.asi`、`winmm.dll`、ReShade / OptiScaler）**：
> - **不支持自动安装**：ModDeck 仅管理资源 Mod 目录（`Mods` / `AuroraMods`），**绝不向游戏 `Binaries\Win64` 或加载器目录写入可执行二进制文件**。
> - **导入时自动拦截并指引**：拖入或导入含 `.asi` / 代理 `.dll` 的压缩包时，ModDeck 会自动识别并**阻止**解压进 `AuroraMods`，同时给出放置指引（推荐优先开启 Aurora 内置附加组件如 `csn_rem` / `uid_rem`，或手动放置到 `Binaries\Win64` / Aurora Modules）。
> - **仍提供只读环境与冲突检测**：ModDeck 会只读巡检这些插件并在 **引擎与环境** 与 **冲突审计** 中提醒冲突（包括 `SPF.asi` 与 Aurora 附加组件重叠、`Binaries\Win64` 代理文件冲突及通用功能桶重叠）。

> [!NOTE]
> **为何 v4.0.0 不纳入 UE 运行时蓝图变体预设保存 / 还原？**
> - **零注入铁律**：实时读写内存中正在运行的蓝图 UMG 面板状态必须向游戏进程注入 DLL / Hook（如 UE4SS / Lua 桥接），会突破 ModDeck 纯本地无侵入的安全边界。
> - **热键读取 vs 预设保存**：离线热键提取仅需只读解析静态 `.utoc`/`.ucas` Zen `FNameMap` 元数据（零注入）。而实测交互式面板 Mod 时发现，作者多使用各自命名的 Unreal `SaveGame`（`.sav` 槽位）保存开关/材质/形态键状态，目前缺乏跨 Mod 通用标准，因此 `v4.0.0` 聚焦 **离线热键提取 + Aurora `F9`/`F10` + 全角色池方案**。

---

## 4. 内置游戏目录（8 款）

| 游戏 | ID | 默认引擎 | 支持引擎 | 加载器标识 | 验证状态 |
| --- | --- | --- | --- | --- | --- |
| **明日方舟：终末地** | `endfield` | `xxmi` | `xxmi` | `EFMI` | 已深度实机验证 |
| **鸣潮** | `wuthering-waves` | `xxmi` | `xxmi`, `ue-pak` | `WWMI` / UE Pak | 已支持双引擎切换 |
| **绝区零** | `zzz` | `xxmi` | `xxmi` | `ZZMI` | 标准 XXMI 目录就绪 |
| **崩坏：星穹铁道** | `honkai-star-rail` | `xxmi` | `xxmi` | `SRMI` | 标准 XXMI 目录就绪 |
| **原神** | `genshin-impact` | `xxmi` | `xxmi` | `GIMI` | v4.0.0 新增 |
| **崩坏3** | `honkai-impact-3` | `xxmi` | `xxmi` | `HIMI` | v4.0.0 新增 |
| **白银之城** | `silver-palace` | `ue-pak` | `ue-pak` | `Aurora` | 已深度实机验证 |
| **异环** | `neverness-to-everness` | `ue-pak` | `ue-pak` | `Aurora` | 纯 UE Pak / Aurora 就绪 |

自定义通用游戏亦支持在 **3DMigoto / XXMI** 与 **UE Paks** 之间自由切换。

---

## 5. 环境要求与兼容说明

- **操作系统**：Windows 10 / Windows 11 64 位（`x64`）。
- **WebView2**：依赖系统内置 Microsoft Edge WebView2 Runtime。
- **本地优先（Local-First）**：数据保存于 `%APPDATA%\ModDeck\`（受限时回退至程序同级 `ModDeck-data\`），零遥测上传。

---

## 6. 从源码构建与自动化截图

```bash
git clone https://github.com/yuzhoujun/ModDeck.git
cd ModDeck
npm install

npm run typecheck
npm run i18n:check
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:screenshots      # 零侵入 IPC 模拟沙箱 + 无头 Edge 2x WebP 自动截图
npm run package:portable
npm run package:installer
```

详见 [docs/BUILD.zh-CN.md](docs/BUILD.zh-CN.md)。

---

## 7. 更新日志

- 当前更新日志：[CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)（[English](CHANGELOG.md)）
- v1.0.0 ~ v2.5.0（Electron 时期）历史归档：[docs/CHANGELOG_V2_ARCHIVE.md](docs/CHANGELOG_V2_ARCHIVE.md)

---

## 8. 安全性、免责声明与协作规则

- **纯外部文件管理**：ModDeck 仅操作磁盘目录与 `.ini`/`.json` 文本配置，并发送前台扫描码按键，不注入 DLL 也不修改游戏本体。
- **Issues-Only 协作模式**：欢迎通过 [GitHub Issues](https://github.com/yuzhoujun/ModDeck/issues) 反馈 Bug、建议与词库条目；不接收外部代码 PR（详见 [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md)）。
- **开源协议**：基于 **[MIT License](LICENSE)** 开源，由 **yuzhoujun** 发起并维护，开发过程中获 DeepSeek 与 Gemini 协作支持。

---

## 9. 关联仓库与致谢

- **XXMI / 3DMigoto 前置底座**：[SpectrumQT/XXMI-Launcher](https://github.com/SpectrumQT/XXMI-Launcher)
- **UE4/UE5 Pak 前置生态**：[Daturaxoxo/Aurora: Lightweight Mod Manager and Mod Platform for Anime Games.](https://github.com/Daturaxoxo/Aurora) — 面向二次元游戏的轻量级 UE Pak / Everlight 模组加载平台，ModDeck 与其保持磁盘级协议互通（不捆绑二进制）。
- **冲突审计参考**：[BakaMai/EFMI-Conflict-Auditor](https://github.com/BakaMai/EFMI-Conflict-Auditor)
- **白银之城插件参考**：[ssice-a/SPF](https://github.com/ssice-a/SPF)（参考其 `mod.ini` 热键声明格式与 `[Runtime]` 冲突比对，不捆绑二进制）
