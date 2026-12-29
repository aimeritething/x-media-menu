const HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com']);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const run = { png, download }[msg.op];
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
async function fetchFirst(urls, init) {
  check(urls);
  let status;
  for (const url of urls) {
    const res = await fetch(url, init).catch(() => null);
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

async function png({ urls }) {
  const bitmap = await createImageBitmap(await (await fetchFirst(urls)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return { dataUrl: await toDataUrl(await canvas.convertToBlob({ type: 'image/png' })) };
}

async function download({ kind, urls, name }) {
  check(urls);
  let url = urls[0];
  let ext = 'mp4';
  if (kind === 'gif') {
    url = await toGif(url);
    ext = 'gif';
  } else if (kind === 'image') {
    const res = await fetchFirst(urls, { method: 'HEAD' });
    url = res.url;
    ext = (res.headers.get('content-type') ?? '').split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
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
