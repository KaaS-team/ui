// The screenshot check of /_ui/catalogue, run by `just shots` (part of `just check`). Each view (light and dark,
// 1280 and 390) is shot full page and compared pixel by pixel with catalogue/baseline/<view>.png. A token change
// shows up as changed pixels, so it fails here until the baselines are refreshed with `just shots-update`.
//
// Fonts are pinned to DejaVu Sans and DejaVu Sans Mono for the shot: Geist and Inter are installed on some machines
// and not others, and a font fallback would move every line. DejaVu ships on the CI runner and the cloud image.
// The decode and compare run in the browser canvas, so the check needs no image library.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, views } from './serve.mjs';

const BASELINE = 'catalogue/baseline';
// A pixel counts as changed when one channel moves by more than CHANNEL (of 255).
const CHANNEL = 2;
// A view fails when more than RATIO of its pixels changed, which leaves room for glyph rasterising to differ a
// little between machines. Moving one colour token by 8 steps per channel changes about 0.15% of a view.
const RATIO = 0.0002;
const PIN_FONTS = `:root {
  --ui-font-sans: 'DejaVu Sans', sans-serif !important;
  --ui-font-mono: 'DejaVu Sans Mono', monospace !important;
}`;

const update = process.argv.includes('--update');
if (update) mkdirSync(BASELINE, { recursive: true });
const out = mkdtempSync(join(tmpdir(), 'ui-shots-'));
const server = serve();
let failed = 0;
try {
  const url = await server.url;
  const browser = await chromium.launch();
  for (const v of views) {
    const page = await browser.newPage({ viewport: { width: v.width, height: v.height }, colorScheme: v.colorScheme });
    await page.goto(url, { waitUntil: 'load' });
    await page.addStyleTag({ content: PIN_FONTS });
    await page.evaluate(() => document.fonts.ready);
    const shot = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
    const base = join(BASELINE, `${v.name}.png`);
    if (update) {
      writeFileSync(base, shot);
      console.log(`${v.name}: wrote ${base}`);
    } else if (!existsSync(base)) {
      failed++;
      console.error(`${v.name}: no baseline at ${base}; run \`just shots-update\``);
    } else {
      const r = await page.evaluate(compare, {
        a: readFileSync(base).toString('base64'),
        b: shot.toString('base64'),
        channel: CHANNEL,
      });
      const ratio = r.total ? r.changed / r.total : 1;
      if (r.size || ratio > RATIO) {
        failed++;
        const actual = join(out, `${v.name}.png`);
        writeFileSync(actual, shot);
        if (r.diff) writeFileSync(join(out, `${v.name}-diff.png`), Buffer.from(r.diff, 'base64'));
        const why = r.size || `${r.changed} of ${r.total} pixels changed (${(ratio * 100).toFixed(3)}%)`;
        console.error(`${v.name}: differs from ${base}: ${why}; actual and diff in ${out}`);
      } else {
        console.log(`${v.name}: matches ${base} (${r.changed} pixel(s) changed, within tolerance)`);
      }
    }
    await page.close();
  }
  await browser.close();
} finally {
  server.stop();
}
process.exit(failed ? 1 : 0);

// Runs in the page: decodes both PNGs, counts changed pixels, and paints them red over a faded copy of the baseline.
async function compare({ a, b, channel }) {
  const load = async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height);
  };
  const [x, y] = await Promise.all([load(a), load(b)]);
  if (x.width !== y.width || x.height !== y.height) {
    return { size: `size ${y.width}x${y.height}, baseline ${x.width}x${x.height}`, changed: 0, total: 0 };
  }
  const diff = new ImageData(x.width, x.height);
  let changed = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    const d = Math.max(
      Math.abs(x.data[i] - y.data[i]),
      Math.abs(x.data[i + 1] - y.data[i + 1]),
      Math.abs(x.data[i + 2] - y.data[i + 2]),
    );
    if (d > channel) {
      changed++;
      diff.data.set([255, 0, 0, 255], i);
    } else {
      const g = 255 - (255 - (x.data[i] + x.data[i + 1] + x.data[i + 2]) / 3) / 4;
      diff.data.set([g, g, g, 255], i);
    }
  }
  let png = null;
  if (changed) {
    const c = new OffscreenCanvas(x.width, x.height);
    c.getContext('2d').putImageData(diff, 0, 0);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    png = btoa(s);
  }
  return { size: null, changed, total: x.width * x.height, diff: png };
}
