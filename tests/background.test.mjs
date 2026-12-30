import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');

const IMAGE = 'https://pbs.twimg.com/media/abc?format=';
const ORIGINALS = [`${IMAGE}jpg&name=orig`, `${IMAGE}png&name=orig`];
const SHOWN = `${IMAGE}jpg&name=small`;
const urls = [...ORIGINALS, SHOWN];

/** 在假的 Chrome 环境里运行 background.js。respond(url) 返回内容、错误状态码，或返回 null 表示断网。 */
function start(respond) {
  const log = [];
  const saved = [];
  let listener;
  const chrome = {
    runtime: {
      onMessage: { addListener: (fn) => (listener = fn) },
      sendMessage: async (msg) => {
        log.push(msg.op);
        return { ok: true, blobUrl: 'blob:gif' };
      },
    },
    offscreen: { hasDocument: async () => true },
    downloads: {
      download: async ({ url, filename }) => {
        log.push('download');
        saved.push({ url, filename });
      },
    },
  };
  class FileReader {
    async readAsDataURL(blob) {
      this.result = `data:${blob.type},${await blob.text()}`;
      this.onload();
    }
  }
  const fetch = async (url) => {
    log.push(url);
    const body = respond(url);
    if (body === null) throw new TypeError('Failed to fetch');
    const status = typeof body === 'number' ? body : 200;
    return new Response(status === 200 ? body : '', { status, headers: { 'content-type': 'image/jpeg' } });
  };
  vm.runInNewContext(source, { chrome, fetch, FileReader, URL, setTimeout: (fn, ms) => ms < 10_000 && setImmediate(fn) }); // 重试不等待，缓存不过期
  const send = (msg) => new Promise((resolve) => listener(msg, {}, resolve));
  return { send, log, saved };
}

test('准备好的原图直接保存，不再请求', async () => {
  const { send, log, saved } = start(() => 'original');
  await send({ op: 'prepare', kind: 'image', urls });
  await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.deepEqual(log, [ORIGINALS[0], 'download']);
  assert.deepEqual(saved, [{ url: 'data:image/jpeg,original', filename: 'a.jpg' }]);
});

test('准备时原图失败，点下载会重试原图，不会存成缩略图', async () => {
  let down = true;
  const { send, log, saved } = start((url) => (url === SHOWN ? 'small' : down ? null : 'original'));
  const prepared = await send({ op: 'prepare', kind: 'image', urls });
  assert.equal(prepared.ok, false);
  assert.ok(!log.includes(SHOWN));
  down = false;
  await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.equal(saved[0].url, 'data:image/jpeg,original');
});

test('原图暂时出错，会自动重试，最后存的仍是原图', async () => {
  for (const error of [503, 429, null]) {
    let failures = 4; // 两轮，每轮 jpg 和 png 各一次
    const { send, saved } = start((url) => (!url.endsWith('name=orig') ? 'small' : failures-- > 0 ? error : 'original'));
    const res = await send({ op: 'download', kind: 'image', name: 'a', urls });
    assert.equal(res.reduced, false);
    assert.deepEqual(saved.map((s) => s.url), ['data:image/jpeg,original']);
  }
});

test('原图始终取不到，退回最大的压缩版并说明；下次仍先试原图', async () => {
  let down = true;
  const { send, saved } = start((url) => (url.endsWith('name=orig') ? (down ? 503 : 'original') : url));
  const first = await send({ op: 'download', kind: 'image', name: 'a', urls });
  down = false;
  const second = await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.deepEqual([first.reduced, second.reduced], [true, false]);
  assert.deepEqual(saved.map((s) => s.url), [`data:image/jpeg,${IMAGE}jpg&name=4096x4096`, 'data:image/jpeg,original']);
});

test('压缩版从大到小找，最后才用页面上的图', async () => {
  const { send, log } = start((url) => (url === SHOWN ? 'small' : 404));
  await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.deepEqual(log, [
    ...ORIGINALS, // 404 不用重试
    `${IMAGE}jpg&name=4096x4096`,
    `${IMAGE}jpg&name=large`,
    SHOWN,
    'download',
  ]);
});

test('全都取不到时报错，不保存', async () => {
  const { send, saved } = start(() => 503);
  const res = await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.deepEqual({ ...res }, { ok: false, error: 'loadFailed', detail: 503 });
  assert.equal(saved.length, 0);
});

test('下载 GIF 前先通知 offscreen 页面别释放', async () => {
  const { send, log } = start(() => null);
  const gif = { kind: 'gif', urls: ['https://video.twimg.com/tweet_video/abc.mp4'] };
  await send({ op: 'prepare', ...gif });
  assert.deepEqual(log, ['gif']);
  await send({ op: 'download', name: 'a', ...gif });
  assert.deepEqual(log, ['gif', 'keepGif', 'download']);
});
