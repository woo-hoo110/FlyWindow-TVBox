# <img src="app/icon.png" width="52" alt="" align="center"> FlyWindow TVBox · 飞窗

Windows 桌面影视播放器。导入 TVBox 订阅后，可以从海报墙浏览影片、搜索片名、选集和切换线路，也能看直播、打开本地视频或播放网络直链。

**[下载 Windows x64 版本](https://github.com/woo-hoo110/FlyWindow-TVBox/releases/latest)** · [片源兼容性](#片源兼容性) · [快捷键](#快捷键) · [从源码运行](#从源码运行)

飞窗仅提供播放功能。项目不内置片源、订阅地址或影视内容，首次启动由你自行选择文件或导入订阅。

![飞窗首次启动页面](docs/home.png)

## 安装与使用

在仓库的 **Releases** 页面选择最新版本。

| 文件 | 使用方法 |
| --- | --- |
| `FlyWindow-TVBox-版本号-Setup-x64.exe` | 双击安装，在桌面或开始菜单打开「飞窗 TVBox」。升级前先退出旧版。 |
| `FlyWindow-TVBox-x64.zip` | 完整解压后运行 `FlyWindow-TVBox.exe`，保留同目录的运行库和 `resources` 文件夹。 |
| `SHA256SUMS.txt` | 包含 EXE 和 ZIP 的 SHA-256 校验值。可在 PowerShell 运行 `Get-FileHash 文件名` 后核对。 |

两个版本都包含运行环境。安装版默认装到当前用户的 `%LOCALAPPDATA%\Programs\FlyWindow-TVBox` 目录，可从 Windows「设置 → 应用」卸载。

### 第一次播放

1. 点击 **导入片源**，导入自己的 TVBox 配置。打开 **影视点播**，从顶部选择片源，按分类浏览或输入片名搜索。
2. 点击海报查看简介和播放线路。点击 **立即播放** 从第一集开始，也可以直接选择集数。
3. 双击画面进入全屏。离开播放器会暂停，点击 **返回播放器** 回到当前视频。下次启动可从 **播放记录** 继续观看。

### 导入自己的片源

打开 **片源管理**，粘贴 HTTP(S) 订阅地址并点击 **导入**，或点击 **打开配置文件** 选择本地 JSON、M3U 或 TXT 文件。多订阅配置需要再选一个子订阅。

- **点播**　导入后可以看到兼容接口数和跳过的插件列表。切换片源时，可搜索的接口会沿用当前关键词。
- **直播**　在左侧选择「直播」，再选择列表、分组和频道。同名频道有多条可用地址时，可以在播放器下方切换线路。
- **直链播放**　粘贴 MP4、M3U8 等视频地址。频道列表请在「片源管理」导入。
- **本地视频**　点击右上角文件夹按钮打开文件。

只播放本地视频时，可以跳过订阅配置。升级后将继续使用你此前自行导入的配置。

## 片源兼容性

| 类型 | 支持情况 |
| --- | --- |
| TVBox 点播 | 常见 type 0 / 1 苹果 CMS XML、JSON 接口，支持分类、搜索、分页和选集。影片需要提供视频直链。 |
| 直播 | M3U、带 `#genre#` 分组的 TXT、TVBox 配置中的直播列表和相对路径。 |
| 网络和本地视频 | HLS（M3U8）、常见 H.264 MP4、WebM 等。实际解码能力取决于 Electron 内置的 Chromium。 |
| 插件和解析 | 暂不支持 Android JAR / CSP、drpy、Python 爬虫、网盘授权、网页解析、RTSP 或 UDP。 |

**为什么导入后没有点播内容？** 仅包含直播列表或 Android 插件的配置无法用来浏览点播影片。可在「片源管理」查看兼容接口数量和跳过的插件。

**能看见海报却无法播放？** 先在详情页选择其他线路。若仍然失败，回到点播页切换顶部片源并搜索同一片名。海报、目录和视频可能来自不同服务。

## 快捷键

| 播放器操作 | 快捷键 |
| --- | --- |
| 切换全屏 | 双击画面、`F` 或 `F11` |
| 退出全屏 | `Esc` |
| 播放 / 暂停 | 单击画面或空格 |
| 后退 / 前进 10 秒 | `←` / `→` |
| 调节音量 | `↑` / `↓` |
| 静音 / 恢复声音 | `M` |

移动鼠标可以唤出控制栏，调整进度、音量和 0.5× 至 2× 播放速度。多集影片还有下一集按钮。

## 本地数据

订阅配置、最近使用的点播源和最多 40 条播放记录保存在当前 Windows 用户的应用数据目录。记录包含视频地址或本地文件路径。免安装版也会使用本机应用数据目录。导入本地配置时，程序会记录配置所在目录，以便重新打开相对路径引用的列表。

## 从源码运行

开发环境使用 Windows x64、Node.js 24 和 npm。界面使用原生 JavaScript、HTML、CSS 和 Lucide 图标，Electron 提供桌面窗口，HLS.js 负责流媒体播放，JSON5 读取配置，esbuild 打包前端。

```powershell
git clone https://github.com/woo-hoo110/FlyWindow-TVBox.git
Set-Location FlyWindow-TVBox
npm.cmd ci
npm.cmd start
```

首次运行需要下载 Electron。执行以下回归测试需要可交互的 Windows 桌面和已加入 PATH 的 FFmpeg。测试会生成临时视频并使用独立的用户数据目录，检查原生全屏、画面尺寸、键盘控制和离开播放器时的暂停行为。

```powershell
npm.cmd test
```

### 构建发布包

在 Windows x64 上运行以下命令生成免安装目录和 ZIP，输出位于 `dist\`。

```powershell
npm.cmd run package
```

生成安装 EXE 还需要 PowerShell 7 和 NSIS 3。先完成上一步，再运行下面的命令。若 `makensis.exe` 不在 PATH 中，可通过 `-Compiler` 指定完整路径。

```powershell
pwsh -File .\scripts\installer.ps1
```

打包新版本时，用 `npm.cmd version patch --no-git-tag-version` 更新版本号。安装脚本会核对客户端版本并在 `dist\` 生成 `SHA256SUMS.txt`。

### GitHub Packages

Windows 开发者也可通过 GitHub 的 npm 注册表安装 `@woo-hoo110/flywindow-tvbox`。先为当前用户配置 [GitHub Packages 的 npm 身份验证](https://docs.github.com/packages/working-with-a-github-packages-registry/working-with-the-npm-registry)，再在 PowerShell 执行以下命令。首次启动需要下载 Electron。

```powershell
npm.cmd install --global @woo-hoo110/flywindow-tvbox --@woo-hoo110:registry=https://npm.pkg.github.com
flywindow-tvbox.cmd
```

`npm.cmd run package` 同时生成 `dist/github-package`，可在该目录执行 `npm.cmd pack` 生成本地安装包。

## 致谢

感谢 [Electron](https://github.com/electron/electron)、[HLS.js](https://github.com/video-dev/hls.js)、[JSON5](https://github.com/json5/json5)、[Lucide](https://github.com/lucide-icons/lucide)、[esbuild](https://github.com/evanw/esbuild) 和 [Playwright](https://github.com/microsoft/playwright) 项目。飞窗是独立开发的 Windows 客户端，与 TVBox 安卓客户端和第三方片源维护者没有隶属关系。
