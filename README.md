# Image, GIF & Video Saver for X

English | [简体中文](README.zh-CN.md)

Right-click an image, GIF, or video on [X](https://x.com) to download it. Images can be copied too.

<img src="docs/menu.png" width="480" alt="Right-clicking a GIF on X opens a menu with Download GIF, Download MP4, and Copy Gif Address">

## Features

| Right-click on | Menu |
|---|---|
| Image | Copy image, download image (original size), copy link |
| GIF | Adds to X's own menu: download GIF, download MP4 |
| Video | Adds to X's own menu: download video (highest quality) |

- GIFs on X are actually MP4 files. The extension converts them to real `.gif` files on your computer, with no third-party server involved.
- The menu follows your X display language: English, Simplified Chinese, Traditional Chinese, Japanese, or Korean. Other languages fall back to English.
- Images and GIFs start loading as soon as you right-click, so they are usually ready by the time you pick a menu item. Videos only download when you click.
- Hold <kbd>Shift</kbd> while right-clicking to open the original menu.

## Install

1. Download `x-media-menu-v*.zip` from [Releases](https://github.com/aimeritething/x-media-menu/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and select the unzipped `x-media-menu` folder.
4. Refresh any X pages you already have open.

Requires Chrome 116 or later. Don't move or delete the folder after installing: Chrome loads the extension from it every time.

**Update:** download the new zip, replace the old folder with the unzipped one, click the refresh button on the extension's card in `chrome://extensions`, then refresh your X pages.

## Known limitations

- GIF and video files can't be copied, because Chrome doesn't let extensions put them on the clipboard. Download the file and drag it into your chat instead.
- Live stream replays have no MP4, so they can't be downloaded.
- Images in direct messages aren't supported yet.
- GIFs are scaled down to 640px on the longest side to keep files small.

## Permissions

| Permission | Used for |
|---|---|
| `downloads` | Saving files |
| `offscreen` | Converting MP4 to GIF in a background page |
| `pbs.twimg.com`, `video.twimg.com` | Reading images and videos from X |

The extension doesn't collect any data. See the [privacy policy](PRIVACY.md).

## Code structure

There are no dependencies and no build step. Edit the code, reload the extension, and you'll see the change.

| File | Purpose |
|---|---|
| `content.js` | Detects the media under the cursor, shows menus and messages |
| `page.js` | Runs in the page and reads X's React data to find a video's MP4 URL |
| `background.js` | Downloads files and converts images to PNG |
| `offscreen.js` | Decodes the MP4 frame by frame and feeds the encoder |
| `mp4.js` | Minimal MP4 parser that prepares the video for WebCodecs |
| `gif.js` | GIF encoder |
| `i18n.js` | Menu and message text |
| `tests/` | Regression tests, run with `node --test` (Node 22.7 or later) |
| `_locales/` | Translations of the extension's name and description |
| `scripts/pack-store.mjs` | Builds the zip for the Chrome Web Store |
| `store/` | Chrome Web Store text, screenshots, and icon sources |

If X changes its site and videos are no longer recognized, start with `findMedia` in `page.js`. If the buttons no longer appear in X's menu, start with `extendMenu` in `content.js`.

Please respect the copyright of original creators. This project is not affiliated with X Corp.

## License

[MIT](LICENSE)
