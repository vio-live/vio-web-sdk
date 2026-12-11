// Checks the built package before it is published (`prepublishOnly`).
//
// 1. Every entry that registers elements makes the call in ITS OWN file. The
//    bundler moves what two entries share into a hashed chunk, and
//    package.json `sideEffects` can only name the entries: a registration
//    call that ended up in a chunk is dropped by a host's bundler on a bare
//    `import '@vio-live/web-sdk/ui'`, and no `<vio-*>` is ever defined.
// 2. A page without a reel does not carry the reel: `./ui` and `./react` do
//    not load its code at once (it comes on demand — src/ui/lazy-reel.ts).
// 3. The React entries carry the browser build of `@lit/react`: its Node build
//    (for server rendering) never sets a prop on the element.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const read = (file) => readFileSync(file, 'utf8')
const problems = []

// The built files are not minified: the calls keep their names.
const CALLS = {
  'ui/index.js': ['registerVioElements('],
  'react/index.js': ['registerVioElements('],
  'reel/index.js': ['defineVioReel(', 'registerVioElements('],
  'react/reel.js': ['defineVioReel(', 'registerVioElements('],
  'studio/index.js': ['registerVioStudio('],
}
for (const [entry, calls] of Object.entries(CALLS)) {
  // Its own statements: what comes after the imports and re-exports.
  const own = read(resolve(dist, entry))
    .split('\n')
    .filter((line) => !/^\s*(import|export)\b.*\bfrom\b|^\s*import\s+['"]/.test(line))
    .join('\n')
  for (const call of calls) if (!own.includes(call)) problems.push(`${entry}: the call ${call}…) is not in the entry's own file`)
}

/** The files an entry loads at once (its static imports, followed). */
function loadedAtOnce(entry) {
  const seen = new Set()
  const walk = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const m of read(file).matchAll(/^\s*(?:import|export)\s[^'"]*?['"](\.{1,2}\/[^'"]+)['"]/gm)) walk(resolve(dirname(file), m[1]))
  }
  walk(resolve(dist, entry))
  return [...seen]
}
// Something only the reel's own code has.
const REEL_MARK = 'data-vio-reel-stage'
const hasReel = (entry) => loadedAtOnce(entry).some((file) => read(file).includes(REEL_MARK))
for (const entry of ['index.js', 'core/index.js', 'ui/index.js', 'react/index.js']) {
  if (hasReel(entry)) problems.push(`${entry}: loads the reel's code at once — a page without a reel would carry it`)
}
for (const entry of ['reel/index.js', 'react/reel.js']) {
  if (!hasReel(entry)) problems.push(`${entry}: does not load the reel's code at once`)
}

// The browser build sets the element's props in a layout effect; only the Node build has this marker.
const LIT_REACT_NODE_MARK = '_$litProps$'
for (const entry of ['react/index.js', 'react/reel.js']) {
  const code = loadedAtOnce(entry).map(read).join('\n')
  if (code.includes(LIT_REACT_NODE_MARK) || !code.includes('useLayoutEffect')) {
    problems.push(`${entry}: carries the Node build of @lit/react — its components would not set their props on the element`)
  }
}

if (problems.length) {
  console.error('dist check failed:\n' + problems.map((p) => `  - ${p}`).join('\n'))
  process.exit(1)
}
console.log('dist check ok: every entry registers in its own file; the reel is only in /reel and /react/reel; the React entries set their props')
