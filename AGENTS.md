# ui

The KaaS design system. One repo, two packages:

- Go module `github.com/KaaS-team/ui` (go 1.26): embeds `css/`, serves it at `/_ui/` with `ui.Handler()`, and ships the html/template partials in `ui.Partials` (names in `ui.Names`, data structs in `data.go`). Used by factory, kaasbot and dx.
- npm package `@kaas-team/ui`, CSS only: `css/ui.css` imports `tokens.css` then the layer files. Used by the QA dashboard.

## Commands

| Command | What it runs |
| --- | --- |
| `just check` | The gate: fmt, vet, test, tokens, prose, audit, axe, shots. CI runs it. |
| `just test` | `go test ./...` |
| `just tokens` | `node --test test/*.test.mjs` |
| `just prose` | `scripts/kaas/check-prose.py` on every Markdown file |
| `just audit` | `scripts/kaas/check-affected.py --audit` (Python 3.12 or newer) |
| `just axe`, `just shots` | axe-core and the screenshot comparison on the catalogue, in four views |
| `just shots-update` | rewrites `catalogue/baseline/` after a change that moves pixels |

Run `git config core.hooksPath .githooks` once per clone: the pre-push hook runs the gate, and `audit` fails
outside CI until it is set.

## Boundaries

- A colour is written only in `css/tokens.css`. Everything else uses `var(--ui-*)`.
- A token name changes in `css/tokens.css` and `tokens.json` together.
- A new partial is a `templates/<name>.tmpl`, an entry in `ui.Names`, a data struct in `data.go`, a sample in `partials_test.go` and a section in `catalogue.go`.
- A new gate step goes in the README Checks table and the `just check` row above; a new test file goes in the table below (`test/docs.test.mjs`).
- A new tracked path is claimed in `.agents/repo.json` `impact` (`just audit`).
- `scripts/kaas/` is vendored from the kit. Do not edit it here.
- No runtime npm dependencies. No Go dependency without `/eng-add-dependency`.

## Tests

| Test | Fails when |
| --- | --- |
| `test/tokens.test.mjs` | tokens.css and tokens.json name different tokens, a dark group is not redefined, a `var()` names an unknown token, or ui.css skips a layer |
| `test/colours.test.mjs` | a raw hex, rgb or hsl colour sits outside tokens.css and `colour-allow.txt`, or an allow entry is stale |
| `test/contrast.test.mjs` | a colour or status token is not `#rrggbb`, or a text, border or marker pair falls below AA in either theme |
| `test/layers.test.mjs` | a layer sets a font size or family without a token, or `css/demo.html` has an inline style or an undefined `ui-*` class |
| `test/fonts.test.mjs` | `catalogue/shots.mjs` stops taking its pinned fonts from `catalogue/fonts/`, or a face in `catalogue/fonts/` is missing, altered or without its licence |
| `test/docs.test.mjs` | the README Checks table, the `just check` row above or the Tests table here misses a gate step or a test file |
| `partials_test.go` | a partial fails to render its sample, renders unbalanced HTML, or its file and `ui.Names` disagree; a status lacks its tokens; `/_ui/` does not serve CSS |
| `states_test.go` | a partial loses a state it promises: a log region, a busy or failed table, an alert, an approval POST, a field error |
| `catalogue_test.go` | the catalogue skips a partial, renders bad HTML or duplicate ids, names an unknown token, embeds more than it serves, or `package.json` exports a missing file |
| `cmd/catalogue/main_test.go` | the catalogue server stops serving `/_ui/` or `/_ui/catalogue` |
| `term/term_test.go` | `term.Theme`, `tokens.css` and `tokens.json` name different colour or status tokens, or a value drifts |
| `catalogue/axe.mjs` | axe-core finds a violation on the catalogue, or the page scrolls sideways, in any of the four views |
| `catalogue/shots.mjs` | a view's screenshot differs from `catalogue/baseline/`, or the page scrolls sideways in the pinned fonts |
