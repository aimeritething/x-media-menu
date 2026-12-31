# Chrome 商店填表内容

在[开发者后台](https://chrome.google.com/webstore/devconsole)照着填。名称和简短说明来自 `_locales/`，上传后自动带出，不用填。

上传的包：在仓库根目录运行 `node scripts/pack-store.mjs`，得到 `x-media-menu-store-v*.zip`。不要传 GitHub Release 里的那个包。

## 商品详情（Store listing）

| 字段 | 内容 |
|---|---|
| 类别 | Social Media & Networking |
| 默认语言 | English |
| 商店图标 | `icons/128.png` |
| 截图 | `store/screenshot-1-gif.png`、`store/screenshot-2-image.png` |
| 小宣传图（可不传） | `store/promo-440x280.png` |
| 主页网址 | https://github.com/aimeritething/x-media-menu |
| 支持网址 | https://github.com/aimeritething/x-media-menu/issues |
| 成人内容 | 否 |

### 详细说明：English

```text
Save images, GIFs, and videos from X with a right-click.

• Images: copy, download at original size, or copy the link
• GIFs: save as a real .gif file or as MP4
• Videos: save in the highest available quality

X stores GIFs as MP4 files. This extension converts them back to .gif on your own computer, so nothing is uploaded anywhere.

The menu matches X's look, light or dark, and follows your display language: English, Simplified Chinese, Traditional Chinese, Japanese, or Korean. Need the original menu? Hold Shift while right-clicking.

Good to know
• Refresh any open X tabs after installing.
• GIFs are scaled down to 640px on the longest side.
• Live stream replays and images in direct messages aren't supported.

Private by design: no account, no analytics, no ads, no data collection. The code is open source.

Please respect creators' copyright and only save media you have the right to use. This extension is an independent project and is not affiliated with or endorsed by X Corp.
```

### 详细说明：简体中文

```text
在 X 上点右键，就能保存图片、GIF 和视频。

• 图片：复制、下载原图、复制链接
• GIF：存成真正的 .gif 文件，或存成 MP4
• 视频：保存最高清的版本

X 上的 GIF 其实是 MP4。本扩展在你自己的电脑上把它转回 .gif，不会上传到任何地方。

菜单外观和 X 一致，支持深色模式，并跟随 X 的显示语言：英文、简体中文、繁体中文、日文、韩文。想用原来的菜单，按住 Shift 再点右键。

使用须知
• 安装后请刷新已经打开的 X 页面。
• GIF 最长边会缩到 640px。
• 暂不支持直播回放和私信里的图片。

不需要账号，没有统计，没有广告，不收集数据。代码开源。

请尊重原作者的版权，只保存你有权使用的内容。本扩展是独立项目，与 X Corp. 无关，也未获其认可。
```

## 隐私权（Privacy）

**单一用途（Single purpose）**

```text
Adds a right-click menu to images, GIFs, and videos on X (x.com and twitter.com) so the user can download or copy the media they clicked.
```

**downloads 权限**

```text
Saves the image, GIF, or video to the user's computer after they choose a download item in the right-click menu. It is never used without that click.
```

**offscreen 权限**

```text
X serves GIFs as MP4 files. An offscreen document decodes the MP4 and encodes it as a GIF locally, because the service worker has no <video> element and can't create the blob URL needed to save the result.
```

**主机权限（Host permissions）**

```text
pbs.twimg.com and video.twimg.com are X's media servers. The extension fetches the image or video the user right-clicked from them, to download it, copy it, or convert it to GIF. The content scripts run only on x.com and twitter.com, where they detect the clicked media and show the menu. No other sites are accessed.
```

**远程代码（Remote code）**：选「否，我没有使用远程代码」。

**数据使用（Data usage）**：收集的数据类型都不勾，扩展没有把任何数据传给开发者或第三方。下面的合规声明全部勾选。

**隐私政策网址**

```text
https://github.com/aimeritething/x-media-menu/blob/main/PRIVACY.md
```

## 分发（Distribution）

免费，公开，所有地区。

## 给审核员的测试说明（Test instructions）

```text
No account is needed for the extension itself.
1. Open any public post with an image, GIF, or video on x.com, for example from https://x.com/NASA. X may ask you to log in to browse.
2. Right-click an image: a menu with Copy image, Download image, and Copy link appears.
3. Right-click a GIF: Download GIF and Download MP4 are added to X's own menu.
4. Right-click a video: Download video is added to X's own menu.
```
