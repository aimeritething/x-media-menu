(() => {
  const MEDIA_PATH = /^\/(media|card_img|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//;
  const STATUS_PATH = /^\/([^/]+)\/status\/(\d+)(?:\/(?:photo|video)\/(\d+))?/;
  const DOWNLOAD = { image: 'downloadImage', gif: 'downloadGif', video: 'downloadVideo' };
  const t = xmmText;

  // ---------- 识别右键点中的媒体 ----------

  function mediaKey(el) {
    try {
      const url = new URL(el.tagName === 'VIDEO' ? el.poster : el.currentSrc || el.src);
      if (url.hostname !== 'pbs.twimg.com' || !MEDIA_PATH.test(url.pathname)) return null;
      return url.pathname.replace(/(\.\w+)?(:\w+)?$/, '');
    } catch {
      return null;
    }
  }

  // X 的图片是 pointer-events: none，上面还盖着链接或播放按钮，所以按坐标找。
  function findMedia(target, x, y) {
    for (let el = target; el && el !== document.body; el = el.parentElement) {
      const candidates = el.matches('video, img') ? [el] : [...el.querySelectorAll('video, img')];
      const hits = candidates.filter((m) => {
        const r = m.getBoundingClientRect();
        return x >= r.left && x < r.right && y >= r.top && y < r.bottom && mediaKey(m);
      });
      if (hits.length) return hits.find((m) => m.tagName === 'VIDEO') ?? hits.at(-1);
      // 不越过推文、弹窗和悬浮层，免得点到浮层时误中它下面的图
      if (el.matches('article, [role="article"], [role="dialog"]')) return null;
      if (/fixed|sticky/.test(getComputedStyle(el).position)) return null;
    }
    return null;
  }

  function lookup(el, key) {
    let result = null;
    const onResult = (e) => (result = JSON.parse(e.detail));
    window.addEventListener('xmm-result', onResult, { once: true });
    el.dispatchEvent(new CustomEvent('xmm-lookup', { bubbles: true, detail: key }));
    window.removeEventListener('xmm-result', onResult);
    return result;
  }

  function fileName(el, key) {
    let match = el.closest('[role="dialog"]') && location.pathname.match(STATUS_PATH);
    for (let p = el.parentElement; p && !match; p = p.parentElement) {
      const paths = [...p.querySelectorAll('a[href*="/status/"]')].map((a) => a.pathname.match(STATUS_PATH)).filter(Boolean);
      match = paths.find((m) => m[3]) ?? paths[0];
      if (p.matches('article, [role="article"]')) break;
    }
    match ??= location.pathname.match(STATUS_PATH);
    if (!match) return key.split('/').pop();
    return [match[1], match[2], match[3]].filter(Boolean).join('_');
  }

  function describe(el) {
    const key = mediaKey(el);
    const name = fileName(el, key);
    if (key.startsWith('/tweet_video_thumb/')) {
      return { kind: 'gif', name, urls: [`https://video.twimg.com/tweet_video/${key.split('/').pop()}.mp4`] };
    }

    const info = lookup(el, key);
    if (info?.mp4) return { kind: info.type === 'animated_gif' ? 'gif' : 'video', name, urls: [info.mp4] };
    if (el.tagName === 'VIDEO' || /_video_thumb\//.test(key)) return null;

    const src = el.currentSrc || el.src;
    const original = info?.url?.match(/\.(\w+)$/)?.[1];
    const shown = new URL(src).searchParams.get('format') ?? 'jpg';
    // webp 只是缩略图格式，原图只有上传时的 jpg / png
    const formats = [...new Set([original, shown === 'webp' ? null : shown, 'jpg', 'png'].filter(Boolean))];
    return {
      kind: 'image',
      name,
      urls: [...formats.map((f) => `https://pbs.twimg.com${key}?format=${f}&name=orig`), src],
    };
  }

  // ---------- 界面 ----------

  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .menu, .toast {
        position: fixed; z-index: 2147483647; box-sizing: border-box;
        font: 700 15px/20px TwitterChirp, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      .menu {
        min-width: 156px; overflow: hidden; border-radius: 12px;
        background: #fff; color: #0f1419;
        box-shadow: 0 0 15px rgb(101 119 134 / .2), 0 0 3px 1px rgb(101 119 134 / .15);
      }
      .menu.dark {
        background: #000; color: #e7e9ea;
        box-shadow: 0 0 15px rgb(255 255 255 / .2), 0 0 3px 1px rgb(255 255 255 / .15);
      }
      button {
        display: block; width: 100%; padding: 12px 16px; border: 0;
        background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; transition: background-color .2s;
      }
      button:hover, button:focus-visible { background: color-mix(in srgb, currentColor 3%, transparent); outline: none; }
      .toast {
        left: 50%; bottom: 32px; transform: translateX(-50%); max-width: min(480px, calc(100vw - 32px));
        padding: 12px 16px; border-radius: 8px; background: #1d9bf0; color: #fff; font-weight: 500;
      }
      .toast.error { background: #f4212e; }
      [hidden] { display: none; }
    </style>
    <div class="menu" role="menu" hidden></div>
    <div class="toast" role="status" hidden></div>`;
  const menu = root.querySelector('.menu');
  const toastEl = root.querySelector('.toast');
  let toastTimer;

  // 全屏播放时只有全屏元素内部可见
  const mount = () => (document.fullscreenElement ?? document.documentElement).append(host);

  function toast(text, { error = false, sticky = false } = {}) {
    mount();
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.classList.toggle('error', error);
    toastEl.hidden = false;
    if (!sticky) toastTimer = setTimeout(() => (toastEl.hidden = true), error ? 5000 : 3000);
  }

  function isDark() {
    const [r, g, b, a = 1] = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
    return a > 0 && r + g + b < 384;
  }

  const closeMenu = () => (menu.hidden = true);

  function downloadItems(media) {
    const items = [[t(DOWNLOAD[media.kind]), () => download(media, media.kind)]];
    if (media.kind === 'gif') items.push([t('downloadMp4'), () => download(media, 'video')]);
    return items;
  }

  const run = (action) => action().catch((err) => toast(err.message || t('failed'), { error: true }));

  function openMenu(x, y, media) {
    const items = [...downloadItems(media), [t('copyLink'), () => copyLink(media)]];
    if (media.kind === 'image') items.unshift([t('copyImage'), () => copyImage(media)]);

    menu.replaceChildren(
      ...items.map(([text, action]) => {
        const button = document.createElement('button');
        button.setAttribute('role', 'menuitem');
        button.textContent = text;
        button.addEventListener('click', () => {
          closeMenu();
          run(action);
        });
        return button;
      }),
    );
    menu.classList.toggle('dark', isDark());
    mount();
    menu.hidden = false;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
  }

  // ---------- 把按钮加进 X 自己的小菜单（GIF 和视频） ----------

  const DOWNLOAD_ICON =
    'M12 16l-5.7-5.7 1.41-1.42 3.29 3.3V2.6h2v9.58l3.3-3.3 1.41 1.42L12 16zm9-1v3.5c0 1.38-1.12 2.5-2.5 2.5h-13C4.12 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h13c.28 0 .5-.22.5-.5V15h2z';
  let stopWatching = () => {};

  // 复制 X 的菜单项再换掉文字和图标，外观自动跟随 X
  function cloneItem(template, text, onClick) {
    const item = template.cloneNode(true);
    for (const el of [item, ...item.querySelectorAll('[id]')]) el.removeAttribute('id');
    item.removeAttribute('data-highlighted');
    item.dataset.xmm = '';
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    let label = text;
    while (walker.nextNode()) {
      if (!walker.currentNode.data.trim()) continue;
      walker.currentNode.data = label;
      label = '';
    }
    const paths = item.querySelectorAll('svg path');
    paths.forEach((p, i) => (i ? p.remove() : p.setAttribute('d', DOWNLOAD_ICON)));

    // X 的悬停效果由它自己的脚本控制，克隆不过来：新版用它的颜色变量，旧版用文字色的 3%（与 X 一致）
    const textEl = [...template.querySelectorAll('*')].findLast((el) => el.textContent.trim()) ?? template;
    const hoverColor = template.className.includes('--x-hover-subtle')
      ? 'var(--x-hover-subtle)'
      : `color-mix(in srgb, ${getComputedStyle(textEl).color} 3%, transparent)`;
    const highlight = (on) => {
      item.style.backgroundColor = on ? hoverColor : 'transparent';
    };
    highlight(false);
    item.style.cursor = 'pointer';
    item.style.transition = 'background-color 0.2s';
    item.style.outline = 'none';
    item.addEventListener('pointerenter', () => highlight(true));
    // 菜单一打开 X 就会聚焦第一项，只有用键盘选中时才高亮
    item.addEventListener('focus', () => highlight(item.matches(':focus-visible')));
    for (const type of ['pointerleave', 'blur']) item.addEventListener(type, () => highlight(false));
    item.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      item.click();
    });
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick(e.detail > 0); // 键盘触发的 click，detail 为 0
    });
    return item;
  }

  // 菜单关闭后 X 把焦点还给播放器，浏览器以为用户在用键盘，会画出一圈蓝框。
  // 只藏描边、不移走焦点：大图弹窗要靠焦点才能响应 Esc。
  function hideFocusRing() {
    const el = document.activeElement;
    if (!el || el === document.body) return;
    el.style.outline = 'none';
    el.addEventListener('blur', () => (el.style.outline = ''), { once: true });
  }

  function extendMenu(xMenu, media) {
    const template = xMenu.querySelector('[role="menuitem"]:not([data-xmm])');
    if (!template) return false;
    if (xMenu.querySelector('[data-xmm]')) return true;
    // 旧版 X 在松开 Esc 时关菜单，新版在按下时关。先试松开，没关掉再试按下，避免连外层弹窗一起关掉
    const pressEscape = (type) => xMenu.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    const close = (byMouse) => {
      pressEscape('keyup');
      setTimeout(() => xMenu.isConnected && pressEscape('keydown'));
      if (byMouse) setTimeout(hideFocusRing, 100);
    };
    // 放在前面：X 重新渲染时会把自己的菜单项挪到末尾，这样顺序始终一致
    template.before(
      ...downloadItems(media).map(([text, action]) =>
        cloneItem(template, text, (byMouse) => {
          close(byMouse);
          run(action);
        }),
      ),
    );
    requestAnimationFrame(() => {
      const overflow = xMenu.getBoundingClientRect().bottom - (innerHeight - 8);
      if (overflow > 0) xMenu.style.translate = `0 ${-overflow}px`;
    });
    return true;
  }

  // X 的菜单在右键之后才渲染出来。等不到就用插件自己的菜单，保证总有下载入口。
  function extendWhenOpen(x, y, media) {
    document.querySelectorAll('[data-xmm]').forEach((el) => el.remove());
    let extended = false;
    const scan = () => {
      for (const el of document.querySelectorAll('[role="menu"]')) extended = extendMenu(el, media) || extended;
    };
    const observer = new MutationObserver(scan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    const timer = setTimeout(() => {
      observer.disconnect();
      if (!extended) openMenu(x, y, media);
    }, 300);
    stopWatching = () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }

  // ---------- 动作 ----------

  async function send(message) {
    // 插件更新或重新加载后，旧页面里的脚本会失去连接
    if (!chrome.runtime?.id) throw new Error(t('reload'));
    const res = await chrome.runtime.sendMessage(message);
    if (!res?.ok) throw new Error((t(res?.error) ?? t('failed')) + (res?.detail ? ` (${res.detail})` : ''));
    return res;
  }

  // 菜单一弹出就让后台先取图、转 GIF，把等待藏在用户选菜单的时间里。
  // 视频太大，不提前下载。失败也不提示，点菜单时会重新试。
  function prepare({ kind, urls }) {
    if (kind !== 'video') send({ op: 'prepare', kind, urls }).catch(() => {});
  }

  async function copyImage(media) {
    toast(t('copying'), { sticky: true });
    const res = send({ op: 'png', urls: media.urls });
    const png = res.then(({ dataUrl }) => toBlob(dataUrl));
    const write = navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    // 先等 png：剪贴板 API 只会报一个笼统的失败，真正的原因在这里
    write.catch(() => {});
    await png;
    await write;
    toast(t((await res).reduced ? 'copiedReduced' : 'imageCopied'));
  }

  async function copyLink(media) {
    await navigator.clipboard.writeText(media.urls[0]);
    toast(t('linkCopied'));
  }

  async function download(media, as) {
    toast(as === 'gif' ? t('converting') : t('downloading'), { sticky: true });
    const { reduced } = await send({ op: 'download', ...media, kind: as });
    toast(t(reduced ? 'downloadReduced' : 'downloadStarted'));
  }

  function toBlob(dataUrl) {
    const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: 'image/png' });
  }

  // ---------- 事件 ----------

  let passedToX = null;
  window.addEventListener(
    'contextmenu',
    (e) => {
      closeMenu();
      stopWatching();
      if (e.shiftKey || !(e.target instanceof Element)) return; // Shift + 右键：保留原来的菜单
      const el = findMedia(e.target, e.clientX, e.clientY);
      const media = el && describe(el);
      if (!media) return;
      prepare(media);
      if (media.kind !== 'image') {
        passedToX = e; // 放行给 X，让它打开自己的菜单
        extendWhenOpen(e.clientX, e.clientY, media);
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      openMenu(e.clientX, e.clientY, media);
    },
    true,
  );
  // X 处理完之后，再确保 Chrome 的原生菜单不会叠上来
  window.addEventListener('contextmenu', (e) => e === passedToX && e.preventDefault());
  window.addEventListener('pointerdown', (e) => !e.composedPath().includes(host) && closeMenu(), true);
  window.addEventListener('scroll', closeMenu, { capture: true, passive: true });
  window.addEventListener('blur', closeMenu);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || menu.hidden) return;
      e.stopImmediatePropagation();
      closeMenu();
    },
    true,
  );
  // 全屏时菜单挂在播放器里，别让点击冒泡成“播放/暂停”
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
})();
