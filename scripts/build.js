import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, unlinkSync } from 'node:fs'
// Keep the compiled client in the repository. Only release builds copy the
// samples and WASM and generate the self-contained HTML file.
function prepare(directory) {
  mkdirSync(directory, { recursive: true })
  for (const file of readdirSync(directory))
    if (/^chunk-[A-Z0-9]{8}\.(css|js)$/.test(file)) unlinkSync(directory + '/' + file)
}
prepare('web')
const read = (path) => readFileSync(path, 'utf8')
const write = (path, data) => writeFileSync('web/' + path, data)
// Static hosts may cache these stable entry names beyond the next release.
function asset(name) {
  const hash = createHash('sha256').update(readFileSync('web/' + name)).digest('hex')
  return name + '?v=' + hash.slice(0, 16)
}
const config = {
  bundle: true,
  // Keep chunk names stable when a release build links node_modules.
  preserveSymlinks: true,
  loader: { '.svg': 'dataurl' },
  minify: true,
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
}
const head =
  '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Snip3D 剪模 · STEP 轻量化编辑器</title><link rel="icon" href="data:,">'
const body = '</head><body><div id="app"></div>'
await build({
  ...config,
  entryPoints: ['src/main.jsx'],
  outdir: 'web',
  format: 'esm',
  splitting: true,
  chunkNames: 'chunk-[hash]',
})
write(
  'index.html',
  head +
    `<link rel="stylesheet" href="${asset('main.css')}">` +
    body +
    `<script type="module" src="${asset('main.js')}"></script></body></html>`,
)
await build({ ...config, entryPoints: ['src/planner.js', 'src/lod.js'], outdir: 'web' })
write('worker.js', read('vendor/occt-import-js.js') + '\n' + read('src/worker.js'))
const licenses = ['react', 'react-dom', 'lucide-react', 'three', 'meshoptimizer', 'scheduler'].map(
  (n) => n + '\n' + read('node_modules/' + n + (n === 'meshoptimizer' ? '/LICENSE.md' : '/LICENSE')),
)
write('licenses.txt', licenses.join('\n\n'))
if (process.argv.includes('--web-only')) process.exit(0)

prepare('dist')
for (const name of readdirSync('web'))
  if (/\.(html|css|js|txt)$/.test(name)) copyFileSync('web/' + name, 'dist/' + name)
for (const dir of ['public', 'vendor'])
  for (const name of readdirSync(dir))
    if (/\.(wasm|step|json|png|txt)$/.test(name) && name !== 'package.json')
      copyFileSync(dir + '/' + name, 'dist/' + name)
const assets = Object.fromEntries(
  [
    ...readdirSync('public').filter((n) => /\.(json|step|png)$/.test(n)),
    'worker.js',
    'planner.js',
    'lod.js',
    'occt-import-js.wasm',
  ].map((n) => [n, readFileSync('dist/' + n).toString('base64')]),
)
const js = (
  await build({
    ...config,
    entryPoints: ['src/main.jsx'],
    outfile: 'main.js',
    write: false,
    format: 'iife',
  })
).outputFiles[0].text
writeFileSync(
  'dist/Snip3D.html',
  head +
    '<style>' +
    read('dist/main.css') +
    '</style>' +
    body +
    '<script>window.snipAssets=' +
    JSON.stringify(assets) +
    ';\n' +
    js.replaceAll(/<\/script/gi, '<\\/script') +
    '</script><template id="licenses">' +
    ['licenses.txt', 'license.occt.txt', 'license.occt-import-js.txt']
      .map((name) =>
        read('dist/' + name)
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;'),
      )
      .join('\n') +
    '</template></body></html>',
)
