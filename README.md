# 未知伤亡启动器 0.1.0 测试版

作者 [朱翎](https://github.com/YIRT66)　·　[下载 Windows 客户端](https://github.com/YIRT66/casualties-unknown-launcher/releases)

Windows x64 社区启动器，使用 Rust、Tauri 2、WebView2 和 React。游戏本体、个人密钥和玩家存档不随客户端分发。

## 快速开始

- 解压整个文件夹，双击「未知伤亡启动器.exe」。请保留 WebView2Loader.dll 和运营者提供的 server.txt。运行需要 Microsoft Edge WebView2 Runtime。
- 首次打开会扫描 Steam 正式版、试玩版和之前添加的游戏。游戏文件齐全时即使有 Steam 待更新补丁也显示「启动游戏」。Steam 会自行处理更新。
- 首页下拉框切换版本，右侧文件夹打开游戏目录。点击「版本设置」管理对应版本的模组、存档和启动方式。
- 开发者可在项目根目录运行「启动开发版.cmd」。开发客户端连接本机 Vite，支持热更新。开发版与独立版使用不同的 WebView 来源，界面和媒体偏好各自保存。Windows 账户下的游戏目录及 N 网凭据由两版共用。

## 版本下载与启动

「版本下载」可以发起 Steam 安装、添加现有目录、导入独立 ZIP 或从 HTTPS 下载游戏包。已设置分发服务器时，还会列出管理员发布的独立版本。每个下载版本使用新目录。根目录或其一级子目录需要包含 CasualtiesUnknown.exe、UnityPlayer.dll 和 CasualtiesUnknown_Data。

历史构建支持 [Steam 正式版清单](https://steamdb.info/depot/4576491/manifests/) 和 [试玩版清单](https://steamdb.info/depot/4576511/manifests/)。在「历史版本」选择日期，点击「复制命令并打开」，在 Steam 控制台粘贴并回车。等待下载完成，展开「如何安装历史构建？」并选择检测导入。启动器会将 Steam 下载目录复制到你选择的新目录，请先核对所下载的清单编号。Steam 的下载资格和旧文件可用性取决于对应账号和分支。

作者的 [itch.io 独立试玩版](https://orsonik.itch.io/scav-prototype) 也可通过 ZIP 导入。请只使用有权访问和安装的游戏版本。

在「版本设置 → 启动选项」选择独立冷启动，可不预先调用 Steam，直接启动本地 EXE。游戏自身仍可能要求 Steam 授权或联网。可以单独设置启动后最小化、附加参数、窗口模式、分辨率和图形接口。

## 模组与整合包

- 「模组中心 → Nexus Mods → 作者直下」列出已核对的作者发行版，即使 N 网目录无法加载也能使用。支持 [Casualties Together 正式版 5.5.9](https://github.com/creaturefeaturelarry/casualties-together/releases/tag/v5.5.9)、[试玩版 5.4.1](https://github.com/creaturefeaturelarry/casualties-together/releases/tag/v5.5.0) 和 [Player Sprite Replacer 2.3.0](https://github.com/dogederp/CasultiesUnknown_Player-sprite-replacer)。作者包的压缩方式与 N 网文件可能不同，使用作者包自己的 SHA-256 校验值。「仅下载」保存到系统下载目录，不改动游戏。安装前核对选中的游戏版本和加载器。已有联机组件时请先备份，启动器不会自动替换旧版。

- 「模组中心」默认使用 [Nexus Mods 未知伤亡专区](https://www.nexusmods.com/games/scavprototype/mods)。可搜索、排序、收藏、翻页。点开模组查看作者介绍、图片、文件、依赖和推荐数。第三方图片和公开评论能否读取受源站限制。验证受限时请从评论页打开官方原页。推荐前会要求使用玩家自己的 N 网账号并确认。
- 「服务器直下」仅显示分发服务器已入库的模组，无需玩家配置密钥。N 网同一文件也会优先显示服务器下载。其他文件可由玩家使用自己的直下权限或在原页下载后导入。个人凭据通过 Windows DPAPI 保存在本机当前用户下，在「设置 → Nexus Mods」可更换或删除。
- Thunderstore 提供依赖解析、下载和 BepInExPack 安装。已有 CML 时不会自动替换加载器。请先核对依赖和游戏版本，仅安装可信模组。
- 「版本设置 → 加载器与整合包」支持从已连接服务器或本地发行 ZIP 安装 CML，或从 Thunderstore 安装 BepInEx。CML 安装会执行发行包内的 CasualtiesLoader.Tools.exe，请只选可信来源。已有加载器的版本禁止叠加安装。若需更换，请使用独立安装目录或先通过对应工具卸载原有加载器。
- 「模组设置」支持启停、导入 ZIP 或 DLL、搜索、查看清单和作者说明。CML 使用 Mods，BepInEx 使用 BepInEx/plugins。停用后文件移至当前版本的 .cu-disabled，恢复时移回。列表反映文件状态，模组内部依赖和加载结果请核对游戏日志。
- 点击本地模组名称，查看详情和配置。CFG、INI 可分项编辑或编辑原文，JSON 保存前会校验格式。支持 UTF-8 文本。匹配依赖文件名，请核对实际路径。保存前生成同目录 .cu-bak 备份。游戏运行中或原文件在编辑期间变化时会停止保存。
- 整合包导出已启用模组和 cu-pack.json，另可选加载器配置。内置配置、用户编写的脚本和私人信息可能存在于模组目录内部，分享前请自行检查，确认获得分发许可。导入需要相同加载器，遇到重名模组会中止，不覆盖已有配置。

## 角色皮肤

在「版本设置 → 角色皮肤」选择插件。多角色换肤可预览 Expie、Milky、Dune 的默认和自定义槽位，设置联机共享、缓存与备份数。联机换肤对应 [Multiplayer Sprite Replacer](https://www.nexusmods.com/scavprototype/mods/74)，依赖 Krokosha 联机模组，可设置 st0 到 st9 快捷键和自动刷新。此插件需要服务器收录或玩家账号具备下载权限。若使用内置换肤的联机版本，请先确认兼容性，避免重复安装。

导入 ZIP 或 .casutogether.zip 时只读取 Head、Body、WoundView 目录中的 PNG。替换前会将已有槽位留在游戏目录下的 .cu-skin-backups。选用多角色槽位后点击「应用并保存」，联机换肤使用对应快捷键。保存配置不会自动安装插件。请在退出游戏后操作。

## 存档管理

在「版本设置 → 存档管理」查看本机单机 .sv、联机槽位和最近 250 份伤亡报告。启动器按 current.json 选择联机当前进度，并解析 GZIP JSON 中可识别的角色、生存和物品统计。不同版本可能缺少部分字段。

备份会保存整个槽位，包括玩家和历史进度。导出副本可存放在独立磁盘。移至备份库会让该槽位暂时从游戏中消失，可恢复到原位。恢复前程序会先保留当前同名槽位。操作前请退出游戏。游戏数据目录为 %USERPROFILE%\AppData\LocalLow\Orsoniks\CasualtiesUnknown，备份库位于其下的 .cu-snapshots。正式版和试玩版可能共用此目录，建议另外保留一份导出副本。

## 个性化与插件

右上角的太阳或月亮按钮可切换黑白主题。开启动画时主题从窗口中心扩散，系统减少动态效果时直接切换。在「设置 → 外观与动画」选择全局背景，可单独关闭内页背景。启动、安装和恢复等确认使用客户端内的对话框，按 Esc 可以取消。

「设置」可更换本地背景、图片焦点、填充方式、暗度、模糊、面板透明度、主题色、动画、飘尘、状态栏及标题标志。背景音乐支持本机文件、音量、循环、自动播放与游戏启动时暂停。移除媒体不会删除源文件。偏好管理可导入、导出或重置全局界面偏好，不会导出密钥和插件。

「启动器插件」可从示例新建，编写 JavaScript，单独设置 JSON 参数，试运行后保存并启用。插件运行在独立 QuickJS 环境，只收到当前版本信息，不提供文件、网络、Tauri 或凭据接口。每个插件可返回一个首页组件。点击组件可打开版本设置、存档、模组中心、设置或版本下载。

示例脚本如下。

~~~js
const active = ctx.mods.filter(mod => mod.enabled).length
return {
  title: ctx.hour < 12 ? '早上好' : '准备下潜',
  text: ctx.name + ' · 已启用 ' + active + ' 个模组',
  target: 'saves',
  accent: '#a7d9ff'
}
~~~

输入包括 ctx.name、ctx.build、ctx.loader、ctx.installed、ctx.mods、ctx.hour、ctx.settings。目标 target 支持 profile、saves、mods、settings、versions。插件单次执行有 4 MB 内存及时间限制。可以在列表中启停、编辑、导出为 JSON 或删除。启动器插件与游戏内模组相互独立。

## 故障诊断

从启动器启动游戏时，客户端会跟踪该版本的游戏进程，保留最近 8 次启动结果。Steam 启动后最多等待 120 秒匹配游戏路径，没取得退出码会单独标记。启动失败和非零退出可直接打开「查看报告」。关闭启动器后无法持续跟踪进程，仍可手动查看日志。

在「版本设置 → 故障诊断」查看日志线索或导出 ZIP。诊断读取 Player.log、Player-prev.log、CML 日志、BepInEx 日志和可用的 error.log，每份最多读取末尾 256 KB，保留最近 1400 行。Unity 日志可能由多个版本共用，脚本报错不一定是闪退原因。日志片段和模组清单可单独关闭。报告只保存在你选择的本地路径，隐藏常见敏感字段，分享前仍请检查内容。

## 分发与更新

运营者使用单独的 CU-Server-Windows-x64.zip。双击 setup.cmd 填一次公网地址，发出生成的 players-*.zip，再启动 start.cmd。部署细节见服务器包里的「部署说明.md」。没有服务器地址时本机功能仍可使用。

启动器从 GitHub Releases 检查更新，资源服务器只负责游戏版本、加载器及模组。可在「设置 → 服务器与更新」关闭自动检查或手动检查。测试版可接收公开预发布版本。提示更新后，可下载并校验 GitHub 提供的 SHA-256。选择保存位置，解压到新目录并复制原来的 server.txt。不会在后台替换正在运行的程序。

发布时将公开仓库的 owner/repo 写入源码根目录 github.txt 后再构建。发行标签用 v0.1.0 这样的版本号，上传 CU-Launcher-Windows-x64.zip 或 未知伤亡启动器-Windows-x64.zip。检测范围是最近 30 个公开发行版，未发布时不提示更新。

## 源码与构建

准备 Node.js 22、Rust 和 Windows C++ 构建工具。标准环境可运行 npm ci、npm run desktop 和 npm run release。本机 GNU 环境用 tools/build-local.ps1 编译两种客户端。打包工具 tools/package-win.ps1 使用本机的 CML 发行包和已签名的 Node.js 运行时。

~~~powershell
npm run build
node tools/check-pages.mjs
cargo test --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml -- --include-ignored --nocapture
~~~

最后一条包含在线接口、临时目录模组安装、只读本机扫描和本机账号验证。联调测试使用 CU_TEST_FEED 指向临时服务生成的 server.txt。

游戏图标、英文标志和背景横幅来自本机游戏及 [Steam 游戏库](https://store.steampowered.com/app/4576490/Casualties_Unknown/)，权利归各自所有者。本启动器是独立社区项目。
