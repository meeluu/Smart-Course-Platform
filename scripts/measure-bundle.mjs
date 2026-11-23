import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, dirname, normalize } from 'node:path'

const DIST = 'dist'
const html = readFileSync(join(DIST, 'index.html'), 'utf8')
const entry = html.match(/<script[^>]+src="\.\/(assets\/[^"]+\.js)"/)[1]
const preload = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1])
const routeChunks = readdirSync(join(DIST, 'assets'))
  .filter((f) => /^OverviewView-.*\.js$/.test(f))
  .map((f) => `assets/${f}`)

const roots = [...new Set([entry, ...preload, ...routeChunks])]
const seen = new Set()
const queue = [...roots]
while (queue.length > 0) {
  const rel = normalize(queue.shift())
  if (seen.has(rel)) continue
  seen.add(rel)
  const code = readFileSync(join(DIST, rel), 'utf8')
  const specs = new Set()
  for (const re of [/from\s*["'](\.\/[^"']+\.js)["']/g, /import\s*["'](\.\/[^"']+\.js)["']/g]) {
    let m
    while ((m = re.exec(code)) !== null) specs.add(m[1])
  }
  for (const spec of specs) queue.push(normalize(join(dirname(rel), spec)))
}

const gz = (buf) => gzipSync(buf).length
const files = [...seen].map((rel) => {
  const buf = readFileSync(join(DIST, rel))
  return { name: rel.split(/[\\/]/).pop(), rawKB: +(buf.length / 1024).toFixed(1), gzipKB: +(gz(buf) / 1024).toFixed(1) }
}).sort((a, b) => b.gzipKB - a.gzipKB)

const cssFiles = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\.\/(assets\/[^"]+\.css)"/g)]
  .map((m) => readFileSync(join(DIST, m[1])))
  .map((buf) => +(gz(buf) / 1024).toFixed(1))

const jsGzip = +files.reduce((a, b) => a + b.gzipKB, 0).toFixed(1)
console.log(JSON.stringify({
  jsFiles: files.length,
  jsGzipKB: jsGzip,
  cssGzipKB: +cssFiles.reduce((a, b) => a + b, 0).toFixed(1),
  totalGzipKB: +(jsGzip + cssFiles.reduce((a, b) => a + b, 0)).toFixed(1),
  files,
}, null, 1))
