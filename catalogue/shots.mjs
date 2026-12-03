// The screenshot check of /_ui/catalogue, run by `just shots` (part of `just check`). Each view (light and dark,
// 1280 and 390) is shot full page and compared pixel by pixel with catalogue/baseline/<view>.png. A token change
// shows up as changed pixels, so it fails here until the baselines are refreshed with `just shots-update`.
//
// Glyphs rasterise differently from machine to machine, enough to change a few percent of a view, so the shot
// leaves them out: text is drawn transparent and each run of text is underlined by a thick bar in its own colour.
// Layout, backgrounds, borders and every colour token, text colours included, still land in the image.
// Fonts are pinned to DejaVu Sans and DejaVu Sans Mono from catalogue/fonts/ (DejaVu 2.37, see the LICENSE there)
// rather than from the machine, so line breaks and text widths match: Geist and Inter are installed on some machines
// and not others, and macOS has no DejaVu. On Linux, Chromium gets them through a fontconfig file that scans
// catalogue/fonts/ alone, so they take the same path, and the same hinting rules, as the installed fonts the
// baselines were made with. Loaded as web fonts, they were hinted on the CI runner where the installed
// ones were not, which moved line breaks. Elsewhere they load as web fonts, and a face that fails to load fails the
// view.
// The decode and compare run in the browser canvas, so the check needs no image library.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve, sideways, views } from './serve.mjs';

const BASELINE = 'catalogue/baseline';
// A pixel counts as changed when one channel moves by more than CHANNEL (of 255) from the baseline pixel at the
// same place and from each of its eight neighbours. Browser builds place an edge a sub-pixel apart, which moves it
// by one pixel at most; a colour change moves every pixel inside a shape, and a layout change moves edges further.
const CHANNEL = 2;
// A view fails when more than RATIO of its pixels changed. Moving one colour token by 8 steps per channel changes
// about 0.13% of a view; the cloud image and the CI runner differ by a few hundred pixels at most.
const RATIO = 0.0002;
// The pinned faces. The catalogue uses weights 400 to 700 and no italics; 500 resolves to the regular face and 600
// to the bold one.
const FONT_DIR = fileURLToPath(new URL('fonts/', import.meta.url));
const FONTS = [
  { family: 'DejaVu Sans', weight: '400', file: 'DejaVuSans.ttf' },
  { family: 'DejaVu Sans', weight: '700', file: 'DejaVuSans-Bold.ttf' },
  { family: 'DejaVu Sans Mono', weight: '400', file: 'DejaVuSansMono.ttf' },
  { family: 'DejaVu Sans Mono', weight: '700', file: 'DejaVuSansMono-Bold.ttf' },
].map((f) => ({ ...f, data: readFileSync(join(FONT_DIR, f.file)).toString('base64') }));
const FONTCONFIG = process.platform === 'linux';
const SHOT_STYLE = `:root {
  --ui-font-sans: 'DejaVu Sans', sans-serif !important;
  --ui-font-mono: 'DejaVu Sans Mono', monospace !important;
}
*, *::before, *::after, ::placeholder {
  -webkit-text-fill-color: transparent !important;
  text-shadow: none !important;
  text-decoration-line: underline !important;
  text-decoration-style: solid !important;
  text-decoration-thickness: 6px !important;
  text-underline-offset: -8px !important;
  text-decoration-skip-ink: none !important;
}`;

const update = process.argv.includes('--update');
if (update) mkdirSync(BASELINE, { recursive: true });
const out = mkdtempSync(join(tmpdir(), 'ui-shots-'));
const fonts = FONTCONFIG ? fontconfig(out) : null;
const server = serve();
let failed = 0;
try {
  const url = await server.url;
  const browser = await chromium.launch(fonts ? { env: { ...process.env, FONTCONFIG_FILE: fonts } } : {});
  for (const v of views) {
    const page = await browser.newPage({ viewport: { width: v.width, height: v.height }, colorScheme: v.colorScheme });
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(barColours);
    const unloaded = FONTCONFIG ? [] : await page.evaluate(loadFonts, FONTS);
    if (unloaded.length) {
      failed++;
      console.error(`${v.name}: pinned font(s) did not load from catalogue/fonts/: ${unloaded.join(', ')}`);
      await page.close();
      continue;
    }
    await page.addStyleTag({ content: SHOT_STYLE });
    await page.evaluate(() => document.fonts.ready);
    // Checked in the pinned fonts too: DejaVu is wider than the product fonts, so it finds a label that barely fits.
    const wide = await sideways(page);
    if (wide) {
      failed++;
      console.error(`${v.name}: ${wide}`);
      if (update) {
        await page.close();
        continue;
      }
    }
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
        for (const b of r.bands ?? []) {
          console.error(`  y ${b.y0}-${b.y1}, x ${b.x0}-${b.x1}: ${b.n} pixel(s)`);
        }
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

// Writes a fontconfig file into dir and returns its path. It keeps the machine's rules (/etc/fonts/conf.d, where
// hinting and the per-family DejaVu settings live) but scans catalogue/fonts/ alone, so no installed font can stand
// in for a pinned one. Then it asks fc-match which file each pinned face resolves to, and exits when one is not the
// bundled file, so a machine whose fontconfig ignores the folder says so instead of failing every view on its height.
function fontconfig(dir) {
  const xml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const conf = join(dir, 'fonts.conf');
  writeFileSync(
    conf,
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${xml(FONT_DIR)}</dir>
  <cachedir>${xml(join(dir, 'fontconfig'))}</cachedir>
  <include ignore_missing="yes">/etc/fonts/conf.d</include>
</fontconfig>
`,
  );
  for (const f of FONTS) {
    const want = join(FONT_DIR, f.file);
    let got;
    try {
      const q = `${f.family}:weight=${f.weight === '700' ? 200 : 80}`;
      got = execFileSync('fc-match', ['-f', '%{file}', q], { env: { ...process.env, FONTCONFIG_FILE: conf }, encoding: 'utf8' });
    } catch (e) {
      if (e.code === 'ENOENT') {
        console.log('fontconfig: no fc-match, so the bundled fonts are not checked before the shots');
        break;
      }
      throw e;
    }
    if (got !== want) {
      console.error(`fontconfig: ${f.family} ${f.weight} resolves to ${got || 'nothing'}, not ${want}; config ${conf}`);
      process.exit(1);
    }
  }
  return conf;
}

// Runs in the page: adds each pinned face to document.fonts from its bytes and resolves to the files that failed.
async function loadFonts(fonts) {
  const failed = [];
  for (const f of fonts) {
    const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    const face = new FontFace(f.family, bytes, { weight: f.weight, style: 'normal' });
    try {
      await face.load();
      document.fonts.add(face);
    } catch {
      failed.push(f.file);
    }
  }
  return failed;
}

// Runs in the page before SHOT_STYLE: pins each element's bar to its own text colour. The bar cannot use
// currentColor, which resolves to the transparent text fill. Pseudo-elements and placeholders get a rule each.
function barColours() {
  const rules = [];
  document.querySelectorAll('*').forEach((el, i) => {
    el.style.setProperty('text-decoration-color', getComputedStyle(el).color, 'important');
    for (const pseudo of ['::before', '::after', '::placeholder', '::marker']) {
      const cs = getComputedStyle(el, pseudo);
      if (pseudo !== '::placeholder' && pseudo !== '::marker' && cs.content === 'none') continue;
      el.dataset.shot = i;
      rules.push(`[data-shot="${i}"]${pseudo} { text-decoration-color: ${cs.color} !important; }`);
    }
  });
  const style = document.createElement('style');
  style.textContent = rules.join('\n');
  document.head.append(style);
}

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
  // True when the shot's pixel at i is within `channel` of the baseline pixel there or of one beside it.
  const near = (i, px, py) => {
    for (let dy = -1; dy <= 1; dy++) {
      const ny = py + dy;
      if (ny < 0 || ny >= x.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx;
        if (nx < 0 || nx >= x.width) continue;
        const j = (ny * x.width + nx) * 4;
        if (
          Math.abs(x.data[j] - y.data[i]) <= channel &&
          Math.abs(x.data[j + 1] - y.data[i + 1]) <= channel &&
          Math.abs(x.data[j + 2] - y.data[i + 2]) <= channel
        ) {
          return true;
        }
      }
    }
    return false;
  };
  const diff = new ImageData(x.width, x.height);
  let changed = 0;
  // Changed rows grouped into bands (a gap of 8 clean rows ends one), so a failure says where to look.
  const bands = [];
  let band = null;
  for (let i = 0; i < x.data.length; i += 4) {
    const px = (i / 4) % x.width;
    const py = Math.floor(i / 4 / x.width);
    if (!near(i, px, py)) {
      changed++;
      if (!band || py - band.y1 > 8) bands.push((band = { y0: py, y1: py, x0: px, x1: px, n: 0 }));
      band.y1 = py;
      band.x0 = Math.min(band.x0, px);
      band.x1 = Math.max(band.x1, px);
      band.n++;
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
  bands.sort((p, q) => q.n - p.n);
  return { size: null, changed, total: x.width * x.height, diff: png, bands: bands.slice(0, 8) };
}
