# X 图片、GIF、视频保存

[English](README.md) | 简体中文

在 [X](https://x.com) 上右键图片、GIF 或视频，直接下载。图片还可以直接复制。

<img src="docs/menu.png" width="480" alt="在 X 的 GIF 上右键，弹出 Download GIF、Download MP4、Copy Gif Address 三个选项">

## 功能

| 右键对象 | 菜单 |
|---|---|
| 图片 | 复制图片、下载图片（原图）、复制链接 |
| GIF | 在 X 自己的菜单里加上：下载 GIF、下载 MP4 |
| 视频 | 在 X 自己的菜单里加上：下载视频（最高清） |

- X 上的 GIF 其实是 mp4，插件会在本地转成真正的 `.gif`，不经过任何第三方服务器。
- 文字跟随 X 的界面语言：简体中文、繁体中文、英文、日文、韩文，其他语言显示英文。
- 图片和 GIF 在右键时就开始加载，选菜单时通常已经准备好。视频只在点击后才下载。
- 按住 <kbd>Shift</kbd> 再右键，可以打开原来的菜单。

## 安装

1. 到 [Releases](https://github.com/aimeritething/x-media-menu/releases/latest) 页下载 `x-media-menu-v*.zip`，然后解压。
2. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
3. 点「加载已解压的扩展程序」，选择解压出来的 `x-media-menu` 文件夹。
4. 刷新已经打开的 X 页面。

需要 Chrome 116 或更高版本。装好后别移动或删除这个文件夹，Chrome 每次都从这里读取插件。

**更新：** 下载新版 zip，用解压出来的文件夹覆盖旧文件夹，在 `chrome://extensions` 里点插件卡片上的刷新按钮，再刷新 X 页面。

## 已知限制

- 不能复制 GIF 或视频文件：Chrome 不允许插件把它们放进剪贴板。可以先下载，再把文件拖进聊天框。
- 直播回放没有 mp4，不能下载。
- 私信里的图片暂不支持。
- GIF 最长边会缩到 640px，避免文件太大。

## 权限

| 权限 | 用途 |
|---|---|
| `downloads` | 保存文件 |
| `offscreen` | 在后台页面里把 mp4 转成 GIF |
| `pbs.twimg.com`、`video.twimg.com` | 读取 X 的图片和视频 |

插件不收集任何数据，详见[隐私政策](PRIVACY.md#隐私政策)。

## 代码结构

没有依赖，也不需要构建，改完代码刷新插件就能看到效果。

| 文件 | 作用 |
|---|---|
| `content.js` | 识别右键点中的媒体、显示菜单和提示 |
| `page.js` | 在页面环境里读取 X 的 React 数据，找到视频的 mp4 地址 |
| `background.js` | 下载文件，把图片转成 PNG |
| `offscreen.js` | 逐帧解码 mp4，交给编码器 |
| `mp4.js` | 精简 MP4 解析器，把视频整理成 WebCodecs 能解码的数据 |
| `gif.js` | GIF 编码器 |
| `i18n.js` | 菜单和提示的文案 |
| `tests/` | 回归用例，用 `node --test` 运行（Node 22.7 或更高版本） |
| `_locales/` | 插件名称和简介的翻译 |
| `scripts/pack-store.mjs` | 打出上传 Chrome 商店用的 zip |
| `store/` | 商店文案、截图和图标源文件 |

X 改版后如果认不出视频，先看 `page.js` 里的 `findMedia`；如果按钮没加进 X 的菜单，先看 `content.js` 里的 `extendMenu`。

使用时请尊重原作者的版权。本项目与 X Corp. 无关。

## 许可证

[MIT](LICENSE)
