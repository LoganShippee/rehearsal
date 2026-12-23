#!/bin/bash
# Make a web-only build using the pinned HOMR bundle and model files.
set -euo pipefail
if [[ $# != 3 ]]; then
  echo "Usage: $0 EXPERIMENT_DIRECTORY WEB_DIRECTORY NEW_OUTPUT_DIRECTORY" >&2
  exit 2
fi

experiment=$(cd "$1" && pwd)
web=$(cd "$2" && pwd)
recipe=$(cd "$(dirname "$0")" && pwd)
vendor="$experiment/vendor/homr-web"
test -x "$vendor/node_modules/.bin/vite"
test -d "$experiment/models"

mkdir "$3"
output=$(cd "$3" && pwd)
cp -R "$web/." "$output/"
scratch=$(mktemp -d)
trap 'find "$scratch" -depth -delete' EXIT
homr="$scratch/homr-web"
"$recipe/build-homr.sh" "$vendor" "$homr"
cp "$recipe/reader.js" "$recipe/lyrics.js" "$recipe/lyric-place.js" "$scratch/"
cat > "$scratch/vite.config.mjs" <<'CONFIG'
import { resolve } from 'node:path';

export default {
  root: import.meta.dirname,
  base: './',
  resolve: { alias: { '@claudiamatosa/homr-web': resolve(process.env.SCAN_VENDOR, 'dist/index.js') } },
  worker: { format: 'es' },
  build: {
    outDir: process.env.SCAN_RUNTIME,
    target: 'es2024',
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: resolve(import.meta.dirname, 'reader.js'),
      output: { entryFileNames: 'reader.js' }
    }
  }
};
CONFIG
runtime="$output/scan-runtime"
SCAN_VENDOR="$homr" SCAN_RUNTIME="$runtime" "$vendor/node_modules/.bin/vite" build --config "$scratch/vite.config.mjs"
# Install the pinned OCR packages into scratch and serve the runtime entirely from this build.
cp "$recipe/package.json" "$recipe/package-lock.json" "$scratch/"
npm --prefix "$scratch" ci --omit=dev --ignore-scripts
ocr="$runtime/ocr"
packages="$scratch/node_modules"
mkdir "$ocr"
cp "$packages/tesseract.js/dist/tesseract.esm.min.js" "$packages/tesseract.js/dist/worker.min.js" "$ocr/"
cp "$packages/tesseract.js-core/tesseract-core-lstm.wasm.js" "$packages/tesseract.js-core/tesseract-core-simd-lstm.wasm.js" "$ocr/"
cp "$packages/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz" "$ocr/"
cp "$packages/tesseract.js/LICENSE.md" "$ocr/LICENSE-tesseract.txt"
cp "$packages/tesseract.js-core/LICENSE" "$ocr/LICENSE-tesseract-core.txt"
cp "$packages/@tesseract.js-data/eng/README.md" "$ocr/README-language-data.md"
cp "$packages/@tesseract.js-data/eng/package.json" "$ocr/language-data-package.json"
cp -R "$homr/dist/pdfjs" "$runtime/"
# HOMR's license asks for the source of what is served, with our changes in it.
mkdir "$runtime/source"
cp "$vendor/LICENSE" "$vendor/LICENSE_EXCEPTION.md" "$vendor/LICENSE_WEIGHTS.md" "$recipe/reader.js" "$recipe/lyrics.js" "$recipe/lyric-place.js" "$recipe/stage.sh" "$recipe/build-homr.sh" "$recipe/package.json" "$recipe/package-lock.json" "$runtime/source/"
tar -czf "$runtime/source/homr-web.tar.gz" -C "$scratch" --exclude homr-web/dist --exclude homr-web/node_modules homr-web

node --input-type=module - "$homr/dist/manifest.js" "$experiment/models" "$runtime/models" <<'JS'
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [manifest, models, out] = process.argv.slice(2);
const { MODELS } = await import(pathToFileURL(manifest));
await mkdir(out);
const chunkSize = 16 * 1024 * 1024;
for (const model of MODELS) {
  const file = new URL(model.url).pathname.split('/').pop();
  const bytes = await readFile(join(models, file));
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== model.bytes || digest !== model.sha256) throw new Error(`Model did not match the pinned manifest: ${file}`);
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    await writeFile(join(out, `${digest}.${offset / chunkSize}`), bytes.subarray(offset, offset + chunkSize));
  }
}
JS

python3 - "$output" <<'PY'
import gzip
import pathlib
import sys

out = pathlib.Path(sys.argv[1])
runtime = out / 'scan-runtime'
dock = out / 'dock.js'
source = dock.read_text()
switch = 'const BROWSER_SCAN_ENABLED = false;'
if source.count(switch) != 1:
    raise SystemExit('Browser Scan & Fix switch missing from dock.js')
dock.write_text(source.replace(switch, 'const BROWSER_SCAN_ENABLED = true;'))

# Cloudflare Pages accepts up to 25 MiB per static file.
limit = 25 * 1024 * 1024
with (out / '_headers').open('a') as headers:
    for path in runtime.rglob('*.wasm'):
        if path.stat().st_size <= limit:
            continue
        packed = path.with_suffix('.wasm.gz')
        packed.write_bytes(gzip.compress(path.read_bytes(), mtime=0))
        for js in runtime.rglob('*.js'):
            code = js.read_text()
            if path.name in code:
                js.write_text(code.replace(path.name, packed.name))
        path.unlink()
        headers.write(f'\n/{packed.relative_to(out).as_posix()}\n  Content-Type: application/wasm\n  Content-Encoding: gzip\n')

for path in out.rglob('*'):
    if path.is_file() and path.stat().st_size > limit:
        raise SystemExit(f'Asset exceeds the hosting limit: {path}')
PY
printf 'Rehearsal browser beta files are in %s.\n' "$output"
