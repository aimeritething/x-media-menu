const HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com']);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const run = { prepare, png, download }[msg.op];
  if (!run) return;
  run(msg).then(
    (res) => reply({ ok: true, ...res }),
    (err) => reply({ ok: false, error: err.message, detail: err.detail }), // error 是 i18n.js 里的文案键
  );
  return true;
});

// 地址来自网页，只放行 X 的媒体域名
function check(urls) {
  for (const url of urls) {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'https:' || !HOSTS.has(hostname)) throw new Error('loadFailed');
  }
}

// 依次尝试候选地址（原图的格式不一定和页面显示的一致）
async function fetchFirst(urls) {
  check(urls);
  let status;
  let missing = true; // 全是 404 之类的明确答复，重试也没用
  for (const url of urls) {
    const res = await fetch(url).catch(() => null);
    if (res?.ok) return res;
    if (res) status = res.status;
    if (!res || res.status === 429 || res.status >= 500) missing = false;
  }
  throw Object.assign(new Error('loadFailed'), { detail: status, missing });
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// ---------- 右键时就开始准备，点菜单时多半已经好了 ----------

const KEEP_MS = 60_000;
const ready = new Map(); // 地址 → 准备好的结果（Promise）

function prepareOnce(url, make) {
  let result = ready.get(url);
  if (!result) {
    result = make();
    ready.set(url, result);
    const drop = () => ready.get(url) === result && ready.delete(url);
    result.catch(drop); // 失败的不留着，点菜单时会重新试
    setTimeout(drop, KEEP_MS);
  }
  return result;
}

// 只提前取原图，不碰候选里垫底的缩略图：否则网络抖一下，点下载时就会存成小图
const isOriginal = (url) => new URL(url).searchParams.get('name') === 'orig';
const loadOriginal = (urls) =>
  prepareOnce(urls[0], async () => (await fetchFirst(urls.filter(isOriginal))).blob());

const RETRY_MS = [500, 1500];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 点菜单时用：原图取不到就多试几次，还不行才从大到小找压缩版，并用 reduced 告诉页面
async function loadImage(urls) {
  for (let i = 0; ; i++) {
    try {
      return { blob: await loadOriginal(urls), reduced: false };
    } catch (err) {
      if (err.missing || i === RETRY_MS.length) break;
      await wait(RETRY_MS[i]);
    }
  }
  const resized = ['4096x4096', 'large'].map((name) => {
    const url = new URL(urls[0]);
    url.searchParams.set('name', name);
    return url.href;
  });
  const res = await fetchFirst([...resized, ...urls.filter((url) => !isOriginal(url))]);
  return { blob: await res.blob(), reduced: true };
}

const loadGif = (url) => prepareOnce(url, () => toGif(url));

async function prepare({ kind, urls }) {
  check(urls);
  if (kind === 'image') await loadOriginal(urls);
  if (kind === 'gif') await loadGif(urls[0]);
}

// ---------- 菜单动作 ----------

async function png({ urls }) {
  const { blob, reduced } = await loadImage(urls);
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return { dataUrl: await toDataUrl(await canvas.convertToBlob({ type: 'image/png' })), reduced };
}

async function download({ kind, urls, name }) {
  check(urls);
  let url = urls[0];
  let ext = 'mp4';
  let reduced = false;
  if (kind === 'gif') {
    url = await loadGif(url);
    await chrome.runtime.sendMessage({ op: 'keepGif', blobUrl: url });
    ext = 'gif';
  } else if (kind === 'image') {
    const image = await loadImage(urls);
    reduced = image.reduced;
    url = await toDataUrl(image.blob);
    ext = image.blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  }
  await chrome.downloads.download({ url, filename: `${name.replace(/[^\w-]/g, '_')}.${ext}` });
  return { reduced };
}

// ---------- GIF 转换（在 offscreen 页面里做，后台没有 <video>） ----------

let creating;
async function toGif(url) {
  if (!(await chrome.offscreen.hasDocument())) {
    creating ??= chrome.offscreen
      .createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Convert MP4 animations from X to GIF' })
      .finally(() => (creating = null));
    await creating;
  }
  const res = await chrome.runtime.sendMessage({ op: 'gif', url });
  if (!res?.ok) throw Object.assign(new Error(res?.error ?? 'gifFailed'), { detail: res?.detail });
  return res.blobUrl;
}
