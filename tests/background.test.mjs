import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');

const IMAGE = 'https://pbs.twimg.com/media/abc?format=';
const ORIGINALS = [`${IMAGE}jpg&name=orig`, `${IMAGE}png&name=orig`];
const SHOWN = `${IMAGE}jpg&name=small`;
const urls = [...ORIGINALS, SHOWN];

/** 在假的 Chrome 环境里运行 background.js。respond(url) 返回内容，或返回 null 表示 503。 */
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
    return new Response(body ?? '', { status: body ? 200 : 503, headers: { 'content-type': 'image/jpeg' } });
  };
  vm.runInNewContext(source, { chrome, fetch, FileReader, URL, setTimeout: () => 0 });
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

test('原图始终取不到，才退回页面上的图；下次仍先试原图', async () => {
  let down = true;
  const { send, saved } = start((url) => (url === SHOWN ? 'small' : down ? null : 'original'));
  await send({ op: 'download', kind: 'image', name: 'a', urls });
  down = false;
  await send({ op: 'download', kind: 'image', name: 'a', urls });
  assert.deepEqual(saved.map((s) => s.url), ['data:image/jpeg,small', 'data:image/jpeg,original']);
});

test('下载 GIF 前先通知 offscreen 页面别释放', async () => {
  const { send, log } = start(() => null);
  const gif = { kind: 'gif', urls: ['https://video.twimg.com/tweet_video/abc.mp4'] };
  await send({ op: 'prepare', ...gif });
  assert.deepEqual(log, ['gif']);
  await send({ op: 'download', name: 'a', ...gif });
  assert.deepEqual(log, ['gif', 'keepGif', 'download']);
});
