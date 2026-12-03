import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

// catalogue/shots.mjs pins the fonts so line breaks match the baselines. It once named the installed DejaVu
// families, so on a machine without them (macOS) Chromium fell back to another font, every view changed height
// and `just shots` failed with no change to the catalogue. The pinned faces now come from catalogue/fonts/.
const shots = readFileSync('catalogue/shots.mjs', 'utf8');
const style = shots.match(/const SHOT_STYLE = `([^`]*)`/)?.[1];
const fonts = [...shots.matchAll(/\{ family: '([^']+)', weight: '(\d+)', file: '([^']+)' \}/g)].map((m) => ({
  family: m[1],
  weight: m[2],
  file: m[3],
}));

// DejaVu 2.37 as released at github.com/dejavu-fonts/dejavu-fonts (dejavu-fonts-ttf-2.37.zip), unmodified.
const upstream = {
  'DejaVuSans.ttf': '7da195a74c55bef988d0d48f9508bd5d849425c1770dba5d7bfc6ce9ed848954',
  'DejaVuSans-Bold.ttf': 'e6476c1b80502924294eed40894c5b18e06c181444ca953e5334262df9c27724',
  'DejaVuSansMono.ttf': 'b4a6c3e4faab8773f4ff761d56451646409f29abedd68f05d38c2df667d3c582',
  'DejaVuSansMono-Bold.ttf': 'bce60f1b4421acd9ea51ba6623d7024ecbe6817a953e3654df62a5e6bdf8f769',
};

test('the shot style pins each font token to a family loaded from catalogue/fonts/, not an installed one', () => {
  assert.ok(style, 'catalogue/shots.mjs has no SHOT_STYLE');
  const pinned = [...style.matchAll(/--ui-font-(sans|mono):\s*'([^']+)'/g)].map((m) => m[2]);
  assert.equal(pinned.length, 2, 'SHOT_STYLE does not pin --ui-font-sans and --ui-font-mono');
  for (const family of pinned) {
    assert.ok(!/dejavu/i.test(family), `${family} is an installed family name, so a machine without it falls back`);
    assert.deepEqual(
      fonts.filter((f) => f.family === family).map((f) => f.weight),
      ['400', '700'],
      `${family} is not loaded from a regular and a bold file`,
    );
  }
});

test('every pinned face is the unmodified DejaVu 2.37 file, with its licence beside it', () => {
  assert.deepEqual(fonts.map((f) => f.file).sort(), Object.keys(upstream).sort());
  for (const [file, sum] of Object.entries(upstream)) {
    const got = createHash('sha256').update(readFileSync(`catalogue/fonts/${file}`)).digest('hex');
    assert.equal(got, sum, `catalogue/fonts/${file} differs from the DejaVu 2.37 release`);
  }
  assert.ok(existsSync('catalogue/fonts/LICENSE'), 'catalogue/fonts/ has no LICENSE');
  assert.match(readFileSync('catalogue/fonts/LICENSE', 'utf8'), /Bitstream Vera Fonts Copyright/);
});
