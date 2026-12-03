import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// README.md and AGENTS.md tell a reader what the gate runs and which test fails for what. A step added to
// `just check` or a test file added without a line there is a check nobody knows to read (U2 added axe and
// AGENTS.md went on saying the gate was fmt, vet, test, tokens, prose).
const justfile = readFileSync('justfile', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const agents = readFileSync('AGENTS.md', 'utf8');

function gateSteps(text) {
  const line = text.split('\n').find((l) => l.startsWith('check:'));
  assert.ok(line, 'justfile has no check recipe');
  return line.slice('check:'.length).trim().split(/\s+/);
}

// The first cell of each row of the table under `heading`, and the rest of the row.
function tableRows(text, heading) {
  const src = `\n${text}`;
  const start = src.indexOf(`\n${heading}\n`);
  assert.notEqual(start, -1, `no "${heading}" heading`);
  const rows = [];
  for (const line of src.slice(start + heading.length + 2).split('\n')) {
    if (line.startsWith('#')) break;
    if (!line.startsWith('|') || /^\|\s*-/.test(line)) continue;
    const [first, ...rest] = line.split('|').slice(1, -1).map((c) => c.trim());
    rows.push({ first, rest: rest.join(' | ') });
  }
  return rows;
}

const names = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

test('the README Checks table names every step of `just check`, and only those', () => {
  const listed = tableRows(readme, '## Checks').flatMap((r) => names(r.first));
  assert.deepEqual([...listed].sort(), [...gateSteps(justfile)].sort());
});

test('the AGENTS.md row for `just check` names every step of the gate', () => {
  const row = tableRows(agents, '## Commands').find((r) => r.first === '`just check`');
  assert.ok(row, 'AGENTS.md Commands has no `just check` row');
  const said = row.rest.split(/[\s,:.]+/);
  assert.deepEqual(
    gateSteps(justfile).filter((s) => !said.includes(s)),
    [],
  );
});

test('the AGENTS.md Tests table names every test file and gate script, and only real files', () => {
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const tests = tracked.filter((f) => /(_test\.go|\.test\.mjs)$/.test(f) || /^catalogue\/(axe|shots)\.mjs$/.test(f));
  const listed = tableRows(agents, '## Tests').flatMap((r) => names(r.first));
  assert.deepEqual(tests.filter((f) => !listed.includes(f)), [], 'test files missing from the AGENTS.md Tests table');
  assert.deepEqual(listed.filter((f) => !tracked.includes(f)), [], 'AGENTS.md Tests table names files that do not exist');
});

test('gateSteps and tableRows read what they claim', () => {
  assert.deepEqual(gateSteps('x:\ncheck: a b  c\n'), ['a', 'b', 'c']);
  const t = '## T\n\n| A | B |\n| --- | --- |\n| `x` | one |\n| `y`, `z` | two |\n\n## Next\n| `n` | no |\n';
  assert.deepEqual(tableRows(t, '## T'), [
    { first: 'A', rest: 'B' },
    { first: '`x`', rest: 'one' },
    { first: '`y`, `z`', rest: 'two' },
  ]);
});
