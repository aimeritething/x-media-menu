import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../page.js', import.meta.url), 'utf8');

const KEY = '/amplify_video_thumb/1/img/abc';
const POSTER = `https://pbs.twimg.com${KEY}.jpg`;
const mp4 = (size) => `https://video.twimg.com/amplify_video/1/vid/avc1/${size}/x.mp4?tag=1`;

/** 在假的页面里运行 page.js，返回它从 React 数据里查到的媒体。 */
function lookup(props) {
  const handlers = {};
  let detail;
  const window = {
    addEventListener: (type, fn) => (handlers[type] = fn),
    dispatchEvent: (e) => (detail = e.detail),
  };
  class CustomEvent {
    constructor(type, init) {
      Object.assign(this, { type }, init);
    }
  }
  vm.runInNewContext(source, { window, CustomEvent, Node: class {}, URL });
  const target = { __reactFiber$test: { memoizedProps: props, return: null } };
  handlers['xmm-lookup']({ target, detail: KEY });
  return JSON.parse(detail);
}

const newX = (variants) => ({ media: { type: 'video', media_url_https: POSTER, video_info: { variants } } });

test('选码率最高的 mp4，忽略 m3u8', () => {
  const variant = (size, bitrate) => ({ url: mp4(size), content_type: 'video/mp4', bitrate });
  const hls = { url: 'https://video.twimg.com/amplify_video/1/pl/x.m3u8', content_type: 'application/x-mpegURL' };
  const media = lookup(newX([variant('640x360', 832_000), hls, variant('1920x1080', 10_368_000), variant('1280x720', 2_176_000)]));
  assert.equal(media.type, 'video');
  assert.equal(media.mp4, mp4('1920x1080'));
});

test('数据里没有码率时，按地址里的尺寸选最大的', () => {
  const sizes = ['320x568', '1080x1920', '720x1280'];
  const media = lookup({ poster: POSTER, contentType: 'media_entity', variants: sizes.map((s) => ({ src: mp4(s), type: 'video/mp4' })) });
  assert.equal(media.mp4, mp4('1080x1920'));
});

test('尺寸相同时选码率高的', () => {
  const variants = [1, 3, 2].map((bitrate) => ({ url: `${mp4('1280x720')}&b=${bitrate}`, content_type: 'video/mp4', bitrate }));
  assert.equal(lookup(newX(variants)).mp4, `${mp4('1280x720')}&b=3`);
});

test('GIF 的地址里没有尺寸、码率为 0，照样能取到', () => {
  const url = 'https://video.twimg.com/tweet_video/abc.mp4';
  assert.equal(lookup(newX([{ url, content_type: 'video/mp4', bitrate: 0 }])).mp4, url);
});

test('图片和没有 mp4 的直播回放，不给出 mp4', () => {
  assert.equal(lookup({ media: { type: 'photo', media_url_https: POSTER } }).mp4, undefined);
  assert.equal(lookup(newX([{ url: 'https://x/a.m3u8', content_type: 'application/x-mpegURL' }])).mp4, undefined);
});
