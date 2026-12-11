import { defineConfig } from 'tsup'

/**
 * Multi-entry ESM build for the Vio Web SDK.
 * - index:       full SDK (core + auto-registers ui)
 * - core/index:  headless managers + types (framework-agnostic, tree-shakeable)
 * - ui/index:    Lit web components facade (tokens + registration)
 * - react/index: @lit/react wrappers (typed React components)
 * - reel/index:  `<vio-reel>` defined at once (a page that shows a reel)
 * - react/reel:  its React wrapper
 * - studio/index:  the editor of Vio reel experiences (web components). Its
 *                  own entry so NONE of it is in what a reader's page loads:
 *                  it shares only stateless leaves with the reader entries
 *                  (the HLS loader, the environments table) and reaches
 *                  `<vio-reel>` for its preview by importing `./ui` lazily.
 * - studio/server: opens an editor session with the management key. Server
 *                  only — no Lit, no DOM, and not imported by studio/index.
 *
 * Registration is an explicit `registerVioElements()` call (see src/ui/elements),
 * NOT an `@customElement` module side-effect — so it survives tree-shaking
 * wherever the components are chunked, while `./core` stays side-effect-free
 * and tree-shakeable. package.json `sideEffects` lists only the entries that
 * call it. See lessons/web-sdk-tsup-singleton-and-build.
 *
 * Lit + graphql-request stay external (runtime deps, resolved from the
 * consumer's node_modules). react/react-dom are external too — an optional
 * peer, only needed by the `./react` entry. `@lit/react` is intentionally
 * NOT external: it's bundled into dist/react so consumers install nothing
 * beyond react itself.
 *
 * Decorators compile via the tsconfig (experimentalDecorators +
 * useDefineForClassFields:false), which tsup reads.
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'core/index': 'src/core/index.ts',
    'ui/index': 'src/ui/index.ts',
    'react/index': 'src/react/index.ts',
    // `<vio-reel>` as part of what the page loads, and its React wrapper. Their
    // own entries: `./ui` and `./react` load the reel only where a page has one
    // (src/ui/lazy-reel.ts), so a page without a reel does not carry its code.
    'reel/index': 'src/reel/index.ts',
    'react/reel': 'src/react/reel.ts',
    // A few hundred bytes a host calls before the SDK loads (see src/preload).
    'preload/index': 'src/preload/index.ts',
    // The editor of Vio reel experiences and its server helper (see src/studio).
    'studio/index': 'src/studio/index.ts',
    'studio/server': 'src/studio/server.ts',
  },
  format: ['esm'],
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  // Code-splitting stays ON (esm default): the Vio client is a singleton
  // shared across entries, so it must live in ONE shared chunk. Disabling
  // splitting duplicates it and breaks Vio.init() reaching the components.
  external: ['lit', /^lit\//, 'graphql-request', 'react', 'react-dom'],
  // tsup builds for Node by default, and `@lit/react` has a Node build (for
  // server rendering) that never sets a prop on the element: `<VioReel
  // experienceId={2}>` gave a `<vio-reel>` with no experience. What we bundle
  // runs in the browser, so resolve packages as a browser does.
  esbuildOptions(options) {
    options.conditions = ['browser']
  },
})
