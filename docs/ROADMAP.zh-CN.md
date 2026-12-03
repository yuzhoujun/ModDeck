# ModDeck 后续路线图与灵感待办（Roadmap & Backlog）

[English (ROADMAP.md)](ROADMAP.md) | [更新日志 (CHANGELOG.zh-CN.md)](../CHANGELOG.zh-CN.md)

本文件作为 `v3.0.0` 之后随代码库长期演进的持久化清单，用来随时记录后续版本计划、小功能灵感、结构优化想法及待排查问题，避免跨开发周期遗忘。公开反馈或社区议题也可配合 [GitHub Issues](https://github.com/yuzhoujun/ModDeck/issues) 追踪。

---

## 已完结里程碑（归档摘要）

### v3.0.0 — Tauri 2 + Rust 架构迁移（2026-11-19 发布）

- 完成由 Electron 到 Tauri 2 + Rust + WebView2 的全功能对等迁移（便携压缩包约 3.5 MB），Electron `v2.5.0` 源码已完整保留于 `legacy/electron` 分支。
- 新增原生多格式解压与编码纠偏、INI 热键类型识别、导入升级目标手选、WebView2 前置检测及英中双语文档体系。

### v3.0.1 — Windows 安装/卸载包与旧版数据规范化（2026-11-19 发布）

- 新增 Windows NSIS 安装/卸载包（`ModDeck-3.0.1-win-x64-setup.exe`），依赖标准注册表（`HKCU\Software\yuzhoujun\ModDeck`）在后续覆盖升级时自动定位安装目录，并在卸载确认页勾选「删除应用数据」时同步清理 `%APPDATA%\ModDeck\` 与 WebView2 数据（未勾选则完整保留）。
- 在应用启动探测与「设置 -> 存储与备份」新增**旧版 Electron v2 遗留残留检测与一键安全清理**（识别 `Cache`、`GPUCache`、`GrShaderCache`、`bin\ModDeckKeyHelper-v2.*`、`mod-presets.json`、v2 旧日志等，不触碰任何预设、封面、配置与 Mod 备份），同时服务安装版与免安装版用户。

### v3.1.0 — 全角色方案分游戏拆分、在线更新与环境规则开关（2026-11-23 发布）

- 将根目录 `roster-presets.json` 自动拆分迁移至 `presets\<gameId>\roster-presets.json`，同时保持旧版 `.moddeck-bundle` 向下兼容与条目合并。
- 上线默认严格离线的四级抗限流在线更新检测（`github-api` -> `github-web` / `releases.atom` -> 镜像代理 Atom / `raw-fallback` -> 区分信道的 `jsDelivr`）与镜像加速；新增不阻断点击的右下角启动/升级成功轻浮窗（支持悬停暂停淡出、托盘防重弹、`不再提醒此版本` 与 `--updated-from`）、恢复 NSIS 向导完成页选择及按语言截取渲染的 Markdown 更新明细。
- 在「设置 -> 环境」新增 `exclude_recursive = DISABLED*` 与 `cache_shaders = 1 / 0` 一键开关、分拆 ModDeck 自身忽略目录卡片（`EFMI-MCP`、`_*`、`.*` 及自定义），并修复 NSIS 安装包语言目录打包（`#4`）与零变量 Mod 串读 `d3dx_user.ini` 绕过默认预设重复校验的问题（`#5`）。

### v3.2.0 — 冲突审计升级、三通道正交提醒、独立单/多选与全局暗色浮层（当前正式版，2026-12-03 发布）

- **导入链路与备份直达体验（`#6`、`#7`、`#9`）**：新增浏览器 `webkitGetAsEntry` 文件夹拖入导入与选择器多选目录；统一去除大小写 `DISABLED_` 前缀的同名 Mod 冲突校验并在覆盖已禁用 Mod 时保留禁用状态；新增同批重名目标防覆盖校验及「设置 -> 存储与备份」备份目录快捷打开入口。
- **主界面三通道正交提醒与启动拦截（`#8`）**：将角色卡外框（同分类内渲染/FX 冲突）、右上角圆点（跨分类渲染/寄存器冲突，仅高危脉冲呼吸）与小键盘微标（快捷键冲突且精准溯源未门控分类）拆分为正交三通道，支持点击角标直达审计筛选、主库「仅看有冲突」筛选、`.ini` 源文件一键打开以及启动前渲染冲突拦截弹窗。
- **INI 静态深度诊断与分类独立单/多选（`#10`）**：上线合并降噪的 `IniParams`（`x100..x255`）竞争与 `[Present]` 门控审计、小索引 `handling = skip` 与终末地 EFMI 专项提醒、超大 `.dds`（`> 32 MiB`）提示、按筛选结果导出 TXT / 复制脱敏 Markdown 诊断摘要；支持按分类在 `characters.json` 中独立保存单/多选模式并在主界面与快捷浮窗双向同步。
- **全局 `<GlobalTooltip />`、逐游戏 `d3dx.ini` 识别与更新器增强**：全软件三窗口接入顶层暗色玻璃悬停接管消除白底及双重提示框；自动读取各游戏 `d3dx.ini` 重载键并在「设置 -> 环境」集中管理 `settings_auto_save_interval`（含「同步全部游戏」与可点击 `Root:` 胶囊）；新增「接收预发布版本」版本池严格联动开关、同版本重装及 `releases.atom` 兜底更新说明解析。

---

## 长期灵感池与待查记录（Ideas & Bug Scratchpad）

> 今后随时想到的细小功能优化、边界体验问题或待修 Bug 可直接按条目追加在下方，方便下次集中迭代时逐一核销。

### 核心引擎与游戏实机适配

- **复杂 `[CommandList]` 与连续滑条变量支持**：调研针对非离散整型/浮点连续滑条及多变量条件钳制脚本的轻量 AST 解析。
- **非终末地游戏实机适配验证**：汇总鸣潮（WWMI）、崩铁（SRMI）、绝区零（ZZMI）、异环（NEMI）在社区玩家实机环境下的兼容反馈。
- **纯 Rust DDS 预览按需评估**：仅在未来确需支持直接将 `.dds` 转为缩略图或解析贴图尺寸/BC 格式时，再评估引入 `ddsfile` + `image_dds`（当前保持轻量）。
- **词典与封面离线维护流程参考**：维护 `roster.json` 与社区封面库时，可结合 `EndfieldStudio` 等外部解包/分类工具在开发侧提取新角色中英文名与立绘底图（不进客户端代码）。

### 零碎想法与待修细节

- *(后续有任何小想法或待修问题可直接追加在此处)*
