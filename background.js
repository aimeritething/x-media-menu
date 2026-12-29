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
  for (const url of urls) {
    const res = await fetch(url).catch(() => null);
    if (res?.ok) return res;
    if (res) status = res.status;
  }
  throw Object.assign(new Error('loadFailed'), { detail: status });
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

// 点菜单时用：原图没准备好就重新试一遍，实在取不到才用页面上的图
const loadImage = (urls) => loadOriginal(urls).catch(async () => (await fetchFirst(urls)).blob());
const loadGif = (url) => prepareOnce(url, () => toGif(url));

async function prepare({ kind, urls }) {
  check(urls);
  if (kind === 'image') await loadOriginal(urls);
  if (kind === 'gif') await loadGif(urls[0]);
}

// ---------- 菜单动作 ----------

async function png({ urls }) {
  const bitmap = await createImageBitmap(await loadImage(urls));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return { dataUrl: await toDataUrl(await canvas.convertToBlob({ type: 'image/png' })) };
}

async function download({ kind, urls, name }) {
  check(urls);
  let url = urls[0];
  let ext = 'mp4';
  if (kind === 'gif') {
    url = await loadGif(url);
    await chrome.runtime.sendMessage({ op: 'keepGif', blobUrl: url });
    ext = 'gif';
  } else if (kind === 'image') {
    const blob = await loadImage(urls);
    url = await toDataUrl(blob);
    ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  }
  await chrome.downloads.download({ url, filename: `${name.replace(/[^\w-]/g, '_')}.${ext}` });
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
