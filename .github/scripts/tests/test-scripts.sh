#!/usr/bin/env bash
# Individual tests for the workflow helper scripts in ../ .
# Creates throwaway fixtures in a temp dir and asserts each script's behaviour.
# Run:  bash .github/scripts/tests/test-scripts.sh
set -uo pipefail

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON_BIN="${PYTHON:-python3}"
STAGING_URL='https://audiom-staging.herokuapp.com'
PRODUCTION_URL='https://audiom.net'
WORK="$(mktemp -d)"
SRC="$WORK/src"
MANIFEST_FILE="$WORK/manifest.json"
OUT="$WORK/out"
ARTIFACTS="$WORK/artifacts"
ARTIFACTS_COPY="$WORK/artifacts-copy"
DOCS="$WORK/docs"
PASS=0
FAIL=0

trap 'rm -rf "$WORK"' EXIT

ok()  { echo "  PASS: $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }

# expect_success <desc> <cmd...> ; expect_failure <desc> <cmd...>
expect_success() { local DESC="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$DESC"; else bad "$DESC (expected success)"; fi; }
expect_failure() { local DESC="$1"; shift; if "$@" >/dev/null 2>&1; then bad "$DESC (expected failure)"; else ok "$DESC"; fi; }

echo "== rewrite-url.py =="
mkdir -p "$SRC/widgets/audiom/src/setting" "$SRC/shared/audiom-client"
printf "baseUrl: '%s',\n" "$STAGING_URL" > "$SRC/widgets/audiom/src/setting/configs.ts"
printf "static defaultBaseURL = '%s';\n" "$STAGING_URL" > "$SRC/shared/audiom-client/AudiomEmbedConfig.ts"
printf '\xff\xfe\x00not-utf8' > "$SRC/widgets/audiom/src/setting/bad.ts"
expect_success "replaces when matches exist" \
  env AUDIOM_ORIGINAL_URL="$STAGING_URL" AUDIOM_REPLACEMENT_URL="$PRODUCTION_URL" \
  "$PYTHON_BIN" "$SCRIPTS_DIR/rewrite-url.py" "$SRC" --require-match
if grep -rqF "$STAGING_URL" "$SRC"; then bad "no staging URL remains"; else ok "no staging URL remains"; fi
if grep -rqF "$PRODUCTION_URL" "$SRC"; then ok "replacement URL present"; else bad "replacement URL present"; fi
expect_failure "--require-match fails when nothing matches" \
  env AUDIOM_ORIGINAL_URL='https://nope.example' AUDIOM_REPLACEMENT_URL='x' \
  "$PYTHON_BIN" "$SCRIPTS_DIR/rewrite-url.py" "$SRC" --require-match
expect_failure "empty search string fails" \
  env AUDIOM_ORIGINAL_URL='' AUDIOM_REPLACEMENT_URL='x' \
  "$PYTHON_BIN" "$SCRIPTS_DIR/rewrite-url.py" "$SRC"

PKG="$SRC/widgets/audiom/node_modules/@xrnavigation/audiom-embedder"
PNPM="$SRC/widgets/audiom/node_modules/.pnpm/@xrnavigation+audiom-embedder@1.1.2/node_modules/@xrnavigation/audiom-embedder"
OTHER="$SRC/widgets/audiom/node_modules/some-other/index.js"
mkdir -p "$PKG" "$PNPM" "$(dirname "$OTHER")"
printf "static defaultBaseURL = '%s';\n" "$STAGING_URL" > "$PKG/AudiomEmbedConfig.js"
printf "static defaultBaseURL = '%s';\n" "$STAGING_URL" > "$PNPM/AudiomEmbedConfig.js"
printf "keep %s\n" "$STAGING_URL" > "$OTHER"
expect_success "rewrites installed @xrnavigation packages" \
  env AUDIOM_ORIGINAL_URL="$STAGING_URL" AUDIOM_REPLACEMENT_URL="$PRODUCTION_URL" \
  "$PYTHON_BIN" "$SCRIPTS_DIR/rewrite-url.py" "$SRC/widgets/audiom/node_modules" --include-node-modules
if grep -qF "$STAGING_URL" "$PKG/AudiomEmbedConfig.js"; then bad "hoisted package rewritten"; else ok "hoisted package rewritten"; fi
if grep -qF "$PRODUCTION_URL" "$PNPM/AudiomEmbedConfig.js"; then ok "pnpm store package rewritten"; else bad "pnpm store package rewritten"; fi
if grep -qF "$STAGING_URL" "$OTHER"; then ok "other packages left alone"; else bad "other packages left alone"; fi

echo "== stamp-manifest.sh =="
printf '{ "name": "audiom", "exbVersion": "1.19" }\n' > "$MANIFEST_FILE"
expect_success "stamps manifest" bash "$SCRIPTS_DIR/stamp-manifest.sh" "$MANIFEST_FILE" "1.20"
if [ "$(jq -r '.exbVersion' "$MANIFEST_FILE")" = "1.20" ]; then ok "exbVersion updated"; else bad "exbVersion updated"; fi
expect_failure "missing manifest fails" bash "$SCRIPTS_DIR/stamp-manifest.sh" "$WORK/nope.json" "1.20"

echo "== verify-build-output.sh =="
mkdir -p "$OUT/dist/runtime" "$OUT/dist/setting"
printf '{ "exbVersion": "1.20" }\n' > "$OUT/manifest.json"
write_widget() {
  printf 'baseUrl="%s"\naudiom-exb-program\n' "$1" > "$OUT/dist/runtime/widget.js"
}
write_widget "$PRODUCTION_URL"
printf 'ok\n' > "$OUT/dist/setting/setting.js"
expect_success "good output passes" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" "$STAGING_URL"
expect_failure "wrong version fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.19" ""
write_widget "$STAGING_URL"
expect_failure "forbidden URL fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" "$STAGING_URL"
: > "$OUT/dist/setting/setting.js"
expect_failure "empty essential file fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
printf 'ok\n' > "$OUT/dist/setting/setting.js"
write_widget "$PRODUCTION_URL"
printf 'baseUrl="%s"\n' "$PRODUCTION_URL" > "$OUT/dist/runtime/widget.js"
expect_failure "missing program marker fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
write_widget "$PRODUCTION_URL"
printf 'getOwner\n' >> "$OUT/dist/runtime/widget.js"
expect_failure "host jsx runtime fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
write_widget "$PRODUCTION_URL"
printf 'maplibre-gl/dist/maplibre-gl.js\n' >> "$OUT/dist/runtime/widget.js"
expect_failure "bundled maplibre fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
write_widget "$PRODUCTION_URL"
printf 'next/dist/server/next.js\n' >> "$OUT/dist/runtime/widget.js"
expect_failure "bundled next fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
write_widget "$PRODUCTION_URL"
printf 'require("maplibre-gl"); require("next/router");\n' >> "$OUT/dist/runtime/widget.js"
expect_success "external maplibre and next pass" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" ""
printf '{ "eagerMinifiedBytes": 10, "ceilingBytes": 20, "forbiddenReached": [] }\n' > "$WORK/treeshake.json"
expect_success "report under ceiling passes" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" "" "$WORK/treeshake.json"
printf '{ "eagerMinifiedBytes": 30, "ceilingBytes": 20, "forbiddenReached": [] }\n' > "$WORK/treeshake.json"
expect_failure "ceiling breach fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" "" "$WORK/treeshake.json"
printf '{ "eagerMinifiedBytes": 10, "ceilingBytes": 20, "forbiddenReached": ["maplibre-gl"] }\n' > "$WORK/treeshake.json"
expect_failure "forbidden package fails" bash "$SCRIPTS_DIR/verify-build-output.sh" "$OUT" "1.20" "" "$WORK/treeshake.json"

echo "== verify-artifacts.sh =="
mkdir -p "$ARTIFACTS/audiom-1.18/dist/runtime" "$ARTIFACTS/audiom-1.20/dist/runtime"
printf '{ "exbVersion": "1.18" }\n' > "$ARTIFACTS/audiom-1.18/manifest.json"
printf 'x\n' > "$ARTIFACTS/audiom-1.18/dist/runtime/widget.js"
printf '{ "exbVersion": "1.20" }\n' > "$ARTIFACTS/audiom-1.20/manifest.json"
printf 'x\n' > "$ARTIFACTS/audiom-1.20/dist/runtime/widget.js"
expect_success "good artifacts pass" bash "$SCRIPTS_DIR/verify-artifacts.sh" "$ARTIFACTS"
expect_failure "no artifacts fails" bash "$SCRIPTS_DIR/verify-artifacts.sh" "$WORK/does-not-exist"
printf '{ "exbVersion": "9.9" }\n' > "$ARTIFACTS/audiom-1.20/manifest.json"
expect_failure "version mismatch fails" bash "$SCRIPTS_DIR/verify-artifacts.sh" "$ARTIFACTS"

echo "== resolve-widget-output.sh =="
CLIENT="$WORK/client"
mkdir -p "$CLIENT/dist-download/widgets/audiom" "$CLIENT/dist/widgets/audiom" "$CLIENT/dist-prod/widgets/audiom"
printf '{ "exbVersion": "1.18" }\n' > "$CLIENT/dist-download/widgets/audiom/manifest.json"
if [ "$(bash "$SCRIPTS_DIR/resolve-widget-output.sh" "$CLIENT")" = "$CLIENT/dist-download/widgets/audiom" ]; then
  ok "prefers dist-download"
else
  bad "prefers dist-download"
fi
rm -rf "$CLIENT/dist-download"
printf '{ "exbVersion": "1.18" }\n' > "$CLIENT/dist/widgets/audiom/manifest.json"
printf '{ "exbVersion": "1.13" }\n' > "$CLIENT/dist-prod/widgets/audiom/manifest.json"
if [ "$(bash "$SCRIPTS_DIR/resolve-widget-output.sh" "$CLIENT")" = "$CLIENT/dist/widgets/audiom" ]; then
  ok "prefers dist when both exist"
else
  bad "prefers dist when both exist"
fi
rm -rf "$CLIENT/dist"
if [ "$(bash "$SCRIPTS_DIR/resolve-widget-output.sh" "$CLIENT")" = "$CLIENT/dist-prod/widgets/audiom" ]; then
  ok "falls back to dist-prod"
else
  bad "falls back to dist-prod"
fi
rm -rf "$CLIENT/dist-prod"
expect_failure "missing output fails" bash "$SCRIPTS_DIR/resolve-widget-output.sh" "$CLIENT"

echo "== copy-to-docs.sh =="
mkdir -p "$ARTIFACTS_COPY/audiom-1.18/dist/runtime"
printf '{ "exbVersion": "1.18" }\n' > "$ARTIFACTS_COPY/audiom-1.18/manifest.json"
printf 'x\n' > "$ARTIFACTS_COPY/audiom-1.18/dist/runtime/widget.js"
mkdir -p "$DOCS/1.18/audiom"; printf 'stale\n' > "$DOCS/1.18/audiom/STALE.txt"
expect_success "copies into docs" bash "$SCRIPTS_DIR/copy-to-docs.sh" "$ARTIFACTS_COPY" "$DOCS"
if [ -f "$DOCS/1.18/audiom/manifest.json" ]; then ok "manifest copied"; else bad "manifest copied"; fi
if [ -f "$DOCS/1.18/audiom/STALE.txt" ]; then bad "stale file removed"; else ok "stale file removed"; fi
mkdir -p "$ARTIFACTS_COPY/audiom-1.18/chunks"
printf 'lazy\n' > "$ARTIFACTS_COPY/audiom-1.18/chunks/runtime.js"
expect_success "copies chunks beside the widget" bash "$SCRIPTS_DIR/copy-to-docs.sh" "$ARTIFACTS_COPY" "$DOCS"
if [ -f "$DOCS/1.18/chunks/runtime.js" ]; then ok "chunks copied"; else bad "chunks copied"; fi

echo "== package-widget-zips.py =="
ZIP_DOCS="$WORK/zip-docs"
mkdir -p "$ZIP_DOCS/1.20/audiom/dist/runtime"
printf '{ "name": "audiom" }\n' > "$ZIP_DOCS/1.20/audiom/manifest.json"
printf 'widget\n' > "$ZIP_DOCS/1.20/audiom/dist/runtime/widget.js"
printf 'stale\n' > "$ZIP_DOCS/1.20/audiom-exb-1.20.zip"
expect_success "packages widget zip" "$PYTHON_BIN" "$SCRIPTS_DIR/package-widget-zips.py" "$ZIP_DOCS"
if "$PYTHON_BIN" -c "
import sys, zipfile
from pathlib import Path
archive = zipfile.ZipFile(Path(r'''$ZIP_DOCS''') / '1.20' / 'audiom-exb-1.20.zip')
names = archive.namelist()
wanted = {'audiom/', 'audiom/manifest.json', 'audiom/dist/runtime/widget.js'}
raise SystemExit(0 if wanted <= set(names) and not any(name.startswith('1.20/') for name in names) else 1)
"; then
  ok "zip root is the audiom folder"
else
  bad "zip root is the audiom folder"
fi
FIRST_ZIP="$WORK/audiom-exb-1.20-first.zip"
cp "$ZIP_DOCS/1.20/audiom-exb-1.20.zip" "$FIRST_ZIP"
expect_success "repackages the same widget" "$PYTHON_BIN" "$SCRIPTS_DIR/package-widget-zips.py" "$ZIP_DOCS"
if cmp -s "$FIRST_ZIP" "$ZIP_DOCS/1.20/audiom-exb-1.20.zip"; then
  ok "zip is deterministic"
else
  bad "zip is deterministic"
fi
mkdir -p "$WORK/empty-docs" "$WORK/broken-docs/1.20/audiom"
expect_failure "missing widgets fail" "$PYTHON_BIN" "$SCRIPTS_DIR/package-widget-zips.py" "$WORK/empty-docs"
expect_failure "missing manifest fails" "$PYTHON_BIN" "$SCRIPTS_DIR/package-widget-zips.py" "$WORK/broken-docs"

echo "== setup webpack overlay =="
OVERLAY_ROOT="$WORK/overlay-exb"
mkdir -p "$OVERLAY_ROOT/client/your-extensions/widgets/audiom/exb-webpack" "$OVERLAY_ROOT/client/webpack"
printf 'overlay-js\n' > "$OVERLAY_ROOT/client/your-extensions/widgets/audiom/exb-webpack/widget-webpack-override.js"
printf 'shim-js\n' > "$OVERLAY_ROOT/client/your-extensions/widgets/audiom/exb-webpack/host-jsx-runtime.js"
printf 'missing-entry\n' > "$OVERLAY_ROOT/client/your-extensions/widgets/audiom/exb-webpack/missing-exb-entry.js"
printf 'stock\n' > "$OVERLAY_ROOT/client/webpack/widget-webpack-override.js"
UTILS_DIR="$(cd "$SCRIPTS_DIR/../../utils" && pwd)"
py_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}
UTILS_PY="$(py_path "$UTILS_DIR")"
OVERLAY_PY="$(py_path "$OVERLAY_ROOT")"
if "$PYTHON_BIN" -c "
import sys
sys.modules.setdefault('requests', type(sys)('requests'))
sys.path.insert(0, r'''$UTILS_PY''')
from setup_arcgis import apply_webpack_overlay
from pathlib import Path
raise SystemExit(0 if apply_webpack_overlay(Path(r'''$OVERLAY_PY''')) else 1)
"; then
  ok "overlay copy runs"
else
  bad "overlay copy runs"
fi
if grep -q overlay-js "$OVERLAY_ROOT/client/webpack/widget-webpack-override.js"; then
  ok "override replaced stock file"
else
  bad "override replaced stock file"
fi
if grep -q shim-js "$OVERLAY_ROOT/client/webpack/host-jsx-runtime.js"; then
  ok "jsx shim copied"
else
  bad "jsx shim copied"
fi
if [ -f "$OVERLAY_ROOT/client/webpack/missing-exb-entry.js" ]; then
  bad "unlisted overlay file is not copied"
else
  ok "unlisted overlay file is not copied"
fi
rm -f "$OVERLAY_ROOT/client/your-extensions/widgets/audiom/exb-webpack/host-jsx-runtime.js"
if "$PYTHON_BIN" -c "
import sys
sys.modules.setdefault('requests', type(sys)('requests'))
sys.path.insert(0, r'''$UTILS_PY''')
from setup_arcgis import apply_webpack_overlay
from pathlib import Path
raise SystemExit(0 if apply_webpack_overlay(Path(r'''$OVERLAY_PY''')) else 1)
"; then
  bad "missing overlay source fails"
else
  ok "missing overlay source fails"
fi

echo "== setup jest module path =="
JEST_ROOT="$WORK/jest-exb"
mkdir -p "$JEST_ROOT/client"
printf 'module.exports = {\n  moduleNameMapper: {\n    "^jimu-core$": "<rootDir>/dist/jimu-core/index.js"\n  }\n}\n' > "$JEST_ROOT/client/jest.config.js"
JEST_PY="$(py_path "$JEST_ROOT")"
if "$PYTHON_BIN" -c "
import sys
sys.modules.setdefault('requests', type(sys)('requests'))
sys.path.insert(0, r'''$UTILS_PY''')
from setup_arcgis import apply_jest_embedder_module_path
from pathlib import Path
raise SystemExit(0 if apply_jest_embedder_module_path(Path(r'''$JEST_PY''')) else 1)
"; then
  ok "jest module path patch runs"
else
  bad "jest module path patch runs"
fi
if grep -q "your-extensions/widgets/audiom/node_modules" "$JEST_ROOT/client/jest.config.js"; then
  ok "jest config searches the widget node_modules"
else
  bad "jest config searches the widget node_modules"
fi
if "$PYTHON_BIN" -c "
import sys
sys.modules.setdefault('requests', type(sys)('requests'))
sys.path.insert(0, r'''$UTILS_PY''')
from setup_arcgis import apply_jest_embedder_module_path
from pathlib import Path
root = Path(r'''$JEST_PY''')
before = (root / 'client' / 'jest.config.js').read_text(encoding='utf-8')
ok = apply_jest_embedder_module_path(root)
after = (root / 'client' / 'jest.config.js').read_text(encoding='utf-8')
raise SystemExit(0 if ok and before == after else 1)
"; then
  ok "jest module path patch is idempotent"
else
  bad "jest module path patch is idempotent"
fi
rm -f "$JEST_ROOT/client/jest.config.js"
if "$PYTHON_BIN" -c "
import sys
sys.modules.setdefault('requests', type(sys)('requests'))
sys.path.insert(0, r'''$UTILS_PY''')
from setup_arcgis import apply_jest_embedder_module_path
from pathlib import Path
raise SystemExit(0 if apply_jest_embedder_module_path(Path(r'''$JEST_PY''')) else 1)
"; then
  bad "missing jest config fails"
else
  ok "missing jest config fails"
fi

echo "== verify-widget-release.py =="
RELEASE_MANIFEST="$WORK/widget-manifest.json"
RELEASE_DOCS="$WORK/published-docs"
printf '{ "version": "1.2.4" }\n' > "$RELEASE_MANIFEST"
mkdir -p "$RELEASE_DOCS/1.21/audiom"
printf '{ "version": "1.2.3" }\n' > "$RELEASE_DOCS/1.21/audiom/manifest.json"
expect_success "new tag passes" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.2.4"
GOT="$("$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "refs/tags/v1.2.4")"
if [ "$GOT" = "1.2.4" ]; then ok "prints the version"; else bad "prints the version"; fi
expect_failure "tag mismatch fails" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.2.5"
printf '{ "version": "1.2.3" }\n' > "$RELEASE_MANIFEST"
expect_failure "already published fails" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.2.3"
printf '{ "version": "1.2.2" }\n' > "$RELEASE_MANIFEST"
expect_failure "older than published fails" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.2.2"
printf '{ "version": "1.10.0" }\n' > "$RELEASE_MANIFEST"
expect_success "numeric compare is not lexical" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.10.0"
expect_success "missing docs directory passes" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$WORK/no-docs" "v1.10.0"
printf '{ "name": "audiom" }\n' > "$RELEASE_DOCS/1.21/audiom/manifest.json"
expect_failure "published manifest without version fails" "$PYTHON_BIN" "$SCRIPTS_DIR/verify-widget-release.py" "$RELEASE_MANIFEST" "$RELEASE_DOCS" "v1.10.0"

echo
echo "TOTAL: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
