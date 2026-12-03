// Builds ./cmd/catalogue, starts it on a free port and resolves to the catalogue URL. Shared by axe.mjs and screens.mjs.
// It runs the built binary rather than `go run`, so stop() kills the server itself and not only the go tool.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function serve() {
  const bin = join(mkdtempSync(join(tmpdir(), 'ui-catalogue-')), 'catalogue');
  execFileSync('go', ['build', '-o', bin, './cmd/catalogue'], { stdio: 'inherit' });
  const child = spawn(bin, ['-addr', '127.0.0.1:0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const line = out.split('\n')[0];
      if (out.includes('\n')) resolve(line.trim());
    });
    child.on('exit', (code) => reject(new Error(`catalogue server exited with ${code}`)));
  });
  return { url, stop: () => child.kill() };
}

// The four views every screen is checked in: two widths, light and dark.
export const views = [
  { name: 'light-1280', width: 1280, height: 800, colorScheme: 'light' },
  { name: 'dark-1280', width: 1280, height: 800, colorScheme: 'dark' },
  { name: 'light-390', width: 390, height: 844, colorScheme: 'light' },
  { name: 'dark-390', width: 390, height: 844, colorScheme: 'dark' },
];

// Resolves to null when the page fits its viewport, else to why not: the page width and the elements that reach
// past the right edge outside any container that scrolls on its own. A phone must never scroll the page sideways.
// axe.mjs runs it in the product fonts and shots.mjs in the pinned ones, since a wider font can tip a view over.
export function sideways(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    if (root.scrollWidth <= root.clientWidth) return null;
    const scrolls = (el) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== 'visible') return true;
      }
      return false;
    };
    const wide = [...document.body.querySelectorAll('*')]
      .filter((el) => el.getBoundingClientRect().right > root.clientWidth + 0.5 && !scrolls(el))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}${el.className ? `.${[...el.classList].join('.')}` : ''} "${el.textContent.trim().slice(0, 40)}"`);
    return `page is ${root.scrollWidth}px wide in a ${root.clientWidth}px viewport, so it scrolls sideways: ${wide.join(', ') || 'no single element found'}`;
  });
}
