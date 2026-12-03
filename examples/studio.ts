/**
 * Dev demo of the studio (npm run dev → http://127.0.0.1:5173/studio.html).
 *
 *   ?env=testing&apiKey=<surface public key>&campaign=<id>&sessionUrl=<server that answers { token }>
 *   [&lang=nb][&experience=<id>]   (or &session=<editor session token> instead of sessionUrl)
 *
 * The page stands in for a publisher's CMS: it only connects the studio.
 *
 * - `apiKey` is the PUBLIC surface key (`X-Api-Key`), for `Vio.init()` — what
 *   the preview's `<vio-reel>` reads the products with. Never the management key.
 * - `session` is an editor session token, pasted in the URL FOR DEV ONLY. A
 *   real CMS never does this: its page asks its own server, which asks Vio:
 *
 *     // server (Node), behind the CMS login — the management key stays there
 *     import { createEditorSession } from '@vio-live/web-sdk/studio/server'
 *     const session = await createEditorSession({ managementKey: process.env.VIO_MANAGEMENT_KEY, environment: 'testing', campaignId: 12 })
 *
 *     // page
 *     createSessionTransport({ session: () => fetch('/cms/vio-session', { method: 'POST' }).then((r) => r.json()) })
 *
 *   To get a token by hand for this demo (the key from your shell, not from a file in the repo):
 *
 *     curl -s -X POST https://api-staging.vio.live/v2/experiences/sessions \
 *       -H "X-Management-Key: $VIO_MANAGEMENT_KEY" -H 'Content-Type: application/json' -d '{"campaignId": 12}'
 */
import { Vio } from '../src/index'
import { createSessionTransport, type VioReelStudio } from '../src/studio/index'

const q = new URLSearchParams(location.search)
const apiKey = q.get('apiKey') ?? (import.meta.env.VITE_VIO_API_KEY as string | undefined) ?? ''
const session = q.get('session') ?? ''
// Like a real CMS: the page asks its own server for the session (and again when it runs out).
const sessionUrl = q.get('sessionUrl') ?? ''
const campaign = Number(q.get('campaign') ?? 0)
const experience = Number(q.get('experience') ?? 0)
const environment = (q.get('env') as 'testing' | 'production' | 'development' | null) ?? 'testing'
const lang = q.get('lang') ?? 'en'

const hint = document.getElementById('hint')!
const log = document.getElementById('log')!

if (!session && !sessionUrl) {
  hint.classList.add('error')
  hint.textContent =
    'Missing ?sessionUrl=<address of a server that answers { token }> or ?session=<editor session token> (see the comment at the top of examples/studio.ts).'
} else {
  // Optional: without the public key the editor still works; only the preview needs the SDK.
  if (apiKey) Vio.init({ apiKey, environment, debug: true })

  const studio = document.getElementById('studio') as VioReelStudio
  studio.lang = lang
  studio.campaignId = campaign
  studio.experienceId = experience
  // `environment` here so the demo also runs without `apiKey`; with Vio.init() it can be left out.
  studio.transport = createSessionTransport({
    session: sessionUrl ? () => fetch(sessionUrl).then((r) => r.json() as Promise<{ token: string }>) : session,
    environment,
  })

  for (const name of ['vio-studio-saved', 'vio-studio-published', 'vio-studio-deleted', 'vio-studio-error', 'vio-studio-close']) {
    document.addEventListener(name, (e) => {
      const detail = (e as CustomEvent).detail
      console.log(name, detail)
      const line = document.createElement('li')
      // The experience itself is in the console; here, the short version.
      const { experience: _experience, ...short } = detail ?? {}
      line.textContent = `${new Date().toLocaleTimeString()} ${name} ${JSON.stringify(short)}`
      log.prepend(line)
    })
  }
}
