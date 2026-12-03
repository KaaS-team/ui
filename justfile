# The gate. `just check` is what CI runs; it must end with zero errors and zero warnings.

default: check

check: fmt vet test tokens prose audit axe shots

# gofmt lists unformatted files; any output fails.
fmt:
    @out="$(gofmt -l .)"; if [ -n "$out" ]; then echo "gofmt: $out"; exit 1; fi

vet:
    go vet ./...

# Partials render valid HTML, files match ui.Names, statuses have tokens, /_ui/ serves the CSS.
test:
    go test ./...

# tokens.css and tokens.json name the same tokens; no raw colour outside tokens.css.
tokens:
    node --test test/*.test.mjs

# House prose rules on every tracked or new Markdown file outside the vendored kit.
prose:
    git ls-files --cached --others --exclude-standard '*.md' | grep -v '^scripts/kaas/' | xargs python3 scripts/kaas/check-prose.py

# The kit's impact-map audit: .agents/repo.json claims every tracked file, and the hook and CI match the kit.
# The vendored script needs Python 3.12 or newer, so this picks the first python3 that is.
audit:
    @py=""; for p in python3 python3.14 python3.13 python3.12; do if $p -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null; then py=$p; break; fi; done; \
    if [ -z "$py" ]; then echo "audit: needs Python 3.12 or newer"; exit 1; fi; \
    $py scripts/kaas/check-affected.py --audit

# axe-core on /_ui/catalogue (every partial in every state), light and dark, 1280 and 390 wide. Zero violations,
# and no view scrolls sideways.
# Installs the pinned dev dependencies on first run; on CI it also fetches the Chromium build Playwright pins.
axe:
    @[ -d node_modules/axe-core ] || npm ci --no-audit --no-fund
    @if [ -n "${CI:-}" ]; then npx playwright install chromium; fi
    node catalogue/axe.mjs

# Full-page screenshots of the catalogue in the same four views, into reports/cloud/U2 or the given folder.
screens dir="reports/cloud/U2":
    @[ -d node_modules/playwright ] || npm ci --no-audit --no-fund
    node catalogue/screens.mjs {{dir}}

# Full-page screenshots of the catalogue in the same four views, compared with catalogue/baseline/. A token or
# layout change fails here until the baselines are refreshed with `just shots-update` and reviewed in the diff.
shots:
    @[ -d node_modules/playwright ] || npm ci --no-audit --no-fund
    @if [ -n "${CI:-}" ]; then npx playwright install chromium; fi
    node catalogue/shots.mjs

# Rewrite catalogue/baseline/ from the current catalogue. Commit the new images with the change that moved them.
shots-update:
    @[ -d node_modules/playwright ] || npm ci --no-audit --no-fund
    node catalogue/shots.mjs --update
