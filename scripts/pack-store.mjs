// 打出上传 Chrome 商店用的 zip：node scripts/pack-store.mjs
// 和 GitHub Release 的包有两点不同：manifest.json 放在最外层，并去掉 key（扩展 ID 由商店分配）。
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const FILES = [
  'LICENSE', '_locales', 'background.js', 'content.js', 'gif.js', 'i18n.js',
  'icons', 'mp4.js', 'offscreen.html', 'offscreen.js', 'page.js',
];

const { key, ...manifest } = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const out = join(root, `x-media-menu-store-v${manifest.version}.zip`);
const dir = mkdtempSync(join(tmpdir(), 'xmm-'));
try {
  for (const file of FILES) cpSync(join(root, file), join(dir, file), { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  rmSync(out, { force: true });
  execFileSync('zip', ['-qrX', out, '.', '-x', '*.DS_Store'], { cwd: dir });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(out);
