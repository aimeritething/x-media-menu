// 运行在页面自己的环境里：视频的 mp4 地址只存在于 React 数据中（<video> 上是 blob:），
// 所以右键时从该元素往上找，返回封面地址匹配的那条媒体数据。
(() => {
  const SKIP = new Set(['_owner', '__fragmentOwner', '__fragments', 'return', 'child', 'sibling', 'alternate', 'stateNode']);
  const MAX_FIBERS = 60;
  const MAX_DEPTH = 9;
  const MAX_OBJECTS = 60000;

  const toKey = (url) => {
    try {
      return new URL(url).pathname.replace(/(\.\w+)?(:\w+)?$/, '');
    } catch {
      return null;
    }
  };

  // 画面最大的 mp4，一样大时取码率高的。旧版 X 的数据可能没有码率，但地址里总有尺寸：/vid/avc1/1280x720/
  function bestMp4(variants) {
    const mp4s = variants
      .map((v) => ({ url: v.url ?? v.src, type: v.content_type ?? v.type, bitrate: v.bitrate ?? 0 }))
      .filter((v) => v.type === 'video/mp4' && v.url)
      .map((v) => {
        const [, w, h] = v.url.match(/\/(\d+)x(\d+)\//) ?? [0, 0, 0];
        return { ...v, pixels: w * h };
      });
    return mp4s.sort((a, b) => b.pixels - a.pixels || b.bitrate - a.bitrate)[0]?.url;
  }

  function fiberOf(el) {
    for (; el; el = el.parentElement) {
      const name = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
      if (name) return el[name];
    }
    return null;
  }

  function findMedia(el, key) {
    const seen = new WeakSet();
    let budget = MAX_OBJECTS;
    let photo = null;

    const walk = (obj, depth) => {
      if (!obj || typeof obj !== 'object' || depth > MAX_DEPTH || seen.has(obj) || budget-- <= 0) return null;
      if (obj instanceof Node || obj === window) return null;
      seen.add(obj);
      // 新版 X：接口原样的媒体数据
      if (typeof obj.media_url_https === 'string' && toKey(obj.media_url_https) === key) {
        const media = { type: obj.type, url: obj.media_url_https, variants: obj.video_info?.variants };
        if (media.variants) return media;
        photo ??= media;
      }
      // 旧版 X：播放器配置
      if (typeof obj.poster === 'string' && Array.isArray(obj.variants) && toKey(obj.poster) === key) {
        return { type: obj.contentType === 'gif' ? 'animated_gif' : 'video', url: obj.poster, variants: obj.variants };
      }
      for (const k of Object.keys(obj)) {
        if (SKIP.has(k)) continue;
        const found = walk(obj[k], depth + 1);
        if (found) return found;
      }
      return null;
    };

    let fiber = fiberOf(el);
    for (let i = 0; fiber && i < MAX_FIBERS; i++, fiber = fiber.return) {
      const found = walk(fiber.memoizedProps, 0) ?? walk(fiber.memoizedState, 0);
      if (found) return found;
    }
    return photo;
  }

  window.addEventListener('xmm-lookup', (e) => {
    let result = null;
    try {
      const media = findMedia(e.target, e.detail);
      if (media) {
        result = { type: media.type, url: media.url, mp4: bestMp4(media.variants ?? []) };
      }
    } catch {
      // X 改了内部结构时按“没找到”处理
    }
    window.dispatchEvent(new CustomEvent('xmm-result', { detail: JSON.stringify(result) }));
  });
})();
