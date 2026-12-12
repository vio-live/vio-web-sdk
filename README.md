# @vio-live/web-sdk

In-site shoppable + native checkout for editorial commerce sites. Web SDK companion to Vio's iOS, Android (Kotlin) and Apple TV SDKs.

Lit **web components** (`<vio-*>`) on top of a headless **core** (cart, checkout, Apple Pay, Klarna, Vio Commerce). Published on npm — **public**, MIT.

## Why this exists

Editorial publishers typically integrate commerce via **affiliate click-out** — the reader leaves the site to buy on a third-party retailer, which adds friction and breaks attribution outside the cookie model. Vio replaces click-out with **in-site native checkout**: the reader stays in the article, taps a product card, and pays via Apple Pay / Klarna — while the publisher still gets paid through the standard `click_id` + postback model.

## Install

```bash
npm install @vio-live/web-sdk
# The React wrappers also need React 18+ (optional peer dependency):
npm install react react-dom
```

## Quick start — web components

```ts
import { Vio } from '@vio-live/web-sdk'
import '@vio-live/web-sdk/ui'   // registers <vio-product-carousel>, <vio-cart>, …

Vio.init({
  apiKey: import.meta.env.VITE_VIO_API_KEY,
  environment: 'production', // 'development' | 'testing' | 'production'
})
```

`environment` is the recommended way to configure — it resolves the right
`apiBase`/`graphQLBase` for you (each environment has known-good defaults
baked in). Note the middle value is **`'testing'`, not `'staging'`**
(naming kept in parity with the iOS SDK).

Only pass `apiBase`/`graphQLBase`/`stripePublishableKey` directly if you need
to override those specific values — e.g. a self-hosted proxy, or a Stripe key
that differs from the environment default:

```ts
Vio.init({
  apiKey: '…',
  environment: 'production',
  apiBase: 'https://my-proxy.example.com',       // optional, overrides the environment default
  graphQLBase: 'https://my-graphql.example.com', // optional — note the casing: graphQLBase
  stripePublishableKey: 'pk_live_…',             // optional — needed for the Apple Pay button
})
```

**Apple Pay note**: the button only renders when `canMakePayment()` says the
device+browser can pay AND your domain is verified for Apple Pay in Stripe's
dashboard (Settings → Payment method domains) — Stripe serves a verification
file at `/.well-known/apple-developer-merchantid-domain-association` on that
domain. Not all hosts let you serve that file (some page builders can't) —
if the button never appears, check domain verification before assuming it's
a code bug.

**Stripe note**: the channel decides which Stripe the checkout shows. With
*Payment Intent* enabled it is **native** — Stripe's Payment Element renders
inside `<vio-checkout>` and the shopper pays without leaving the page (card
data goes straight to Stripe, in its own iframes). With only *Payment Link*
enabled the shopper is redirected to a page hosted by Stripe and comes back
to your URL. Either way the order is created server-side from Stripe's
webhook, so the receipt appears once the checkout is confirmed — never on
the browser's word alone.

```html
<vio-product-carousel
  label="Ukens funn"
  heading="Våre favoritter"
  disclaimer="annonselenker"
  product-refs="1:408909,1:408910,1:408911"
  currency="NOK"
></vio-product-carousel>

<!-- Add once near the root for the slide-in cart + express checkout -->
<vio-cart></vio-cart>
```

`product-refs` is a comma-separated list of `sponsorId:productId` pairs; the carousel fetches them from Vio Commerce and renders the cards.

## React

Typed wrappers (built on `@lit/react`). Importing this entry **registers the elements** — no separate `/ui` import needed.

```tsx
import { Vio } from '@vio-live/web-sdk'
import { VioProductCarousel, VioCart } from '@vio-live/web-sdk/react'

Vio.init({ apiKey: '…', environment: 'production' })

function Shop() {
  return (
    <>
      <VioProductCarousel
        label="Ukens funn"
        heading="Våre favoritter"
        productRefs="1:408909,1:408910"
        onProductAdd={(e) => console.log('added', e.detail)}
      />
      <VioCart onPaymentSuccess={(e) => console.log('paid', e.detail)} />
    </>
  )
}
```

Wrappers: `VioProduct`, `VioProductCarousel`, `VioProductDetail`, `VioCart`, `VioCheckout`.

Hosts with their own quantity stepper: change a line with
`Vio.cart.adjustQuantity(lineItemId, sponsorId, ±1)`, not
`updateQuantity(…, item.quantity ± 1)` — the delta is applied to the manager's
live quantity, so quick taps before a re-render never ask for the same target
twice, and the backend sees one request in flight per line.

## Loading fast: the CDN snapshot and `preloadVio`

Every ~90 s Vio publishes a **snapshot** of each surface on its CDN
(`container.vio.live`): what the bootstrap answers for the key and platform, plus the
products of the channels of its active campaigns. `Vio.init()` starts loading it, and
while it is fresh (under 10 minutes old):

- `Vio.bootstrap()` answers from it at once; the API is still asked and its answer
  replaces the snapshot's in place.
- `commerce.channel.product.getByIds()` answers from it without asking GraphQL — only
  for the page's market (currency and country), `image_size: 'large'`, a key and ids
  the snapshot has, and never for `useCache: false` (the cart and checkout read live).

A missing, failed or old snapshot changes nothing: everything is asked as before.
It is a `<script>` from `https://container.vio.live`; a page whose
Content-Security-Policy does not allow that turns it off with `Vio.init({ snapshot: false })`.

A host that imports the SDK lazily starts the snapshot and the connections earlier with
the tiny preload entry (a few KB, no SDK in it), as soon as it knows the key:

```ts
import { preloadVio } from '@vio-live/web-sdk/preload'
preloadVio({ apiKey: '…', environment: 'production', platform: 'web' })
// …later, when the SDK has loaded:
Vio.init({ apiKey: '…', environment: 'production', platform: 'web' })
```

A host that renders its pages on a server goes one step further and writes the snapshot's
script in the HTML itself, so it starts with the page and not after the host's JavaScript.
`snapshotUrl()` gives its address (in a browser or in Node 20+); the SDK and `preloadVio`
use a tag with that address that is already on the page instead of adding their own:

```ts
import { snapshotUrl } from '@vio-live/web-sdk/preload'
const src = await snapshotUrl({ apiKey: '…', environment: 'production' }) // once, at start-up
// in the <head> of every page that carries Vio products:
//   <link rel="preconnect" href="https://container.vio.live">
//   <script async src="${src}"></script>
```

While the snapshot is still loading, `getByIds()` gives it a moment (350 ms) before it
also asks GraphQL — the snapshot nearly always answers within it, and the request is never
made. When GraphQL is asked, the `getByIds()` calls of the same turn that differ only in
their ids (an article asks once per block) go out as **one request**; each caller gets its
own products, in the order it asked. A call on its own is sent and answered as before.

`./ui` defines the cards at once and the product detail, the cart and the checkout a
moment later, in their own chunk. `<vio-reel>` is in a chunk of its own too, downloaded
only on a page that has one (see [Shoppable video](#shoppable-video--vio-reel)). A `show()`
on one of them already in the document, or a
card click, is kept until it is defined. Code that creates one and calls `show()` straight
away awaits `loadVioElements()` first:

```ts
import { loadVioElements } from '@vio-live/web-sdk/ui'
await loadVioElements()   // the three are defined now
```

Do not set `Vio.cachedBootstrap` yourself or fetch the bootstrap through your own
server: `Vio.bootstrap()` already answers from the snapshot, and a bootstrap set from
outside skips it.

## Image sizes

Commerce keeps three size variants of every product image in its own storage — boxes of 150, 500 and 1024 px, never
cropped and never enlarged — each also as WebP. A product image comes with them:

```ts
image.url    // the 1024 px one in the original format (image_size: large), or the merchant's own file
image.sizes  // { thumbnail_webp, medium_webp, large_webp } — or null: no variants of its own
```

`sizes` is `null` for an image that is still on the merchant's host, and absent on an API older than 2026-11-30. The
SDK's own elements (the carousel's cards, the reel's tiles, the product detail, the line thumbnails of the cart and
the checkout) already load the variant of their place. A host that paints its own cards asks which file to load:

```ts
import { imageSources, primaryImage } from '@vio-live/web-sdk'

const s = imageSources(primaryImage(product), 'card') // 'card' | 'detail' | 'thumb'
// → { src }: one file. The image's own url when it has no variants.
```

```html
<img loading="lazy" src="…s.src" alt="…" />
```

| Role | File | For |
|---|---|---|
| `'card'` | 500 px WebP | a product card, a carousel or reel tile |
| `'detail'` | 1024 px WebP | the main image of the detail; a card as wide as the page |
| `'thumb'` | 150 px WebP | a gallery strip, a cart line |

One file, not a `srcset`: offered the 500 px and the 1024 px files, the browser downloaded both (0.44.0, measured on
a live article), and on a 3x phone it took the 1024 px one for a two-column card. `<vio-product>` takes the file as
`image-src`, next to `image-url`.

A cart line keeps the sizes of its image (`CartLineItem.imageSizes`): `Vio.cart.addProduct()` takes them from the
product, and a host that adds its own lines gives them with `addManual({ …, imageSizes: image.sizes })`. The cart and
the checkout paint their thumbnails from them; `imageUrl` stays what it was.

## Slots — where things happen on a page

A **slot** is a named place on a page (ADR-0027). Each page declares its slots to
Vio, the dashboard assigns a campaign to each one (optionally with a date window),
and whatever no slot names shows the surface's **default campaign** — so several
campaigns can run on one page at the same time. **Nobody has to name anything:
every Vio element registers itself.** This is the standard the web SDK, the Vev
blocks and the Replit site all follow.

Tell the SDK which platform the page is (it travels with every declaration and with
the bootstrap, so only this platform's assignments come back):

```ts
Vio.init({ apiKey: '…', environment: 'production', platform: 'web' }) // 'web' | 'custom-web' | 'vev' — default 'web'
```

### Identity of an element

In order:

1. **`vio-slot`** — your own id, when you want to name the place or make several
   elements share one slot (the cards a carousel renders already carry the
   carousel's id). `vio-slot-name` is its optional human label for the dashboard.
2. Otherwise an **auto id**: `${scope}-${kind}-${ordinal + 1}` — `carousel-1`,
   `card-3`, `detail-1`, `article-123-carousel-1` — counted among the same kind of
   element **with the same scope**: on a fresh load elements connect in document
   order, so the number is the document position; in a dynamic DOM a later element
   takes the first free number and a removed element's number is reused — two live
   elements never share an id. Its label is `Carousel 1` (` · Title` when the
   scope has a label). Every id is capped at 100 characters (a long scope is cut,
   the kind and number are kept), and the capped id is what gets declared,
   exposed and sent.

The attribute is **`vio-slot`** (property `vioSlot`, React prop `vioSlot`) — **not
`slot`**, which is HTML's own attribute for shadow DOM slotting and stays untouched.
The id in effect is readable as `element.effectiveSlot`.

```html
<vio-product-carousel product-ids="408909,408910"></vio-product-carousel>   <!-- carousel-1 -->
<vio-product-carousel vio-slot="hero" vio-slot-name="Hero banner" product-ids="…"></vio-product-carousel>
<vio-product vio-slot="hero" product-id="408911" sponsor-id="1"></vio-product>  <!-- shares `hero` -->
```

```tsx
<VioProductCarousel vioSlot="hero" vioSlotName="Hero banner" productIds="408909,408910" />
```

### Scope — per-page slots with one line

There is **no page URL in an auto id** on purpose: one Vev design or one article
template serves thousands of articles and they are all the same *place*. When a
page wants slots of its own, it sets a **scope** once and every element inherits
it:

```html
<body data-vio-scope="article-123" data-vio-scope-name="Why the lamp matters">
  <vio-product-carousel product-ids="…"></vio-product-carousel>  <!-- article-123-carousel-1 · "Carousel 1 · Why the lamp matters" -->
```

An element's scope is its own `vio-scope` attribute, else the nearest ancestor's
`data-vio-scope` (through shadow roots), else none; the label the same way with
`vio-scope-name` / `data-vio-scope-name`. Ordinals restart per scope. A Vev page
sets the page as scope; a Replit article page sets `data-vio-scope` on `<body>`; a
template that wants slots shared across articles simply sets no scope.

### Declaration

Every mounted element registers its id, its label and its **kind** (`card` |
`carousel` | `detail` — each manifest location is `{ id, displayName, kind }`; the
campaigns micro stores the kind from 2026-10 on and ignored the key before); after
the first successful `Vio.bootstrap()` the SDK sends **one** manifest for the whole
page (`POST /v2/mobile/components/manifest`, `mode: 'merge'`, so one page never
deprecates another page's slots) and again whenever a new id, label or kind appears.
The browser remembers **each id — under its label and the campaign it was
declared with — for 24 h** in `localStorage` (under the platform and a hash of
the key — never the key itself; one state per id), so a multi-page site posts
only the ids a page adds, a revisit posts nothing, a renamed block or a page that
changed campaign posts again; without storage it simply posts each load. A failed
attempt (or a server that ignored `merge`) is not retried for 1 h; a declaration
sends at most 100 locations and a page load at most 3 manifests (each cap warns
once). Best-effort, never throws. By hand, e.g. from an editor (`force` re-sends
everything and ignores the per-load cap):

```ts
await Vio.declareSlots(['hero', { id: 'sidebar', displayName: 'Sidebar', kind: 'carousel' }], { force: true })
// → ManifestResult | null (null = skipped as already declared, or failed — see the console)

// What an element does on mount (a host block can too). `(id, name, campaignId)` still works.
const release = Vio.registerSlot('sidebar', 'Sidebar', { kind: 'carousel', campaignId: 12 })
```

The first kind an id gets stays — the cards a carousel renders share the carousel's
id, and the slot is the carousel's.

### Which campaign a slot shows

Among the active campaigns of the bootstrap, the one whose assignment names the
slot (for this platform, or for all) and whose window is open right now; if
several, the default campaign, else the first listed. No assignment → the page's
campaign (see *Page campaign*) when the bootstrap lists it as active → the default
campaign. `Vio.campaignForSlot('hero')` answers from the last bootstrap (`null`
before it); the pure `resolveSlotCampaign(boot, slot, now?, platform?, pageCampaignId?)`
is exported from `/core`. A carousel or card **without a `sponsor-id`** uses the primary sponsor
of its slot's campaign (the default campaign's when the slot has none), and the
detail opened by such a card does the same — before 0.23 a sponsorless card did
nothing. An explicit `sponsor-id` still wins.

### Page campaign — an editorial page that belongs to one campaign

Native-SDK style placements stay the primary model: the **dashboard assigns**
a campaign to a slot. But an editorial page — a Vev article, a Replit article —
often *is* part of one campaign, and the page can say so:

```ts
Vio.init({ apiKey: '…', campaignId: 12 })          // the whole page — only on a page of ONE campaign
```

```html
<body data-vio-campaign="12">                        <!-- inheritable, like the scope -->
<vio-product-carousel vio-campaign="10" …>          <!-- one element of another campaign -->
```

Precedence per element: `vio-campaign` on the element → the nearest ancestor's
`data-vio-campaign` → `Vio.init({ campaignId })`; an unusable level (not a positive
integer, paused, unknown) falls through to the next. The attributes are read when
the element mounts or its own attribute changes — there is no observer on the
ancestors. On web/Replit a **per-article** campaign needs a per-article scope too
(`data-vio-scope`, see above): without it the auto ids of every article are the
same `carousel-1`, and the articles' campaigns would overwrite one another's
assignment; Vev ids are per block, so it does not apply there. What it does:

- **Which channel sells.** One article = one campaign = one channel = one
  sponsor, and one sponsor may run several campaigns on a surface, each on its own
  commerce channel. The SDK reads products, creates the cart and pays with the key
  of the channel of the **campaign in context** — the click's `campaignId`, the
  element's `vio-campaign`, an ancestor's `data-vio-campaign`, then `Vio.init`'s —
  among the blocks of that sponsor (`Vio.sponsorCommerce(sponsorId, { campaignId })`,
  `Vio.commerceFor(sponsorId, { campaignId })`); without one, the sponsor's first
  block, as before. A cart remembers the channel it was created on (`channelId`)
  and every later cart and checkout call uses that channel's key; if the bootstrap
  no longer lists that channel, the cart is created again on the current one with
  its lines. So on a site with several articles (Replit, Vev), **set
  `data-vio-campaign` per article and pass `sponsorId` and `campaignId` on
  `vio:product-click`; do not set a site-wide `Vio.init({ campaignId })`.**
- **Declaration.** The manifest carries the page's campaign (top-level) and an
  element's own campaign per location when it differs. The campaigns service
  (campaigns micro PR #16) turns that into assignments of the page's slots
  (`source: 'page'`) — **unless the dashboard already assigned the slot: the
  dashboard wins**, and the SDK warns once per such slot (and once when this page
  moved a slot from an earlier page assignment). A page that changes campaign
  declares again; a campaign the micro did not take up is retried after an hour.
- **Resolution, immediately.** `Vio.campaignForSlot()` / `Vio.attribution()` (and
  so the elements, the cart origins and the events) resolve as: the slot's
  assignment (a dashboard one always; a page-sourced one unless the page now
  declares a different active campaign or the known sponsor takes no part in it)
  → the page's campaign, when the bootstrap lists it as active and — with a known
  sponsor — that sponsor takes part in it → the sponsor's campaign → the default. An editor sees the effect in the Vev
  editor before the manifest round-trips.
- `Vio.pageCampaign()` returns the init-level campaign as the bootstrap lists it
  (active), else `null`.
- With a **known sponsor** (a card with `sponsor-id`), the page's campaign — and a
  slot assignment the page made itself (`source: 'page'`) — count only when that
  sponsor takes part in the campaign; otherwise the sponsor's own campaign applies.
  A dashboard assignment counts unconditionally.
- `Vio.init({ debug: true })` logs the micro's `assignment` per slot at
  `console.debug`. It is independent of `Vio.analytics.start({ debug })`, which
  logs the analytics events.

## Attribution — the slot, the campaign, the article

`Vio.attribution(slot?)` is **the** attribution helper — the SDK elements use it,
and so do the Vev blocks and the Replit site:

```ts
Vio.attribution('hero')
// → { slot: 'hero', campaignId: 12, sponsorId: 7, contentId: 'article-42', contentTitle: 'Why the lamp matters', contentUrl: 'https://host.example/article-42' } // contentUrl: origin + path
```

`campaignId`/`sponsorId` are the slot's campaign and its primary sponsor (`{}` before
the bootstrap); `contentId`/`contentTitle` are the **content** (the article) the page
is. The place is the slot, the article is the content — both automatic.

**Article (content) attribution.** `Vio.content()` resolves it **live** (a few
`querySelector`s, so an SPA route change or a new title is seen on the next event)
and every analytics event carries it as `content_id` / `content_title`: id from
`Vio.init({ contentId })` → `?vio_content=` (honored by design — a page may be
told which article it is) → `<meta name="vio:content-id">` →
`<link rel="canonical">` / `og:url` (without query and hash) → `location.pathname`;
title from `Vio.init({ contentTitle })` → `?vio_content_title=` →
`<meta name="vio:content-title">` → `og:title` → `document.title`. The collector
rejects a whole event over an id of 128 chars or a title of 255, so a candidate id
that does not fit is skipped for the next one (and omitted when none fits) and
titles are cut — in one place, before anything is sent. Per element,
`vio-content-id` / `vio-content-title` override it (a teaser for another article).

**What analytics gets.** Every event an element emits (`vio:product-click`,
`vio:product-add`, `vio:added-to-cart`, `vio:checkout-open`, …) and every event it
tracks carries `slot` (the effective id), `location_id` (= the slot), `content_id`
and `content_title`. `campaign_id` resolves as explicit `campaignId` (the element's
own attribution travels in its event detail and is honored as such) → the slot's
assigned campaign → the page's campaign (when the sponsor takes part in it) → the
sponsor's campaign → the default. Two things changed from
0.22 for carousels: a carousel's impressions and `view_item_list` report
`location_id` as its slot id (`carousel-1`, or the `vio-slot`) instead of its
`label`, and every event now carries `content_id` / `content_title` — including
the single-campaign `begin_checkout` / `purchase`. Since 0.25 every element also
says **what it is**: `component_template_id` is `product-card` for a card,
`product-carousel` for a carousel — and for the cards it renders, so a carousel's
impressions and its clicks count under one component type — and `product-detail`
for the detail (its `view_item`, `add_to_cart` and `begin_checkout`). A host that
lays cards out itself can set `component-template-id` on them (`product-grid`).

### Cart origins and the purchase per campaign

The cart remembers **where every unit came from**. The add paths take an optional
`origin` (`{ campaignId?, slot?, contentId?, componentKind?, contentUrl?, contentTitle? }`
— what `Vio.attribution(slot)` answers, plus the kind of element; the elements pass
their `componentTemplateId` as it), and so does
`adjustQuantity(lineItemId, sponsorId, delta, { origin })`:

```ts
Vio.cart.addProduct({ product, sponsorId: 1, origin: Vio.attribution('hero') })
// a host adding from the card's event:
onProductAdd={(e) => Vio.cart.addProduct({ product, sponsorId, origin: e.detail.origin })}
```

Each line keeps `origins: Array<{ campaignId?, slot?, contentId?, componentKind?,
contentUrl?, contentTitle?, quantity }>`: an add with an origin increments that
origin, without one the most recent (the `<vio-cart>` +/− buttons pass none), and
−1/remove comes off the most recent first. A place is campaign + slot + content +
kind of element (an add from a card and one from the detail of the same slot are two
origins); the page's URL and title are attributes of it. They persist with the cart;
carts from before origins read as one empty origin.

At checkout and purchase the cart is **split per campaign**: `begin_checkout` and
`purchase` go out **once per campaign in the cart**, each with that campaign's
items (quantities from the origins; units without one fall into the campaign the
current rule resolves), its own `value` (two decimals), the same `order_id`, the
slice's `slot` / `content_id` only when they are unique in it, and
`props: { slice, slices }` so the collector can count the order once. A cart with a
single campaign is one event, as before; when its origins name the campaign, the
event names it too (plus the unique slot / content). A cart without origins
(0.22) reports exactly as it did.

The split is public, so a host with its own analytics sink (Vev) applies the same
rule instead of its own:

```ts
Vio.cartSlices()            // over the live cart; Vio.cartSlices(sponsorId) for one sponsor
Vio.cartSlices(undefined, { items }) // pure, over a snapshot of lines
// → CartSlice[]: { campaignId?, sponsorId?, slot?, contentId?, items: VioItem[], value, currency?, slice, slices }
```

### Attribution on the order — what Commerce receives (0.26)

Since 0.26 the origins do not stay in the browser: **Commerce receives them**
(ADR-0035 phase B), so the order is born knowing where it was sold from.

- **Per line.** Every `AddItem` carries the line's `origin` — `{ campaign_id,
  location_id (the slot), component_kind, content_url, content_title }` — and a
  quantity **increase** carries, on `UpdateItem`, the origin of the units it adds (the
  given one, else the line's most recent; a burst of +1 from two places is two
  updates, each with its own origin); a decrease and a removal carry none, and an add
  without an origin sends none (the line inherits the order's campaign on the
  server). `component_kind` is the kind of element as the collector names it too
  (`card` | `carousel` | `detail`: the element's `componentTemplateId` without its
  `product-` / `vev-` prefix, else the kind word in the slot id), so
  `order_item.component_kind` and `breakdown?by=component_kind` agree. shopcart keeps
  every origin of a line with its units and writes `order_item.campaign_id` /
  `location_id` / `component_kind` from them.
- **Per checkout.** `CreateCheckout` and the `UpdateCheckout` right before paying
  carry `attribution`: `surface_key` (the SDK key — the gateway sets it from
  `X-API-Key` anyway, and shopcart checks it against the cart's channel, so a page
  cannot credit a sale to another surface), `campaign_id` (always a campaign the
  cart's sponsor takes part in: the campaign the cart's lines were added from, else
  the page's — `data-vio-campaign` / `vio-campaign` on the page, then `Vio.init`'s —
  else the campaign that explains most units of the cart under the same rule
  `purchase` is split by), `content_url` / `content_title` (the page at
  pay time) and `entry` (`{ referrer, utm_source, utm_medium, utm_campaign,
  landing_url }`: the landing the session **remembers** — the same memory the
  `client` block reads, which now keeps the landing page too — never the page the
  shopper pays on taken for a landing; without a remembered landing there is no
  `entry`). They become `order.surface_id` / `campaign_id` / `content_url` /
  `content_title` / `entry_source`. `Vio.orderAttribution(sponsorId?)` answers what
  would be sent — synchronously: nothing on the way to a payment waits for it.
- **`content_url` is origin + path**, no query string, no fragment — on the order,
  on the lines and in the landing: the query is where a page carries e-mails, tokens
  and tracking tails, and none of that belongs on an order row. A site whose article
  lives in the query or the hash identifies it through `contentId` (`Vio.init({
  contentId })`, `?vio_content=`, the `vio:content-id` meta), not through the URL.
  The analytics events keep `location.href` as before.
- **Privacy.** On a **`minimal`** surface what says *which screen* a unit was sold
  from and *why the shopper was there* stays off Commerce — the same promise the
  collector keeps for the events (vio-analytics `privacy.ts`): no `content_url`, no
  `content_title`, no `location_id` on the lines, no `entry`; `surface_key`,
  `campaign_id` and `component_kind` do travel. The mode comes from
  `Vio.init({ privacyMode: 'minimal' })` when the host knows it (always wins), else
  the bootstrap's `surface.privacyMode`, else the surface itself: `GET
  /v2/mobile/surface`, asked **once at `Vio.init()`** (and again by `bootstrap()` if
  that failed), given 1.5 s, believed for the page load — a failure or a timeout is
  believed for a minute, then asked again; a service that predates the endpoint (404)
  means `standard`; a word the SDK does not know does not. The payment path reads
  what is known at that moment (`Vio.privacyModeNow()`) and never waits; an unknown
  mode counts as `minimal`. The cart's lines wait for the ask in flight, at most its
  cap (`Vio.privacyMode()`).
- **A gateway that predates these arguments** (`origin` on `LineItemInput` /
  `UpdateItem`, `attribution` on `CreateCheckout` / `UpdateCheckout`) refuses the
  operation at validation, before anything runs: the SDK sends it again without them,
  once per page load, says so in the console, and the cart works as in 0.25. Nothing
  that ran — data in the answer, or an error with a `path` — is ever repeated.

Everything is capped to Commerce's columns in one place (`lineOriginWire`,
`checkoutAttributionOf`, exported from `/core`): slot 100, kind 32, URL 2 048, title
255, referrer 2 048, utm 128; `campaign_id` only as a positive 32-bit `Int`.

### The visit and the buyer — `client` and `buyer_id` (0.25)

Every event carries a **`client`** block, the standard context of the visit:
`language` (`navigator.language`), the **landing page's** `referrer` and
`utm_source` / `utm_medium` / `utm_campaign` / `utm_term` / `utm_content`,
`screen_w` / `screen_h` and `tz` (IANA). The landing is read once and remembered
for the session in `sessionStorage` (`vio.landing.v1`), so the third page of a visit
still says it came from the newsletter — a page's own internal referrer is never
sent. The referrer is kept as origin + path (no query string, no fragment) and
dropped when it is this same host (a self-referral says nothing about the entry). A
URL with utm parameters is a new landing that replaces the memory — unless it was
reached from this same host, i.e. an internal link that propagates utm, which keeps
the landing that was. With `requireConsent` nothing is written until
`setConsent(true)`, and `setConsent(false)` forgets it. Device type, OS, browser and
country are **not** sent: the collector derives them from the request itself. The
block is computed once per page load (capped to the collector's limits) and the
same object rides on every event. `resolveClientContext()` / `resolveLanding()` are
exported from `/core` for hosts with their own pipeline.

A `purchase` carries **`commerce.buyer_id`**: shopcart's `buyer_ref`, the keyed hash
Commerce computes from the buyer's email — one person, one ref across orders and
devices, nothing reversible — so a campaign can count distinct and repeat buyers.
The SDK never sends an email and never hashes one itself: it forwards the reference
the checkout answers (the order-number query, the Apple Pay and the Klarna native
confirmations select `buyer_ref`; a gateway that predates the field is asked again
without it, once per page load) and omits it otherwise. `Vio.checkout.getOrderReference(checkoutId, sponsorId?)`
answers `{ orderNumber, buyerRef }` (never throws; concurrent asks share one
request); `getOrderNumber` is its order-number half. The `vio:payment-success`
detail carries it as `buyerRef`; an emitter that has to ask for it asks at once (and
again at 1.2 s while the checkout has neither order nor reference — a webhook may
still be writing it), waits at most 2.5 s, fires the event at once without it when the
page hides or the element is removed, and never asks when it cannot help (the
gateway has no `buyer_ref` yet; a confirmation that already answered). The
confirmation screen never waits. A host with its own checkout passes `buyerRef` (or
`buyer_ref`) in its `vio:payment-success` / `vio:checkout-open` detail, or
`commerce.buyerId` to `Vio.analytics.track()`; anything that is not a reference
(an email, more than 128 chars, anything outside `[A-Za-z0-9._~-]`) is dropped
(`normalizeBuyerRef` / `buyerRefOf`, exported from `/core`). **Without consent**
(`requireConsent` until `setConsent(true)`) `buyer_id` is not sent at all: a visit
measured with ephemeral ids carries no stable identifier of a person.

### The purchase — `order_id` is Vio's order number, `checkout_id` beside it

A `purchase`'s **`commerce.order_id` is Vio's order number** — `4415`, the number
on the receipt, in the dashboard and in Commerce. Commerce's cancellations and
refunds (`order_cancelled` / `order_refunded`, ADR-0036) name the purchase they
compensate by that number: a purchase that carried the checkout's uuid instead
could never be netted.

- **Where the number comes from.** The `vio:payment-success` detail's
  `orderNumber` (the SDK's checkout adds it when its ask for the buyer reference
  already found the order), Apple Pay's backend confirmation
  (`result.confirmation.orderId`), or an `orderId` that is a whole number (a host
  passing the number; a checkout id is a uuid, never one). A redirect return
  (Vipps, Klarna, hosted Stripe…) or an order a webhook creates usually fires the
  event before the order exists: the SDK then **asks the checkout** —
  `Vio.checkout.getOrderReference(checkoutId)`, the receipt's own path — at once
  and after 0.5 / 1 / 2 / 3 / 3 s, for at most 10 s. Only the event waits: the
  confirmation screen, the cart and the payment flow never do. Apple Pay and the
  embedded Stripe Element (the drawer waits for the webhook's order before it
  confirms) have the number at once.
- **`commerce.checkout_id`** — Vio's checkout id (uuid) — is always there when the
  SDK knows the checkout (every SDK path, Apple Pay from the cart included): the
  second key the collector can match a purchase by. It is new and additive; a
  collector that predates it drops the key (its schema strips unknown fields) and
  keeps the event.
- **`props.order_id_kind`** says what `order_id` is: `'order'` (the number) or
  `'checkout'` — the number did not come within the 10 s, the page was hidden or
  closed while waiting (the event leaves at once, by beacon), or the page has no
  checkout manager to ask; then `order_id` is the checkout id, as before.
- **Once per checkout.** One `purchase` per checkout (or order) per page load: a
  second `vio:payment-success` for the same one adds nothing, and a number that
  arrives after the event left with the checkout id adds no second event. `ts`
  and `event_id` are fixed at the payment, whenever the event leaves; a purchase
  split per campaign waits once and every slice carries the same number.
- **Sent at once.** A `purchase` does not wait for the queue's 5 s tick: it is
  sent as soon as it is built, and when the page hides (`visibilitychange`, the
  last thing a phone is sure to say before it discards a tab) whatever is still
  queued leaves by beacon (0.29.0; order 4128 had been recorded and never sent).
- **What was bought: the paid cart, never a guess.** `items`, `value` and
  `currency` are the lines that were paid (sum of the items, no shipping; with a
  discount code, what each line cost — a gift is worth 0). Paid on
  the page (Stripe's Element, Klarna, Apple Pay…) that is the cart in memory. Back
  from a payment page (Vipps, a Stripe link, an Adyen redirect, a provider's
  receipt — `detail.returned: true`), or with an empty cart, this tab's cart is
  not the paid one — another return may have emptied it, or it already holds the
  next purchase — so the lines are read from the checkout that was paid
  (`Vio.checkout.getCheckout`, as the receipt does); the cart's own lines are kept
  only when they hold exactly the checkout's products and quantities (they carry
  the slot and campaign). When the checkout cannot be read, has no lines, or the
  page hides first, **no `purchase` is sent** — never one with `value: 0` and no
  items (0.38): `order_paid` says the sale, and the
  checkout's `add_payment_info` ties it to the session.
- **A host with its own sink** (Vev) reads the same ids from the detail with
  `purchaseIdsOf(detail)` → `{ orderId, checkoutId, orderIdKind }` (or
  `purchaseFromPaymentSuccess(detail)`, exported from `/core`), and waits for the
  number the same way through `Vio.checkout.getOrderReference(checkoutId)`.

### `add_payment_info` — the checkout, linked to this session (0.29.0)

The moment a backend checkout exists for a payment — Vipps (from the product
detail, the cart or the checkout), a Stripe payment link or Element, Klarna, Apple
Pay, Nexi, Kustom, Qliro, Walley, Adyen — the SDK emits **`add_payment_info`**
(the GA4 name) with **`commerce.checkout_id`**, **`payment_method`**, the cart's
lines (`items`, `value`, `currency`) and the same context as `begin_checkout`
(sponsor, campaign, slot, content), split per campaign like it. Once per checkout
per page load; nothing when the checkout could not be created. When the page is
about to leave for the provider (Vipps, a Stripe payment link) it goes out by
beacon first.

Why (ADR-0039): Commerce's `order_paid` is what says a sale happened, and the
browser's `purchase` can be missing (a closed tab, a phone that discards the page
on the way back). The collector attributes an `order_paid` without a `purchase` to
the session, page and slot of the `add_payment_info` with the same `checkout_id`.

The checkout manager announces each checkout on `window` as
**`vio:checkout-created`** — `{ sponsorId, checkoutId, paymentMethod, campaignId?,
redirect }` — which is what analytics listens to; a host with its own sink can
listen to it too. With `dataLayer: true` it is pushed as GA4's `add_payment_info`
with `payment_type`.

### Impressions carry the products shown

`<vio-product-carousel>`'s **`component_impression`** (≥50% visible for ≥1 s, once
per session and carousel) carries the products it shows in **`commerce.items`**
(`product_id`, `name`, `price`) and `commerce.currency` — the same lines as its
`view_item_list`. The collector counts the per-product "saw" step of the funnel
from them (ADR-0041). While the products load nothing is observed: the 1 s dwell
starts once they are on screen. A carousel whose fetch failed (slotted fallback)
still counts its impression, without items. A host calling
`Vio.analytics.observeImpression(el, context, { commerce: () => ({ items, currency }) })`
does the same for its own elements: the getter is read when the impression fires.

### Internal traffic — mark your browser as a tester

Our own visits (testers, the team, agents) must not count in the dashboard. Mark
**each browser you test with** once:

1. Open any page of the site that runs the SDK with **`?vio_internal=1`** added to
   the URL — e.g. `https://example.com/article?vio_internal=1` (or
   `…?utm_source=x&vio_internal=1` when the URL already has a query).
2. Open the browser's console: the SDK says once
   `[Vio.analytics] this browser is marked as internal traffic …`.
3. That's it. The mark is remembered in this browser (`localStorage`,
   `vio.internal.v1`, per site) for every page and every later visit, and every
   analytics event it sends carries **`client.internal: true`**; the collector's
   reads leave those events out.

To **undo** it, open any page with **`?vio_internal=0`**. Things to know:

- The mark is per browser and per site: Safari and Chrome on the same phone, a
  private window, or another site are marked separately. Clearing the site's data
  clears the mark.
- In-app browsers (Instagram, Facebook) and private windows may not keep
  `localStorage`: there, only the page opened with `?vio_internal=1` is marked.
  Prefer a regular browser for testing.
- The URL is read once per page load (at `Vio.init()`), not on client-side
  navigation.
- The mark is the tester's own choice, not a tracking id: it is written even
  before consent (`requireConsent`).
- A host can mark from code: **`Vio.analytics.setInternal(true | false)`**
  (`Vio.analytics.isInternal` reads it). `resolveInternal()` / `INTERNAL_KEY` are
  exported from `/core`.

### Button tracking (`cta_click`)

Which buttons shoppers use. Every tap on a button of the SDK's elements sends **one
`cta_click`**, through the same pipeline as every other event (consent,
`privateContent`, internal traffic, batching, attribution). A host's own buttons
send the same event with **`Vio.trackCta()`**, so the dashboard compares them on
one scale.

**When.** On the tap, before the button's own action runs (before any navigation
to Vipps, Stripe…) — it never blocks or delays the action, and one tap is one
event. Only once `Vio.analytics.start()` ran (with `autoTrack`, the default);
before that nothing is queued. A host with `autoTrack: false` hears the DOM event
(below) and decides itself.

**The wire** — everything in `context`, next to `campaign_id` / `location_id` /
`content_*` / `sponsor_id` as every event carries them:

| field | what |
|---|---|
| `cta` | the button id, `[a-z0-9_.:-]`, 1–64 chars (lists below) |
| `cta_location` | `detail` · `cart` · `card` · `checkout` · `host` · `block` · `reel` |
| `cta_label` | the visible text of the button, trimmed, ≤ 64 (`Kjøp nå med Vipps`, `Til kassen`) |
| `cta_variant` | the host's name of the button option it is testing, `[A-Za-z0-9._:-]`, ≤ 64 (`bar-kjop`, `outline-velg`). The SDK's own buttons send none |
| `option_value` | the option value chosen, ≤ 64 (`size`: `M`, `42`) |
| `product_id` | the product (string) |
| `product_variant_id` | the **product** variant, when known (every option chosen, or a single variant) |
| `layout_id` · `layout_revision` · `experiment_id` · `variant_id` | the `<vio-product-detail>` layout shown — only a non-default one, as on `view_item`. **`variant_id` is the layout's experiment variant**, never the product's: that one is `product_variant_id`. In a `<vio-reel>` that runs an [A/B test of its player](#ab-test-of-the-player--two-halves-of-the-readers-each-with-its-own), with no layout: the reel's test and the reader's half |
| `component_template_id` | `product-detail` / `product-card` (or the carousel's) for the SDK's elements |
| `experience_id` · `experience_revision` · `video_id` · `video_index` | in a `<vio-reel>`: the reel, the revision the reader got and the video the button is in |

No PII: ids, the button's own text and the option value. With
`start({ privateContent: true })` `cta_label` and `option_value` stay on the device
too (they can name the product), with `content_url` / `content_title` /
`content_id`; `cta`, `cta_location`, `cta_variant` and the ids still go. Without
consent (`requireConsent`) the event goes with the visit's ephemeral ids, as every
event. A browser marked as internal sends `client.internal: true`.

**The SDK's buttons.**

| element (`cta_location`) | `cta` ids |
|---|---|
| `<vio-product-detail>` (`detail`) | `vipps` (Kjøp nå med Vipps) · `apple_pay` · `stripe` · `klarna` · `buy_now` (Kjøp nå) · `add_to_cart` (Legg i handlekurv) · `size` (any option value chosen, with `option_value`) · `quantity_plus` · `quantity_minus` · `description_open` («Beskrivelse» / the text / «Les mer», when the tap opens it) · `shipping_returns_open` («Frakt & retur», when it opens) · `terms_link` (Kjøpsvilkår) · `refund_link` (Angrerett og retur) · `checkout` («Til kassen» in the added-to-cart toast) · `close` (×, the backdrop, the handle) · `gallery_swipe` (the first change of photo per open product: a swipe, an arrow or a thumbnail) |
| `<vio-cart>` (`cart`) | `checkout` (Til kassen) · `vipps` · `apple_pay` · `stripe` · `klarna` · `remove` · `quantity_plus` · `quantity_minus` · `close` · `discount_apply` («Bruk» of the «Rabattkode» field) · `discount_remove` («Fjern») |
| `<vio-product>` card (`card`) | `open` (a tap — or Enter — on the card or its image) · `add` (the bag or bar button) |
| `<vio-checkout>` (`checkout`) | `select_<method>` (a method of the list: `select_vipps`, `select_stripe`, `select_klarna`, `select_apple_pay`, `select_kustom`, `select_qliro`, `select_walley`, `select_nexi`, `select_adyen`) · `pay_<method>` (the pay button of the chosen method: `pay_vipps`, `pay_stripe`, `pay_klarna`, `pay_apple_pay`, `pay_adyen`, `pay_kustom`…) · `pay_stripe_confirm` («Betal» under Stripe's own payment form) · `close` (×, the backdrop, the handle, «Lukk» / «Fortsett å handle» on the receipt) · `discount_apply` · `discount_remove` (the summary's «Rabattkode» field) |

| `<vio-reel>` (`reel`) | `reel_play` · `reel_pause` (a tap on the video) · `reel_unmute` (a tap on the video while the sound is offered in its middle) · `reel_sound_on` · `reel_sound_off` (the corner button) · `reel_expand` · `reel_close` (the full screen button; Escape closes too, with `cta_label` `Escape`) · `reel_next` · `reel_prev` (the ↑ ↓ buttons, or the arrow keys) · `reel_swipe_next` · `reel_swipe_prev` (a finger moved the feed) · `reel_seek` (the bar let go; `option_value` is the second) · `reel_product` (a product card; `product_id`, no label) · `reel_product_scroll` (the reader moved the row to another card and the video went to that product; `product_id`) · `reel_products_next` · `reel_products_prev` (the arrows of the row) · `reel_cart` · `reel_retry` |

A reel's taps carry the reel, the revision and the video (`experience_id`,
`experience_revision`, `video_id`, `video_index`) next to its sponsor, slot,
campaign and article, so the dashboard's Video card can say where readers tap,
per reel. A video that ends and hands over by itself is no tap; a preview
reports none. A detail's buttons carry the open product (`product_id`, `product_variant_id`), its
sponsor, slot, campaign and article; a cart line's carry its product, variant,
sponsor and where its units came from; the cart's and the checkout's footer
buttons carry the sponsor they pay.

**The DOM event.** Each SDK button tap also dispatches **`vio:cta-click`**
(`bubbles`, `composed`) from the element, so a host can mirror it to its own
analytics. `detail` is the `Vio.trackCta` shape: `{ cta, location, label?,
optionValue?, productId?, productVariantId?, sponsorId?, campaignId?, slot?,
contentId?, contentTitle?, componentTemplateId?, layout?, experienceId?,
experienceRevision?, videoId?, videoIndex? }`. React: `onCtaClick` on
`VioProduct`, `VioProductDetail`, `VioCart` and `VioCheckout`.

```js
window.addEventListener('vio:cta-click', (e) => myAnalytics.track('button', e.detail))
```

**A host's own buttons** (Replit's cards and article blocks):

```js
Vio.trackCta({
  cta: 'choose_size',        // required: [a-z0-9_.:-], ≤ 64 — invalid → ignored, one console.warn
  location: 'block',         // 'host' (default) | 'card' | 'block' | … — unknown → 'host', warned
  label: 'Velg størrelse',   // the button's visible text
  variant: 'outline-velg',   // the button option you are testing — invalid → left out, warned
  optionValue: undefined,    // the value chosen, for `size`
  productId: 408948,
  productVariantId: undefined,
  sponsorId: 4,
  campaignId: 31,            // else resolved from slot / sponsor, as every event
  slot: 'article-12-block-1',
  contentId: 'art-12',
  layout: undefined,         // { layoutId, layoutRevision, experimentId, variantId } when it is a detail layout
})
```

It sends nothing before `Vio.analytics.start()` and never throws. It does not
dispatch `vio:cta-click` (the host already knows its own tap). Ids to use in the
blocks — the same as the SDK's where the button does the same thing:

| block button | `cta` |
|---|---|
| a size chosen | `size` (with `optionValue`) |
| add to the cart | `add_to_cart` |
| «Velg størrelse» — opens the detail to choose | `choose_size` |
| «Produktbeskrivelse» / «Vis mer» | `description_open` |
| Vipps directly | `vipps` |
| the image or the title (opens the detail) | `open` |

Name the button option you are testing with `variant` (`bar-kjop` vs
`outline-velg`) and keep `cta` the same for buttons that do the same thing: the
dashboard groups by `cta` and splits by `cta_variant` / `cta_label`.

## Shoppable video — `<vio-reel>`

A **managed shoppable-video experience**: ordered videos with the products on
screen and when they appear, edited in Vio (dashboard) or in the publisher's
CMS, published in revisions. The page only names it
([ADR-0042](https://github.com/vio-live/vio-handbook/blob/main/docs/decisions/0042-vio-reel-experiencias-gestionadas-desde-commerce.md)):

```html
<vio-reel experience-id="7"></vio-reel>
<!-- or only its place: Vio decides what plays there -->
<vio-reel vio-slot="article-192-reel"></vio-reel>
```

**That one tag is the whole integration.** The reel brings the player, the
product cards, the product page, the cart (with its own cart button) and the
checkout; the page places and wires nothing else.

**Only a page with a reel carries it.** The reel is a module of its own
(17 kB gzipped): `@vio-live/web-sdk/ui` and `/react` do not include it, so a
page without a reel downloads none of it.

```ts
// A page that shows a reel: the reel is part of what it loads.
import '@vio-live/web-sdk/reel'
// React: import { VioReel } from '@vio-live/web-sdk/react/reel'
```

With `@vio-live/web-sdk/ui` alone the tag still works: the SDK sees a
`<vio-reel>` in the document — when it loads, or when the tag is added later —
and downloads the reel then (one more request: 0.1 s later on a 4G phone).
What was set on the element meanwhile (its attributes, its `experience`) is
applied when it is defined. A reel the document cannot see — one created
inside a shadow root — is asked for by name: import the entry above, or
`await loadVioReel()` (from `@vio-live/web-sdk/ui`), which also resolves with
its class. `/reel` registers the rest of the UI as `/ui` does; importing both
is fine.

**The slot decides.** When an experience has been put in the reel's slot from
the Vio dashboard (the bootstrap's `slots[].experienceId`), that one plays —
with or without an `experience-id` — so what an article shows can change
without touching the page. A reel with only a slot shows nothing while the
slot is empty.

**In the article** it is a 9:16 column (at most 420 px wide and 86 % of the
screen's height, centred) with one video: muted autoplay while it is on screen
and the tab is the one being looked at, loop, tap to pause or play (a play
mark shows while it is paused; a reader's pause stays until they play again).
Over the video: whose it is — an avatar and a name — and the video's title;
sound, the cart with its count, and the button that makes the reel cover the
screen; with more than one video, up/down arrows and «1/3» (after the last
video the arrow goes on to the first). At the bottom the
products of the video — a label (**«Direkte kjøp»**, `products-label`), «3
produkter», arrows, and one white card per product (image, brand, name, price;
a product in one of the brand's live promotions shows the promotion's title
as its tag and the promotion's price, the list price struck out; else a lower
price shows the one before struck out and **«Salg»** as a ribbon across the
card's top-left corner, `sale-label`; a product with a free delivery says
**«Gratis frakt»**, `free-shipping-label`) — and the bar that
shows where the video is and moves it, marked at the seconds a cue brings a
product up. The product of the current second
carries **«I videoen nå»** (`cue-label`) and a pulsing frame, and the row of
cards moves to it by itself: the first product from the start, then whatever
each cue names. It works the other way too: a reader who takes the row to
another card — a finger, the wheel, the arrows over the cards — takes the video
to the second that product comes up, and it goes on playing from there (a
product no cue names moves nothing; the first product is the start). The page's
scroll is the page's: no swipe changes the video here.

**Covering the screen** (by itself when Vio says so — see below — the expand
button, or the `expanded` attribute) the same reel becomes a vertical feed, all
its videos as one: the finger moves from one video to the next — it follows the
finger, changes past a fifth of the screen or on a quick flick, and goes back
otherwise — with the next video already downloaded and taking over where it
was, and a video that ends hands over to the next one by itself (not while the
reader has a product, the cart or the checkout open — there it plays again).
The videos are a ring: after the last comes the first, and before the first the
last, so a reader who keeps going never reaches an end. Arrow keys and Page
Up/Down do the same; Escape or the close button bring the reel back to the
article, at the same second. It is
not the browser's fullscreen (which an iPhone does not give to a page, and
which would hide the cart): the reel's view is laid over the page as a layer
at `--vio-reel-z` (90), the page under it does not scroll, and the element
itself stays where the page put it. `vio:reel-expanded` (`{ expanded }`) says
when it opens and closes.

**Every reel of the page is one player in full screen.** An article can place
several reels — one tag each, with the article's own text, product blocks and
headings between them — and the page writes nothing else:

```html
<p>…</p>
<vio-reel experience-id="7"></vio-reel>
<p>…</p>
<vio-reel experience-id="8"></vio-reel>
```

- **In the article** each tag is its own reel, exactly as a tag alone: its
  videos, its products, its arrows and «1/3» when it has more than one video.
  A reel with several videos is one block that shows them all; a video that
  needs a block of its own is a reel of its own.
- **Covering the screen** — from any tag: by itself, its button, `expanded` —
  it is **one player with the videos of every `<vio-reel>` of the page**, in
  the order of the page, each once (the same reel placed twice is in it once).
  It starts at the video of the tag that opened it, in its place among the
  page's («8/10»), and is the same ring: after the page's last video comes its
  first. Closed, the tag is its own reel again, on its own video. Every video
  keeps what is its reel's: brand and name, texts, products and their prices,
  time marks. The player does not wait for every reel: it has the ones that
  have loaded, and one that arrives later takes its place in the order without
  moving the reader.
- **The page's first reel says how the player is**: the first tag in the
  document that has a published reel. Its `player` — full screen or not, when
  it opens, the first-time hints — and its A/B test hold for every reel of the
  page; the other reels' own `player` and `experiment` are not read there (a
  reel alone on another page uses its own). A reel whose document arrives
  before the first one's waits for it (at most 4 s) before it draws, opens or
  reports anything. If the first tag has nothing to show, the next one
  decides; once decided it does not change in that page view.
- **It opens by itself once for the page**: on load, the first tag; when the
  reader reaches one, the first tag they stop on. Never a second one, and none
  after the reader closed it.
- **One video plays at a time, and the sound is one.** In the article the tag
  the reader sees most of plays and the others rest (the one that plays keeps
  its turn until another shows clearly more of itself; a tap on a resting tag
  gives it the turn). The player that covers the screen is the one that plays.
  Sound turned on or off in one tag is on or off in all of them.
- **A reel is asked for once**: its document, its products and their shipping
  rates, however many tags of the page show it.
- **Every video is counted as its own reel's, once.** Its events carry its own
  `experience_id`, `experience_revision`, `video_id` and `video_index`, and the
  slot of the tag that places it — also when the reader saw it inside the
  player another tag opened. One `video_start` and one `view_item_list` per
  video and page view, wherever it played. A reel whose video is on screen in
  another tag's player for a second has been seen: its `component_impression`
  is sent then, as its own (its slot, its products), and not again when the
  reader scrolls to its tag. All of them say the page's A/B test (the first
  reel's `experiment_id` / `variant_id`), and `experiment_exposure` is sent
  once, for the first reel.

A `preview` is not one of the page's reels: it decides nothing, joins no
player and shares no count. A page view ends when its last `<vio-reel>` leaves
the document (or the address changes): the next one starts clean.

**The sound** is off when a reel starts — a browser starts a video by itself
only that way — and the corner button turns it on. While the reel covers the
screen and plays by itself it is also offered in the middle: a large speaker
mark with **«Trykk for lyd»** (`unmute-label`; empty: the mark alone) for six
seconds, during which a tap anywhere on the video gives the sound instead of
pausing — inside the tap itself, as a phone asks — for that video and the ones
after it. The mark is a drawing; the button is the video under it, named «Slå
på lyd» for a keyboard and a screen reader. It ends with the reader's answer —
that tap, the corner button (a sound they turned off is never offered again),
a product or the cart opened — or its three seconds, and comes back each time
the reel takes the screen while the reader has not answered, and when a
browser takes back a sound the reader had (a phone that starts the next video
only without it): one tap brings it back. Never in the article, in a
`preview`, over the play mark (`no-autoplay`, less motion, a browser that
refused to start the video, a pause) or under a product, the cart or the
checkout. The phone's volume buttons cannot turn it on: a web page is told
nothing about them (an iPhone reports no volume to a page, and Chrome on
Android keeps the volume keys to itself); only an app can.

**The sound stays from one video to the next.** An iPhone lets a video be
heard only if a tap allowed that very `<video>` element, and a swipe is not a
tap. So a reel that covers the screen draws its feed with three elements that
stay — the one a video leaves is given the video that enters — and the tap
that turns the sound on allows the three of them (the two that are not on
screen are at rest or silent while it happens: nothing else is heard). Any
later tap in the reel does the same for elements made since, when the reel
left the screen and took it again. A browser that refuses one all the same
starts that video silent and offers the sound again, as above. In the article,
and one video below the other, every video keeps an element of its own.

**A first-time reader on a phone is shown how it works, once**, when the sound
mark is gone (never together with it): a finger that slides up over the video
with **«Sveip opp for neste video»** (`swipe-hint-label`; only a reel of
several videos), then a finger that slides sideways along the row of products
with **«Sveip for flere produkter»** (`row-hint-label`; only a video with
more cards than its row shows — towards the cards out of sight: forward, or
back along a row the video has taken to its last cards), then a finger that
presses a product card — the one the row is at: where the reader left the
row, or where the video took it (the product of the current second) — with
**«Trykk for å se produktet»** (`product-hint-label`; only a video with
products) — 3.5 s each after a short pause, one at a time. An empty text
leaves the finger alone. Each is shown once per browser — a mark in
`localStorage` (`vio.reel-hint.swipe`, `vio.reel-hint.row`,
`vio.reel-hint.product`, `vio.reel-hint.cart`: «shown», nothing about the
reader); where the storage is blocked, once per page view. Every first-time
reader gets each one, whatever they did before: a hint is remembered as seen
only once it has been on screen for 1.5 s, or when the reader does what it
shows while it shows (moves to another video by themselves, slides the row
of products, opens a product); one taken away sooner comes back after the
next pause — three times at most in a page view — and none comes up while
the videos are under a finger or on their way to the next one. The hints are
drawings (`pointer-events:
none`): a touch on one reaches what is under it, the reader's first touch
anywhere takes the one on screen away, none is a `cta_click`, and nothing
moves but the drawing — the finger along the row does not slide the row, nor
send the video to another product's moment. Only where a finger points
(`pointer: coarse` — with a mouse the arrows are in sight); never in the
article, in a `preview`, in a reel whose videos stand one below the other,
over a pause or the wait for a video, or under a product, the cart or the
checkout. Nor while something of the page stands over the reel — the site's
cookie dialog, which comes on a first visit too: the hints wait, unseen and
not remembered, and start after their pause once it is gone (the reel looks
at what is in front of it, down the middle of the screen, every 0.4 s while
a hint waits). A reader who asked for less motion gets them drawn still. **Vio
turns them off per reel**: a reel whose document says `player.hints: false`
shows none (the sound mark is not one of them), and what it did not show is
not remembered as seen.

**A fourth hint shows how a product goes in the cart**, on the product page
a card opened: a finger that presses «Legg i handlekurv», with **«Trykk for å
legge i handlekurven»** above the button (`cart-hint-label`; empty: the
finger alone). The product page may be the page's own, so the reel does not
draw it. The card's `vio:product-click` asks for it (`cartHint: true` and
`cartHintLabel` in its detail), the `<vio-product-detail>` that opens draws
it over its own button and tells how it went (its
[`cart-hint`](#options-of-the-detail-and-the-product-cards-032) and
`vio:cart-hint`), and the reel remembers (`vio.reel-hint.cart`). The rules
are the other three's: asked for only by a reel that covers the screen, on a
touch screen, with the hints on in Vio (`player.hints`; in an A/B test, in
the half whose player has them), never from a `preview`; 3.5 s after a pause
with the product page at rest; seen once it has been on screen for 1.5 s, or
when the reader adds to the cart while it shows; a touch takes it away, and
one taken away unread comes back — on that product page, or on the next one
a card opens — three times at most in a page view. It waits for a button
that can be pressed and is in view: not on «Utsolgt», not before the size is
chosen.

**The product page a card opens has quantity + «Legg i handlekurv», and
«Kjøp nå med Vipps» under them, pinned to its bottom**, in view from the
moment it opens — on a phone every buy button is below the photo otherwise,
and neither the buttons nor the hint are seen until the reader scrolls. The
card's `vio:product-click` asks for it (`pinnedBuy: true` in its detail) and
the `<vio-product-detail>` that opens moves them out of its buy zone, see
[`pinned-buy`](#options-of-the-detail-and-the-product-cards-032); the other
ways to pay stay in the buy zone. A product opened by anything else on the
page is laid out as that page has it.

**The same card asks for the offer look** (`showOffer: true` in the detail):
the labels the reel shows over the video are over the product's photo, the
countdown is beside the price, and «Kjøp nå med Vipps» is above quantity +
«Legg i handlekurv» in the pinned bar — see
[`show-offer`](#options-of-the-detail-and-the-product-cards-032). Under the
price the page says «Gratis frakt» when the campaign's code frees the delivery,
and «Frakt & retur» marks «Gratis», over the struck price, each delivery the
code covers: the cheapest one and those that cost no more. A dearer delivery
keeps its price.

**How a reel uses the screen is decided in Vio, per reel**, not on the page:
the editor's «Player» section has one choice — «Full screen», with when it
opens, or «Standard» — and the published reel carries it (`player`):

| In the editor | `player` | What the reader gets |
|---|---|---|
| Full screen · On load (the default) | `{ fullscreen: true, opens: 'load' }` | The reel covers the screen as soon as the page has it, wherever it sits in the article; the article is under it. |
| Full screen · When the reader reaches it | `{ fullscreen: true, opens: 'view' }` | The reel plays in the article and covers the screen once most of it is on screen and the page has been at rest for a moment — a reader who only scrolls past is left alone. |
| Standard | `{ fullscreen: false }` | No expand button, also when the page sets `expanded`. A reel with several videos shows them one below the other, each with its own products and no arrows: the page's scroll moves between them and the one the reader sees most of plays. |

It opens by itself once per visit to the page — on a page with several reels,
once for all of them, and their settings are the first reel's (see «Every reel
of the page is one player» above): closed, it stays in the
article — one video with its arrows — and the expand button opens it again. It
never opens by itself in the editor's preview, on a page that set
`no-autoplay`, for a reader who asked for less motion, or over another reel
that is open. A document that does not say (`player` missing, or without
`opens`) is the default. A configuration is tried by changing it in Vio and
publishing; no page is edited. Each published revision keeps the setting it
went out with, and every event of the reel says which revision the reader got
(`experience_revision`; the impression also carries `fullscreen` and, with it
on, `fullscreen_opens` in its `props`), so the results of two configurations
are read revision by revision.

The same `player` says whether a reader gets the **first-time hints** — the
finger that shows, once, how to swipe to the next video, move through the
products and open one: `"hints": false` turns them off (the editor's
«First-time hints» switch, on by default). Absent or `true` = shown; Vio keeps
only `false`, so a player with hints does not carry the key.

And whether the gift's label over the video shows **the gift's product**
(above): `"giftProduct": false` leaves the label alone. Absent or `true` =
shown when Vio names the product; only `false` is carried.

#### A/B test of the player — two halves of the readers, each with its own

Instead of one player for everyone, a reel can **split its readers in two
halves**, each with one of the three players above, so the two are compared on
the same article over the same days. It is set in Vio (the editor's third
choice, «A/B test», shown only where the host allows it — see
[Studio](#studio--the-editor-of-vio-reel-experiences)); the page does nothing
and reads nothing from the URL. The published reel carries it next to
`player`:

```jsonc
"player": { "fullscreen": true, "opens": "load" },
"experiment": {
  "id": "ab-20261210-k3f9x2",          // new for every new test: results never mix
  "variants": [
    { "id": "a", "weight": 50, "player": { "fullscreen": true,  "opens": "load" } },
    { "id": "b", "weight": 50, "player": { "fullscreen": false, "opens": "load" } }
  ]
}
```

- **Every reader of the reel is in the test**, from the revision that carries
  it until one that does not. `experiment: null` (or none) = one player, the
  document's own.
- **A half is chosen once per browser and test, and kept**: before the reel
  draws anything or takes the screen, so nobody sees the other half's player
  first. It is stored as `localStorage['vio.ab.<test id>']` = the variant id,
  nothing else. A browser without storage — or a page that started the
  analytics with `requireConsent` and has no consent yet
  (`Vio.analytics.mayPersist` is `false`) — keeps it for that page only and
  draws again on the next; `setConsent(false)` removes every `vio.ab.*`.
  A new test (another `id`) is a new draw.
- **The reader gets their half's `player`** instead of the document's own. The
  document's own is what the editor's preview shows (a preview splits nobody)
  and what readers get again when the test ends. The first-time hints are the
  exception: `hints: false` on the document's player holds in both halves (a
  half says how the reel uses the screen); a half's own `hints: false` turns
  them off for that half only.
- **A test that is not whole is no test**: no id, fewer than two variants, a
  repeated or malformed variant id, a weight that is not a positive number —
  everyone gets the document's own player and nothing of a test is reported.
  Ids are lowercase letters, digits and hyphens (test ≤ 40, variant ≤ 16).
- **Every event of the reel says the half**: `experiment_id` and `variant_id`
  in the `context` of its `component_impression`, `view_item_list`, `video_*`,
  the `select_item` of its cards and every `cta_click` with
  `cta_location: reel` — next to `experience_id` and `experience_revision`. A
  reel without a test sends neither.
- **`experiment_exposure`** is sent once per page view and reel as soon as the
  half is chosen — before the reel is on screen, so the two halves are counted
  from the same moment whether or not the reel was ever seen. It carries
  `experience_id`, `experience_revision`, `experiment_id`, `variant_id` and
  the reel's campaign and sponsor. A newer revision of the same test arriving
  during the page view does not send it again; another test does.
- The product page opened from the reel keeps its own
  [layout experiment](#section-order-and-layout-tracking-034): its events say
  the layout's `experiment_id` / `variant_id`, the reel's say the reel's, and
  no event says both (a `cta_click` that names a detail layout leaves the
  reel's test out). Cart and purchase events do not carry the reel's test:
  they are read against the half through the session of its exposure.
- **On a page with several reels the test is the first reel's**: every reel
  of the page gets that half's player and says that `experiment_id` /
  `variant_id` on its events (each under its own `experience_id`), and one
  `experiment_exposure` is sent, for the first reel. A test published on
  another reel of the page is not read there: no half is drawn or kept for
  it, and nothing of it is reported. To read a test across the reels of a
  page, group by `experiment_id`, not by `experience_id`.
- A page on an SDK from before this ignores `experiment`: all its readers get
  the document's own player and report no test.

A card's `vio:product-click` and the reel's `vio:cta-click` carry the half as
`experimentId` and **`experimentVariantId`** (`variantId` in those details is
the product's variant). A host with its own player hands the same two to
`Vio.trackCta({ experienceId, experimentId, experimentVariantId, … })` and to
the detail of its own `vio:product-click`, and names them in the `context` of
the events it tracks itself (`experimentId`, `variantId`). From code:
`placeReader(experiment, player)` (`@vio-live/web-sdk`) returns the player and
the half for this browser by the same rule and the same storage.

**«Fri frakt»** is on the card of a product that has a free delivery for the
page's country before anything is in the cart: one of its rates costs nothing,
or the page's campaign makes one of the brand's shipping methods free. It says
what the product page says under the price («Gratis frakt»), with two cautions:
collecting the order in a shop is not a delivery («Hent selv» at 0 does not
count), and a product whose rates could not be read says nothing. A brand whose
checkout picks the delivery (Kustom) has no rate to speak of, and no card says
it. The rates are asked once per experience, after the first frame, in one
request for all the products — none when the surface's snapshot has them —
and only for a reel the reader is near. `free-shipping-label=""` turns it off:
no badge and no request. The tag also shows when the page's campaign code frees
the delivery (see the offer below).

**What the campaign offers, over the video.** Top right of the video, under the
buttons, the reel says what the reader gets now: **«−25%»** when the product
shown at this second costs less than before; **«Kjøp nå og få gave»** when Vio
says the page's campaign gives it to any cart of the brand; and a countdown
**«Kampanjen slutter om»** — days, hours, minutes, seconds — to the campaign's
end date in Vio. **«Gratis frakt»** is said on the product cards under the
video, not over it: the label over the video comes only when no card of that
video says it (a video without products, or a reel with
`free-shipping-label=""`). It only repeats what Vio says:

- the gift and the free delivery need the campaign's code to give them
  with no condition (`discount.gift` / `discount.freeShipping` in the bootstrap,
  exactly `true`), and a brand whose checkout takes discounts;
- no end date, or one 100 days or more away, shows no countdown; when the time
  is up it goes away by itself;
- a reel in the article that has not started shows the campaign's labels, not a
  product's percentage.

**The gift with its product.** When Vio also says WHICH product the gift is
(`discount.giftProductId` in the bootstrap, a product id), the gift's label
becomes the head of a small card that shows it: its photo, its name, what it
costs — struck — and **«Gratis»**. The reel asks the brand's catalogue for that
product once (not at all when one of its videos sells it); until it arrives, or
if the catalogue does not have it, the label stands alone. Vio can turn the
card off per reel — `"giftProduct": false` in the reel's `player` (in the
page's player, the first reel of the page decides, as for the hints): the
label alone, as before. A Commerce that does not send the product changes
nothing.

The labels take no touch (a tap goes through to the video) and never cover the
buttons, the count of videos or the cards: on a narrow or short reel the
gift's product is dropped first (a block 322 px wide or less, a full-screen
player 639 px tall or less; its label stays), then the countdown (322 px /
573 px), then the labels (235 px / 419 px). The same is read by a
host that draws its own with `Vio.campaignOffer(sponsorId)` →
`{ campaignId, gift, giftProductId?, freeShipping, endsAt } | null`.

A reader who asked their device for less motion starts the video themselves.
A video that has no frame after 15 s, or cannot be loaded, says so with
«Prøv igjen».

A card emits `vio:product-click` with the same detail as a `<vio-product>`
(plus `experienceId`, `videoId`, `revision` — and `cartHint`, `cartHintLabel`
when the product page is asked for the first-time hint on its add-to-cart
button, see above), so `<vio-product-detail>` opens,
the cart and the checkout are the usual ones — over the reel, also when it
covers the screen — and the video keeps playing. The cart button pauses it.

**The purchase comes with it.** A page with no `<vio-product-detail>`,
`<vio-cart>` or `<vio-checkout>` of its own gets them from the reel at the
first need (a product card, the cart button): added to `document.body`, marked
`data-vio-shell`, with the experience's `theme` tokens. The reel opens the
checkout it added when the cart or the product page ask for it
(`vio:checkout-open`), as a host would. The reel's cart button is always
there, with the number of items once there are any. What the page already has
is the page's: its own elements are used as they are and never doubled (also
when they live inside the host's own component) — they need a `z-index` above
the reel's layer (`--vio-reel-z`, 90) to open over a reel that covers the
screen, as the SDK's own have. `no-shell` leaves all of it — the three
elements and the cart button — to the page.

Attributes: `experience-id`; the slot set every element has (`vio-slot`,
`vio-scope`, `vio-campaign`, `vio-content-id`, `vio-content-title`; its kind is
`reel`); `currency` (NOK); `no-autoplay`; `cue-label` («I videoen nå»);
`products-label` («Direkte kjøp»); `sale-label` («Salg», drawn as the card's
corner ribbon; a text longer than 8 characters, or one with `{percent}` — which
becomes the discount — is a tag under the price instead);
`free-shipping-label` («Gratis frakt»; empty: none) — each of the four is what Vio says for the reel when it says it, see
below; `unmute-label` («Trykk for lyd», under the sound mark in the middle
of a reel that covers the screen), `swipe-hint-label` («Sveip opp for neste
video»), `row-hint-label` («Sveip for flere produkter»),
`product-hint-label` («Trykk for å se produktet») and `cart-hint-label`
(«Trykk for å legge i handlekurven», on the product page; the four hints a
first-time reader on a phone gets) — these five texts are the page's; Vio
does not set them, it only turns the hints on or off;
`expanded` (covers the screen; reflected,
so the page can read and set it; stays false for a reel Vio published with
full screen off); `no-shell`; `preview` (an editor's preview:
no slot is declared and nothing is reported; the product page, the cart and
the checkout open as for a reader, unless `no-shell`). The `experience`
**property** takes the API's JSON directly (an editor's preview) and skips the
fetch; giving it another one plays that one.

**Whose reel it is, its texts and its tags are decided in Vio**, not on the
page:

- **The avatar and the name** are the brand's own from its Vio profile — its
  avatar (it fills the round mark), else its logo (shown whole), else its
  initials («Vendela Kirsebom» → «VK», «Faves» → «FA») — so a change there reaches every reel without
  publishing. A reel can say another name and avatar (the editor's «Brand»,
  `brand: { name, logoUrl }` in the document), and so can one of its videos
  when it is of another brand (`videos[].brand`). What a level does not say is
  the next one's; a name without an image gets its initials, never the
  avatar of someone else.
- **The video's title** is the video's own in the editor, else the reel's.
- **The texts** — over the cards, on the product of the moment, the sale tag
  and the free delivery tag — are the editor's «Texts» (`labels: { products,
  cue, sale, freeShipping }` in the document): `null` is the attribute of the
  page (else the Norwegian default), an empty text is one that is not shown.
  `{percent}` in the sale tag becomes the discount («−{percent} %» → «−25 %»).
- **The discount tag of a product in a promotion** is the promotion itself:
  its title in the brand's badge colours, and its price, live by this
  browser's clock — it shows up and goes away by itself on a page left open,
  as on `<vio-product>`.

All of it travels with the published revision (a change reaches readers on
publish), except the brand's own profile and its promotions, which come with
the bootstrap.

**The video goes first.** Measured on a 4G phone profile (1.6 Mbps, 150 ms,
slow CPU), first visit, the first frame went from 5.0 s to 3.7 s (0.6 s on a
repeat visit), with the poster on screen at 1.9 s:

- the reel is drawn as soon as the experience is known; the products fill
  their cards when they arrive, and a page's own `experience-id` does not wait
  for the bootstrap (if the slot turns out to hold another experience, that
  one takes its place);
- until the first frame, what the page only needs later waits: the surface's
  snapshot and the code of the detail, the cart and the checkout (5 s at
  most; the bootstrap and the products come from the API meanwhile);
- the first pieces of the stream are asked for at once, not one after the
  other;
- a reel more than a screen away from the reader downloads no video until
  they get near;
- covering the screen, the next video is ready before the reader gets to it.
  Once the one on screen shows frames, the next one's start is downloaded:
  where `hls.js` plays, its first piece (about 4 s, 0.3–0.6 MB) and no more;
  where the browser's own player does (Safari, every iPhone), the video is
  started in silence below the screen and put back to rest at its first frame
  — that player decodes nothing ahead otherwise, and how much it downloads is
  its own decision. The video after that one gets the first pieces of its
  stream into the browser's cache (`hls.js` only), and a video the reader left
  downloads nothing more. After a step back it is the one before that is
  readied: the neighbour on the side the reader last moved to, one at a time
  (the video they came from is still there with its frames); a video that
  ends by itself heads on again. After the swipe, to the first moving frame: Apple's
  engine (WebKit on a Mac, iPhone profile) from 0.55 s with the wait mark to
  0.11 s without it; Chrome on the 4G profile, a reader who gives each video
  one second, six videos in a row: from 15.3 s of waiting to 11.1 s (the worst
  one from 7.2 s to 3.6 s). None of it for a reader saving data
  (`Save-Data`), with less motion, with `no-autoplay` or in a `preview`; one
  video below the other, the next block's video gets its start and no more.
  Not checked on a real iPhone;
- `video_start` says how long each reader waited (`props.startup_ms`).

Rules it keeps, so a page published once never needs republishing:

- **Revisions.** `GET /v2/experiences/:id` with the surface key, `ETag` and
  `If-None-Match`. A reader who was here before sees the revision they have
  (`localStorage`, `vio.reel.*`, one week) at once, and the service is asked
  meanwhile (always the service: the browser's cache does not answer that one). A revision published since takes its place right then — a
  fraction of a second later — as long as nothing is taken from under the
  reader: they have not touched the reel, it does not cover the screen, and
  its video has played less than 3 s. Otherwise it is stored and shown on the
  next open. Network down, or the service failing: the stored one. An
  experience the service no longer has (404: deleted, or not this surface's)
  is forgotten, and taken down under the same rule.
- **The page's campaign decides.** An experience of another campaign than the
  page's (`vio-campaign` / `data-vio-campaign` / `Vio.init({ campaignId })`)
  renders **nothing**: a console warning and an `sdk_error` with
  `error_code: reel_incompatible`. Never products of another campaign, never a
  default sponsor. A page without a campaign accepts any experience of its
  surface.
- **Declarative only.** The experience's `theme` tokens are applied as
  `--vio-*` custom properties on the element (names and values checked);
  nothing else runs. The reel reads the SDK's tokens (`--vio-font-sans`,
  `--vio-font-serif` for the title and the prices, `--vio-color-surface` and
  `--vio-color-text` for the cards) from the page, the element or the
  experience's theme. `--vio-price-font` sets the typeface of a card's price
  alone (default: the serif) — a page that wants its prices in the same sans as
  the struck price beside them sets it to its sans. Reel-only knobs: `--vio-reel-max-width` (default
  `min(420px, 100%, 86svh·9/16)`), `--vio-reel-height` (`auto`: 9:16 of the
  width), `--vio-reel-radius` and `--vio-reel-card-radius` (`0`),
  `--vio-reel-card-width` (`95.3%`, at most 384 px: one card is read at a time
  and the next peeks at the edge; the card in front, or the one the video
  shows, is whole and the others are dimmed), `--vio-reel-highlight`
  (`#c5a632`: the frame and dot of the current product, a lowered price,
  the «Salg» ribbon, the «−25%» label over the video), `--vio-reel-video-fit` (`cover`), `--vio-reel-z` (`90`: the layer of
  a reel that covers the screen).
- **Video.** Cloudflare Stream serves HLS in five qualities. Apple's browsers
  (Safari, everything on iOS) play it with their own player; everywhere else
  `hls.js` (pinned, `HLS_JS_URL`) is loaded once from the CDN, **only when a
  reel is on the page** — the bundle does not grow without one. Also in
  Chrome, which says it plays HLS by itself: its player asked for every piece
  in a row and stayed on the lowest quality. The first segment is the lightest
  one on a slow or unknown connection and a middle quality on a fast one; from
  there the measured speed decides, never above what the player draws. A plain
  file (`url` media) goes straight into `<video src>` — one quality, so it
  stalls on a slow connection: upload the video instead.
- **Analytics.** `component_impression` (products shown as `commerce.items`),
  `view_item_list` per video when it becomes the one on screen, and the usual
  `select_item`, `add_to_cart`… from the detail. All of them carry
  `context.experience_id` and `experience_revision`; the list and the product
  click also `video_id` and `video_index`. What the reader does with each
  video goes out as the **video events** below. `Vio.analytics.setInternal(true)`
  applies as everywhere.

### Shoppable reel analytics — the video events

What the reader did with each video
([ADR-0043](https://github.com/vio-live/vio-handbook/blob/main/docs/decisions/0043-analitica-del-reel.md)):
`<vio-reel>` sends them by itself. **A host with its own player (Replit)
sends the same events with the same rules** through `Vio.analytics.track`, and
the dashboard reads both alike:

| Event | When | Once per |
|---|---|---|
| `video_start` | first play of the video (`props.autoplay`: true when it started by itself, false after a tap). From `<vio-reel>` also `props.startup_ms` — how long the reader waited for the first frame, from the moment the reel wanted that video on screen — and `props.height`, the quality it started in; the event is sent with the first frame (or, if none came, before anything else of that video) | visit × video |
| `video_progress` | 25 / 50 / 75 % of its length reached (`context.videoPercent`) | visit × video × mark |
| `video_complete` | its end reached the first time (a loop wrapping from the last tenth to the first counts); `videoPercent: 100` | visit × video |
| `video_watch` | seconds actually played since the last report (`context.watchSeconds`): the advance of `currentTime`, a jump of more than 2.5 s is a seek and does not count. Sent on pause, when another video takes over, when the reel leaves the screen, when the page hides (before the analytics beacon) and every 30 s of play | — |
| `video_unmute` | the reader turned the sound on | visit × video |

A visit is the analytics session (`Vio.analytics.currentSessionId()`): a
reader who leaves the tab open and comes back in a new session starts again,
so no session carries watch time without a start.

Every one carries the experience (`experienceId`, `experienceRevision`), the
video (`videoId`, its 0-based `videoIndex`) and the attribution the reel's
other events carry (`sponsorId`, `campaignId`, `slot`, content):

```ts
Vio.analytics.track('video_progress', {
  context: {
    experienceId: 7, experienceRevision: 3, videoId: 'influencer', videoIndex: 0,
    videoPercent: 50, sponsorId: 1338, campaignId: 12, slot: 'article-192-reel',
  },
})
Vio.analytics.track('video_watch', { context: { experienceId: 7, videoId: 'influencer', videoIndex: 0, watchSeconds: 12.4 /* … */ } })
```

A product card of a host's player that emits `vio:product-click` with
`experienceId`, `revision`, `videoId` and `videoIndex` in its detail gets them
on its `select_item`, as `<vio-reel>`'s cards do.

A reel that runs an [A/B test of its player](#ab-test-of-the-player--two-halves-of-the-readers-each-with-its-own)
adds `experimentId` and `variantId` to every one of these, and sends
`experiment_exposure` once per page view when the reader's half is chosen.

React: `import { VioReel } from '@vio-live/web-sdk/react/reel'` (its own entry,
so an app without a reel does not carry it; `onProductClick`,
`onReelExpanded`).

## Studio — the editor of Vio reel experiences

The **editor** of the experiences `<vio-reel>` plays, as web components, in its
own entry: `@vio-live/web-sdk/studio`. There is ONE editor: Vio's dashboard and
a publisher's CMS mount the same elements. A publisher only connects it — no
editing code of its own.

What an editor does with it: the title; the videos in order (upload a file —
it goes straight to the video provider, with progress — or paste an https
URL; rename, reorder, remove); per video, the products from the sponsor's
catalogue (search by name or SKU, up to 12, reorder, an optional replacement
image with a focal point) and the cues («this product is on screen from second
N», added at the player's current time, up to 60); how the reel uses the
screen («Player»: full screen, opened on load or when the reader reaches it,
or standard — and, where the host allows it, an A/B test of two of them — and
whether a reader gets the first-time hints); a few theme tokens; save
the draft (the button or Ctrl/⌘ S); preview it in the real `<vio-reel>`;
publish; restore an earlier revision; delete.

### The three steps for a publisher

**1. Your server asks Vio for an editor session.** It holds the surface's
**management key** (Vio dashboard → the surface). That key can change and
delete every experience of the surface, so it never reaches a browser; what
the browser gets is a short-lived session (one hour by default, 1 min – 8 h),
optionally scoped to one campaign, that dies at once when the key is rotated.

```ts
// Node 18+, behind your CMS login. SERVER ONLY — never import this from page code.
import { createEditorSession } from '@vio-live/web-sdk/studio/server'

app.post('/cms/vio-session', requireEditor, async (_req, res) => {
  const session = await createEditorSession({
    managementKey: process.env.VIO_MANAGEMENT_KEY!,
    environment: 'production', // or apiBase: 'https://…'
    campaignId: 12,            // optional: only this campaign
    // ttlSeconds: 3600,
  })
  res.set('Cache-Control', 'no-store').json({ token: session.token, expiresAt: session.expiresAt })
})
```

**2. Your page hands that session to a transport.** Give it a function, not a
token: when the session runs out mid-edit the transport asks again by itself
and repeats the request, once.

```ts
import { createSessionTransport } from '@vio-live/web-sdk/studio' // also registers the elements

const transport = createSessionTransport({
  session: () => fetch('/cms/vio-session', { method: 'POST' }).then((r) => r.json()), // { token } or a string
  // apiBase / environment: default to the ones of Vio.init() on this page
})
```

**3. Mount the element.**

```html
<vio-reel-studio campaign-id="12" lang="nb"></vio-reel-studio>
<script type="module">
  document.querySelector('vio-reel-studio').transport = transport
</script>
```

`<vio-reel-studio>` lists the campaign's experiences (title, draft or
published, how many videos), creates one (a title, and the editor opens) and
shows the editor in place, with Back. To edit ONE experience on a page of your
own, mount `<vio-reel-editor experience-id="7">` with the same `transport`.

| | `<vio-reel-studio>` | `<vio-reel-editor>` |
|---|---|---|
| `transport` (property, required) | ✓ | ✓ |
| `campaign-id` | the campaign listed and created in | — |
| `experience-id` | the experience that is open (0 = the list) | the experience to edit |
| `slots` (property) | handed to the editor | `[{ id, name, displayName }]`: shows a **Placement** selector that sets the experience's slot. Absent: no placement at all |
| `lang` | `en` (default) or `nb` | same |
| `allow-experiments` | handed to the editor | «Player» offers a third choice, **«A/B test»**. Absent (a publisher's CMS): «Full screen» and «Standard» only |
| `no-close` | — | hides Back |

**`allow-experiments`** is for Vio's own dashboard: tests are set by the Vio
team. With it, «A/B test» splits the reel's readers 50/50 in two halves, each
set to «Full screen (on load)», «Full screen (when reached)» or «Standard»
(a new test starts with A = full screen on load, B = standard). It is part of
the draft (`draft.experiment`), saved and published like the rest, and a
revision's line in the history says what each half got. The split has no
control: `weight` is always 50 and 50. Changing what a half gets starts
**another test, with a new id** (`ab-<date>-<six characters>`), so the
results of two comparisons never mix; going back to the saved halves is the
saved test again. Choosing «Full screen» or «Standard» ends the test. The
preview of a draft that runs a test shows one half at a time (buttons «Half
A» / «Half B»). An editor **without** the attribute leaves a running test as
it is — it says that one is running and saving keeps it. Needs a campaigns
service that knows `experiment` (an older one drops the field: the test is
not saved and the editor shows «Full screen» again after the save). **The
service takes a test only from a Vio-team account**: a draft saved with a
publisher's or a brand's account, a management key or an editor session keeps
the test it had — it cannot add, change or remove one, and saving the draft it
read, test included, never fails.

**«First-time hints»**, a switch under those choices in every editor
(`draft.player.hints`): on by default; off, the reel shows a reader no finger
hints. It is one setting for the whole reel — in an A/B test, for both halves
— and changing it neither ends a test nor starts another.

The **preview** is the real `<vio-reel>` with the draft the service resolved,
so it needs the SDK on the page: `Vio.init({ apiKey })` with the surface's
**public** key (the studio loads `@vio-live/web-sdk/ui` by itself the first
time a preview opens, if the page has not). Without `Vio.init()` the preview
says so; everything else works. The preview's reel declares itself as the slot
`vio-studio-preview`, and — as any reel — reports analytics if the page
started them: do not call `Vio.analytics.start()` on an editing page.

The reel in that dialog is for looking: a product card opens nothing there
(the product page, the cart and the checkout would open under the dialog). For
a preview one can buy from, take `vio-studio-preview` — it is cancelable — and
show the draft on a page of your own: a `<vio-reel preview>` with the draft
(`GET …/:id?preview=draft`) as its `experience`. There a product card opens
the product page, and the cart and the checkout follow, as for a reader.

### Events

Bubbling and composed, on both elements:

| Event | When | `detail` |
|---|---|---|
| `vio-studio-saved` | the draft was saved | `{ experienceId, version, experience }` |
| `vio-studio-published` | readers get another revision: a publish, or an earlier one restored | `{ experienceId, revision, restored, experience }` |
| `vio-studio-deleted` | the experience was deleted | `{ experienceId }` |
| `vio-studio-close` | the editor asked to leave: Back (unsaved changes already confirmed) or after deleting | `{ experienceId, reason: 'back' \| 'deleted' }` |
| `vio-studio-preview` | Preview was pressed (the draft is saved). **Cancelable**: `preventDefault()` and the dialog does not open — the host shows its own preview | `{ experienceId }` |
| `vio-studio-error` | the service or the network refused something | `{ action, experienceId, error: { status, code, message, details } }` — `action`: `load`, `save`, `publish`, `rollback`, `delete`, `media`, `catalog`, `preview`, `list`, `create` |

### What it guarantees

- **Nothing is saved by itself**, and Preview / Publish act on the *saved*
  draft (they wait for a save).
- **Two editors never overwrite each other silently.** Every write carries the
  version that was read; when someone else saved first (`409
  EXPERIENCE_STALE`) the editor says so and offers to reload. Writing over the
  other version only happens when the editor explicitly chooses to.
- **Problems are shown at the field**: the draft is checked against the
  service's limits before it is sent, and what the service still refuses is
  shown where it applies.
- **A video file readers are watching is never deleted**: removing a video
  "and its file" only deletes the file when no published revision plays it
  (the service refuses it too: `409 MEDIA_IN_USE`).
- **Every video is streaming.** An uploaded file goes straight from the
  browser to the video provider; a file given by its address («Paste URL») is
  copied there by Vio. Both come back in five qualities that adapt to each
  reader's connection. Only an HLS manifest (`.m3u8`, streaming already) is
  used as it is. Where the service has no streaming, a pasted file stays at
  its address and the editor says it plays in one quality.

### Language and look

`lang="nb"` gives Norwegian Bokmål; anything else, English. The look is
neutral and follows the page's `--vio-*` tokens when there are any
(`applyVioTheme`), from ~360 px of width (it answers to the element's width,
not the window's). Studio-only knobs: `--vio-studio-accent` (primary buttons),
`--vio-studio-danger`, `--vio-studio-ok`, `--vio-studio-z` (stacking level of
its dialogs and preview, default `10000`).

### Another door: your own transport

The elements talk through a `StudioTransport` — one method,
`request({ method, path, query?, body?, ifMatch? })`, with `path` relative to
the experiences root. `createSessionTransport` is the one for a publisher's
CMS; Vio's dashboard writes its own over its bearer-token fetch
(`createFetchTransport({ root, headers })` does it in three lines). The same
operations are available from code as `new StudioClient(transport)`, and a
failure is a `StudioError` with `status`, `code` and `details`.

Dev demo: `npm run dev` → `/studio.html` (`examples/studio.ts` says how to get
a session for it).

## Sponsor identity — name and logo

The elements say **who sells**: the sponsor's (brand's) display name and logo.

| Where | What it shows |
|---|---|
| `<vio-product-detail>` | a small brand header at the top of the detail — the logo (the name as its `alt`), or the name — for the sponsor the product was fetched with |
| `<vio-checkout>` header | «Du handler hos ‹logo \| name›» — the checkout's sponsor («Du har handlet hos …» over a provider's own receipt) |
| `<vio-checkout>` confirmation | «Takk for bestillingen! Du har handlet hos Careless.» next to the order number, with the logo above when there is one |
| `<vio-cart>` / carousel | the sponsor label over a sponsor's lines, the `retailer` line of a carousel's cards (by name) |

No logo → the name. A logo that fails to load → the name. Nothing known → nothing
(the product detail shows no header; the confirmation keeps «Takk for bestillingen!»
without the sentence). The marks are styled with the `--vio-*` tokens and exposed as
`part="sponsor"` (`vio-checkout::part(sponsor)`).

**One rule.** `Vio.sponsorIdentity(sponsorId, { checkoutId? })` answers
`{ id, name, logoUrl, avatarUrl } | null` — and every element uses it:

1. the live bootstrap's sponsor blocks: the config's `primarySponsor` and
   `secondarySponsors`, then every `campaigns[]` entry's primary and secondaries,
   first match (a surface with no active campaign still names its channel brands);
2. when the bootstrap does not know the id (not loaded yet, a redirect return): what
   this tab remembered of the checkout — when the SDK creates a checkout it keeps
   `checkoutId → { sponsorId, name, logoUrl }` in `sessionStorage`
   (`vio.checkoutSponsor.v1`, the last 20 checkouts; it works, for that page,
   without storage) — then the latest remembered checkout of that sponsor;
3. the cart's `sponsorName`;
4. `null`.

With only `{ checkoutId }` the sponsor is the one remembered for that checkout. URLs
are kept as given; an empty `logoUrl` is `null`. `sponsorIdentityFrom(bootstrap,
sponsorId)` is the pure step 1, exported from `/core`.

**From the checkout, never from the page.** In the checkout and on its confirmation
the sponsor is the **checkout's** — the cart's sponsor, the one the order is with —
from the checkout state or the return URL (`vio_sponsor`, `checkout_id`), never
`Vio.attribution()`: an article of one brand may sell another brand's product. Back
from Vipps the confirmation names the brand from the memory at once, or from the
bootstrap as soon as it lands (the thanks is shown first, the name follows).

**For hosts.** `vio:checkout-open` and `vio:payment-success` carry
`sponsor: { id, name, logoUrl }` in their detail when it can be named (the key is
absent otherwise), and `Vio.checkout.getOrderReference(checkoutId, sponsorId?)`
answers `{ orderNumber, buyerRef, sponsor? }` by the same rule. The SDK cleans its
return parameters from the URL once it has used them, so its own confirmation does
not come back on a reload — a host that wants a confirmation page that survives one
keeps the two ids in its own URL and asks again:

```ts
// On the purchase: keep what the confirmation needs in YOUR url.
document.addEventListener('vio:payment-success', (e) => {
  const d = (e as CustomEvent).detail
  const checkoutId = String(d.checkoutId ?? d.orderId ?? '')
  history.replaceState(null, '', `/takk?checkout=${checkoutId}&sponsor=${d.sponsorId ?? ''}`)
  render(d.sponsor)
})

// On /takk (also after a reload, or in another browser):
const params = new URLSearchParams(location.search)
const ref = await Vio.checkout.getOrderReference(params.get('checkout') ?? '', Number(params.get('sponsor')) || undefined)
render(ref.sponsor, ref.orderNumber) // waits for Vio.init (up to 2 s) and the bootstrap; never throws

function render(sponsor?: { name: string; logoUrl: string | null }, orderNumber?: number | null) {
  // «Takk for bestillingen! Du har handlet hos {sponsor.name}.» — the logo when sponsor.logoUrl
}
```

## Theming

Every component reads its colors and fonts from `--vio-*` CSS custom properties
(shadow DOM inherits these from the light DOM, so this reaches every component,
including the Apple Pay/Klarna/Vipps panels). `applyVioTheme` is the one
supported way to override them — don't set `--vio-*` properties by hand, and
don't rely on the internal variable names staying stable across versions:

```ts
import { applyVioTheme } from '@vio-live/web-sdk/ui' // or '/react'

applyVioTheme({
  colorAccent: '#0044ff',
  colorText: '#111111',
  fontSerif: '"Playfair Display", Georgia, serif',
  fontSans: '"Inter", sans-serif',
})
```

A curated set on purpose — colors + fonts, not the full internal token list
(spacing/radius/sizes stay implementation detail). Call it again any time
(e.g. after a user picks a different brand color in a settings UI) — pass
`null`/`undefined` for a key to revert it to the SDK default instead of
leaving a stale override behind:

```ts
applyVioTheme({ colorAccent: null }) // back to the default #c14a3b
```

By default it sets the override on `document.documentElement` (`:root`, the
whole page). Pass a second argument to scope it to one element instead —
useful if you show multiple differently-branded sponsors on the same page:

```ts
applyVioTheme({ colorAccent: '#ff6600' }, document.getElementById('sponsor-2'))
```

### Layout of the detail, cart, checkout and confirmation (0.28)

Beyond colors and fonts, the layout a host needs to fit its design is public too —
**one key in `applyVioTheme`, one `--vio-*` property behind it**. Our demo, Replit and
Vev's Config block set the same keys, so a page looks the same in the editor, the
preview and published. Set them with `applyVioTheme` (preferred) or as CSS on `:root`
or on the element (`vio-product-detail { --vio-detail-logo-height: 48px; }`).

| `applyVioTheme` key | Property | Default | What it does |
|---|---|---|---|
| `detailWidth` | `--vio-detail-width` | `440px` | Detail panel width (desktop) |
| `detailPaddingX` | `--vio-detail-padding-x` | `24px` | Side padding of the detail |
| `detailLogoHeight` | `--vio-detail-logo-height` | `44px` | Selling brand's logo, top left beside ✕ (width keeps its proportions; the name when there is no logo; a square logo — a mark — gets the name beside it) |
| `detailLogoZoom` | `--vio-detail-logo-zoom` | `1` | Zoom inside the logo's box: `1.8` crops the white around a mark in a square file |
| `detailTitleSize` / `detailPriceSize` | `--vio-detail-title-size` / `--vio-detail-price-size` | `26px` / `24px` | Name and price |
| `detailImageFit` | `--vio-detail-image-fit` | `cover` | `cover` = fills the box, crops the overflow; `contain` = whole image, bars where shapes differ |
| `detailImageAspect` | `--vio-detail-image-aspect` | `4 / 5` | One proportion for every image, so the panel never jumps: `1 / 1`, `3 / 4`… or `auto` (each image its own) |
| `detailImageMaxHeight` | `--vio-detail-image-max-height` | `85vh` | Cap on the main image's height |
| `detailImageZoom` | `--vio-detail-image-zoom` | `1` | Zoom; e.g. `1.15` crops a white margin baked into the file |
| `detailImageInset` | `--vio-detail-image-inset` | the padding | Side margin of the image; `0` = edge to edge |
| `detailImageBg` | `--vio-detail-image-bg` | muted surface | Behind the image |
| `detailThumbSize` / `detailThumbGap` | `--vio-detail-thumb-size` / `--vio-detail-thumb-gap` | `64px` / `8px` | Thumbnails — always one row: swipe on touch, arrows with a mouse, the selected one kept in view |
| `detailThumbRadius` / `detailThumbActiveColor` | `--vio-detail-thumb-radius` / `--vio-detail-thumb-active-color` | `0` / text color | Thumbnail corners, selected border |
| `detailOptionHeight` / `detailOptionGap` | `--vio-detail-option-height` / `--vio-detail-option-gap` | `36px` / `6px` | Size / option buttons (height is also their min width) |
| `detailOptionRadius` / `detailOptionWrap` | `--vio-detail-option-radius` / `--vio-detail-option-wrap` | `0` / `wrap` | `nowrap` = one line that scrolls sideways |
| `detailButtonHeight` / `detailButtonRadius` | `--vio-detail-button-height` / `--vio-detail-button-radius` | `52px` / `0` | Quantity stepper and «Legg i handlekurv» |
| `detailBuyPosition` / `detailBuyShadow` | `--vio-detail-buy-position` / `--vio-detail-buy-shadow` | `static` | `sticky` pins the buy zone (Vipps, quantity, add to cart) to the bottom of the panel while scrolling |
| `cartWidth` / `checkoutWidth` | `--vio-cart-width` / `--vio-checkout-width` | `440px` | Drawer widths (desktop) |
| `confirmLogoHeight` / `confirmTitleSize` / `confirmCheckBg` | `--vio-confirm-logo-height` / `--vio-confirm-title-size` / `--vio-confirm-check-bg` | `40px` / `24px` / green | The confirmation |
| `redirectBg` / `redirectSpinner` | `--vio-redirect-bg` / `--vio-redirect-spinner` | translucent white / Vipps orange | The «Åpner Vipps …» overlay |
| `vippsCartPayment` | `--vio-vipps-cart-payment` | `express` | What the Vipps button of `<vio-cart>` and `<vio-product-detail>` pays when the cart has lines: `express` = Vipps Express for the sponsor's whole cart; `checkout` = our checkout with Vipps preselected (0.31–0.34). See [The hand-over to Vipps](#the-hand-over-to-vipps-028) |

Also settable as CSS only: `--vio-detail-logo-max-width` (`220px`), `--vio-detail-image-position`,
`--vio-detail-image-radius`, `--vio-detail-thumb-fit` (`cover`), `--vio-detail-thumb-border-width`,
`--vio-detail-option-padding-x` (`12px`), `--vio-detail-option-font-size`, `--vio-detail-buy-gap`,
`--vio-detail-buy-padding`, `--vio-detail-buy-bg`, `--vio-detail-info-gap`, `--vio-detail-gallery-gap`,
`--vio-detail-title-weight`, `--vio-detail-price-weight`, `--vio-confirm-logo-max-width`,
`--vio-confirm-title-weight`, `--vio-confirm-text-size`, `--vio-redirect-color`, `--vio-redirect-font`,
`--vio-detail-seller-note-size` (`12px`), `--vio-detail-seller-note-align` (`center`).

**`::part` names**, for what the properties do not cover:

- `<vio-product-detail>`: `topbar`, `sponsor`, `close`, `gallery`, `image`, `thumbs`, `thumb`
  (+ `thumb-active`), `thumbs-arrow`, `info`, `brand`, `title`, `price`, `delivery-note`
  (`delivery-shipping`, `delivery-withdrawal`), `stock`, `buy`, `buy-options`, `option-group`,
  `option-label`, `option-chosen`, `option-prompt`, `options`, `option` (+ `option-selected`),
  `buy-pending`, `buy-vipps`, `vipps-note`, `quantity-row`, `add-to-cart`, `seller-note`,
  `seller-terms`, `seller-refund`, `description`, `highlights`, `highlight`, `shipping-returns`,
  `slide`, `image-dots`, `carousel-arrow`, `added-toast` (`added-toast-checkout`,
  `added-toast-continue`).
- `<vio-cart>`: `cart-shipping`, `cart-total`, `cart-discount` (the «Rabatt» row), `cart-notice`,
  `cart-gift-note`, `cart-savings` («Du sparer»); a gift line: `cart-gift-line`, `cart-gift-badge`,
  `cart-gift-meta`; «Dine rabatter»: `discount-list`, `discount-list-heading`, and — with a gateway that lists
  the codes one by one — `discount-pills`, `discount-pill` (+ `discount-pill-gift`, `discount-pill-shipping`,
  `discount-pill-code`, `discount-pill-promotion`), `discount-pill-title`, `discount-pill-value`,
  `discount-pill-remove`, `discount-none`.
- `<vio-checkout>`: `sponsor`, `confirmation`, `confirm-title`, `confirm-sponsor`, `confirm-details`,
  `summary-discount`, `summary-gift-note`, `confirm-discount`.
- `<vio-product-detail>` and `<vio-cart>`, for a brand paid with Kustom: `payment-marks` (the strip
  of logos), `payment-mark` (each logo), `payment-marks-provider` (Kustom's mark).
- Both, on a line that costs less than it did (a price cut or a discount code): `line-list-price`
  (struck through), `line-net-price`; and the
  «Rabattkode» field: `discount-field`, `discount-input`, `discount-apply`, `discount-code`,
  `discount-remove`, `discount-error`; and `vipps-only-note` (only Vipps with a code on the
  cart).

```css
vio-product-detail::part(add-to-cart) { letter-spacing: 0; text-transform: none; }
vio-product-detail::part(option-selected) { background: #2b2b2b; }
```

**The detail's order:** the selling brand top left; the images (thumbnails, or a carousel);
name and stock on one line, the price; the buy zone — the sizes (none preselected; every buy
button asks «Velg størrelse» first), «Frakt fra X · 14 dagers angrerett», **Vipps first** (when
the channel has it), quantity + «Legg i handlekurv», the other ways to pay, and under them «Du
handler direkte hos {brand}.» (the product's brand, never the article's) with links to the
brand's «Kjøpsvilkår» and «Angrerett og retur» when it gave them (the sponsor block's
`termsUrl` / `refundPolicyUrl`, https only, new tab); the brand's promises; «Beskrivelse»; and
«Frakt & retur». The same order on every screen.

### What comes into the open cart or checkout comes in softly

A cart is drawn with what the browser knows and then the server answers: the campaign's codes, the gift a
code gives, what the discount takes off, the shipping. Each of those used to appear at once and push the rest
of the sheet down in one jump. Since this version, **in a cart or a checkout that is already on screen**:

- a **row** — a line (the gift), «Dine rabatter», a discount, saving or shipping row, a notice or an error,
  the shipping options — opens to its height while it fades in (0.28 s): what is under it glides down;
- a **mark** inside a row that was there — a pill beside the others, a line's new price — and the buttons to
  pay only fade in (0.22 s).

Only what is *added*: the sheet's own way in is its first paint, a whole new screen of the checkout is drawn at
once, and what leaves, leaves as before. Never a payment provider's own frame. A reader who asked their device
for less motion gets everything as before, and so does a browser without `Element.animate`. There is nothing to
set and no style is left on the elements (`src/ui/soft-entrance.ts`; the lists of what comes in softly are in
`vio-cart.ts` and `vio-checkout.ts`).

### Options of the detail and the product cards (0.32)

Every one is off or as before unless the host sets it: per element (attribute), or for the
whole page through `applyVioTheme` (theme key → custom property). The element wins.

**`<vio-product-detail>`**

| Attribute | Theme key | Values | What |
|---|---|---|---|
| `gallery` | `detailGallery` | `thumbs` (default) · `carousel` | `carousel`: every photo in one swipeable row with a dot per photo, no thumbnails — less height. `detailCarouselPeek` (`--vio-detail-carousel-peek`) shows the edge of the next one |
| `description-mode` | `detailDescriptionMode` | `preview` (default) · `folded` · `open` | «Beskrivelse»: the first lines fading out + «Les mer» (`detailDescriptionPreviewLines`, `3`); only the heading until a tap; or all of it |
| `description-label` | — (`Vio.configureDetail({ descriptionLabel })`) | text, default `Beskrivelse` | Heading of the description fold, e.g. `Produktbeskrivelse` |
| `highlights` | — | `[{ icon, title, text }]` (JSON) | The brand's promises under the buy zone. By default the brand's own (dashboard Settings → Brand, sponsor block `highlights`); this list replaces them on the page. Icons: `plane heart shirt truck return leaf star shield mailbox home pin clock`, or an image URL. `detailHighlightsDisplay: 'none'` hides the strip |
| `delivery-time` | — | text, e.g. `2-5 virkedager` | «Leveringstid …» in «Frakt & retur» for a brand whose rates do not say it (each rate's own text in Commerce — «Leveringstid 1-5 dager» — wins) |
| `size-guide-url` | — | absolute https URL | A «Størrelsesguide» link beside the size option's name («Størrelse», «Str.», «Size», «Storlek», «Taille», «Größe» — alone or first, as in «Størrelse EU»), opening in a new tab (`rel="noopener noreferrer"`, tracked as `cta_click` `size_guide`). Not https, or no size option: nothing. None by default |
| `cart-hint` | — | present · absent (default) | Asks for the **first-time hint on «Legg i handlekurv»**: a finger that presses the button, with the text above it. While it is set and a product is open on a touch screen (`pointer: coarse`), the hint comes up after a short pause (0.3 s) whenever the button can be pressed (in stock, its options chosen) and is in view, with no finger on the page and the page at rest or gliding to a stop — a scroll let go does not hold it back once it is slow; it stays 3.5 s, a touch takes it away, and one taken away before it could be read (1.5 s) comes back after the next pause, three times at most. A drawing over the button: it takes no touch, a screen reader does not hear it, it is no `cta_click`, and it is drawn still for a reader who asked for less motion. **The element takes the attribute off again** once the hint has been read, the shopper added to the cart while it showed, it came up for the third time, or the product page closed — one ask is for one product. `vio:cart-hint` (bubbles, composed; React: `onCartHint`) says how it went: `detail.state` is `shown`, `read`, `added` or `dismissed` (taken away unread), with `productId` and `sponsorId`. Who has seen it is not kept by the element — whoever asks remembers: `<vio-reel>` asks by itself with its card's click (`cartHint` in `vio:product-click`) and keeps `vio.reel-hint.cart`, see [Shoppable video](#shoppable-video--vio-reel). Not set: nothing of it exists |
| `cart-hint-label` | — | text, default `Trykk for å legge i handlekurven` | The text of that hint. Empty: the finger alone |
| `pinned-buy` | — | present · absent (default) | **Pins quantity + «Legg i handlekurv», and «Kjøp nå med Vipps» under them, to the bottom of the product page**: they leave the buy zone and stay at the lower edge of the panel while the shopper reads and scrolls (they rest at the end of the page when they get there), so the buttons are in view from the moment the page opens — on a phone they are below the photo otherwise. Each is drawn once: the same parts (`quantity-row`, `add-to-cart`, `buy-vipps`), the same clicks, inside `::part(buy-bar)` — the row first, Vipps under it (a brand without Vipps: the row alone). The other ways to pay, and what the page says about Vipps, stay in the buy zone; a picker that still needs a choice comes to the middle of the page when a button is pressed. With `gallery="carousel"` the row's dots are under the pinned buttons when the page opens on a phone: `--vio-detail-carousel-peek` shows the edge of the next photo. `<vio-reel>` asks for it by itself for the products its cards open (`pinnedBuy` in `vio:product-click`): that ask is for the product the click opens, and the attribute is not set by it. Absent: the row is in the buy zone, under Vipps, as always |
| `show-offer` | — | present · absent (default) | **The look of a product a reel opens, with what the page's campaign offers.** Over the photo: top left (`::part(offer-badges)`) «−25%» when the price is lower than before; bottom left, above the dots of a gallery that has them (`::part(offer-badges-bottom)`, also `offer-badges`), «Gratis frakt» and «Kjøp nå og få gave» when Vio says the campaign gives them to any cart of the brand; at the end of the price row a countdown «Kampanjen slutter om» to the campaign's end date (none without a date, or with one 100 days or more away; it leaves by itself when the time is up). The photos take the full width, one per swipe, with dots that can be tapped. With `pinned-buy`: «Kjøp nå med Vipps» is **above** quantity + «Legg i handlekurv» in the pinned bar; the photo takes the height the screen leaves (4:5 at most, 240 px at least, shown whole) so the name, the price, the countdown and the delivery line are in view when the page opens; and the first-time hint of `cart-hint` sits above the whole bar, covering no button. Drawn whenever the page's campaign has something to say to the brand's shopper now — a gift or free shipping its codes give any cart of the brand, or a countdown to its end — whichever card opens the product, the reel's or the page's own; a reel's card asks for it besides (`showOffer: true` in the detail of its `vio:product-click`), and the attribute draws it for every product. Else the page's own look. The data is `Vio.campaignOffer(sponsorId)`, see [the reel](#shoppable-video--vio-reel) |
| `carrier-logos` | — | `{ "Bring": "https://…" }` (JSON) | Carrier logos by the name the rate starts with («Bring - Pakke i postkasse»), for rates without their own logo in Commerce (`logo_url`, which wins); otherwise a line icon by the kind of delivery |
| `vipps-cart-payment` | `vippsCartPayment` | `express` (default) · `checkout` | «Kjøp nå med Vipps» when the brand's cart already has lines: the product is added and the **whole cart** goes to Vipps Express (no line under the button says so since 0.57.0); or (`checkout`) the checkout opens first, Vipps preselected. Also on `<vio-cart>` (its Vipps button) |
| — | `detailShippingReturnsDisplay` | `block` (default) · `none` | «Frakt & retur»: one row per carrier (logo or icon, carrier, how it delivers, price), the delivery time, the right of withdrawal and the brand's pages |
| — | `cartHighlightsDisplay` | `grid` (default) · `none` | The brand's promises in the cart, under the ways to pay |
| — | `paymentMarksDisplay` | `flex` (default) · `none` | The payment logos under the buy buttons of a brand paid with Kustom, in the detail and the cart — see [Price cuts and payment logos](#price-cuts-and-payment-logos--said-before-the-buy-button-042) |

The sheet closes with a pull down from its top bar, or from anywhere while its content is at the top.

**`<vio-product-carousel>`** (and its cards, `<vio-product>`)

| Attribute | Theme key | Values | What |
|---|---|---|---|
| `layout` | `carouselLayout` | `carousel` (default) · `list` | `list`: one card under the other, as wide as the column (`--vio-carousel-list-max-width`, `480px`) |
| `show-description` | — | boolean | Each card shows its product's description (`cardDescriptionLines`, `4`) |
| `descriptions` | — | `{ "<productId>": "text" }` (JSON) | The editor's own text for a product, over the catalogue's — shown even without `show-description`; `""` (or only an invisible character, `\u200B`) hides that one. A text that starts with a label in brackets, `"[Bestseller] Myk ull"`, puts «Bestseller» on the card's image — top left, under the brand's promotion badge when there is one — and the rest under the name; `"[Bestseller]"` alone is the label with no text. A label is 1–24 characters, otherwise the text shows as it is; brackets with only an invisible character in them are dropped. Only the editor's text: the catalogue's is never read this way |
| `button-style` | — | `icon` (default) · `bar` · `hidden` | The buy button: the round bag on the image, a full-width «Kjøp» bar under the price (as the Vev card), or none. Both add to the cart, or open the product when it has sizes |
| `button-label` | — | text, default `Kjøp` | The bar's text («Kjøp · 2» once two are in the cart) |

A host drawing its own `<vio-product>` sets the label with `badge="Bestseller"` (empty: none).

Card look, by theme key (custom property): `cardFont`, `cardBorder`, `cardImageAspect`,
`cardImageFit`, `cardImageBg`, `cardImagePadding`, `cardMetaPadding`, `cardPriceFont`,
`cardAccent`, `cardBarRadius`, `cardDescriptionLines`, `cardRetailerOrder` (`-1` lifts the seller
line above the name). CSS only: `--vio-card-border-hover-color`, `--vio-card-add-size`,
`--vio-card-add-icon-size`, `--vio-card-brand-{size,tracking,weight,color,gap}`,
`--vio-card-name-{font,size,weight,gap}`, `--vio-card-price-{size,weight,gap}`,
`--vio-card-retailer-{display,size,tracking,weight,color,margin}`,
`--vio-card-description-{size,color,gap}`, `--vio-card-accent-text`, `--vio-card-label-{bg,color,radius}`
(the editor's label; the promotion badge's look by default), `--vio-card-badge-{offset,gap}` (where the
badges sit and the space between them).

### Reviews, fit and material — what the shop says of the product

A product imported from the brand's shop may carry its reviews and specs: `review_rating` (the
average, 0–5), `review_count`, and `specs` (`{ fit, material, size_insight: 'small' | 'true' | 'large' }`).
The SDK asks for them with the products and draws them where they help; a product without them —
every product of a gateway that predates them — looks as before.

- **Cards** (`<vio-product>`, the carousel's and the list's): «★ 4,4 (133)» under the name, from 5
  reviews. The carousel sets it; a host drawing its own cards sets `review-rating` and `review-count`.
- **Product page**: five stars filled to the rating and «4,4 · 133 anmeldelser» under the title (from
  the first review); «Stor i størrelsen» / «Liten i størrelsen» / «Normal i størrelsen» under the size
  pills; «Passform: …» and «Materiale: …» right before «Beskrivelse» — and there «Størrelse: Stor i
  størrelsen» for a product without a size picker. A material of exactly 200 characters (where the import
  cuts it) ends in «…».
- **Language**: these texts follow the page's locale (`vio.locale` / `__VIO_LOCALE__`): Norwegian (the
  default), English, Swedish and Danish; the numbers too («4,4» / «4.4»).
- **Look**: the stars take the text colour; `--vio-rating-color` changes it, `--vio-rating-gap` the
  space between them. Card line: `--vio-card-rating-{size,color,gap}`; product page:
  `--vio-detail-rating-size`. Parts: `rating`, `size-insight`, `product-facts`.

The product page also leaves out the picker of an option with **a single value that is not a colour
or a size** (by name, in English, Norwegian, Swedish and Danish: `color`, `colour`, `farge`, `färg`,
`farve`, `size`, `størrelse`, `storlek`, `str.`, `taille`, `größe`; a size may have more words after it) — a «Season» whose only value is «26-4» is a label of
the shop's, not a choice. It is still chosen: the variant added is the same as before.

### Section order and layout tracking (0.34)

The sections of `<vio-product-detail>` **below the gallery** can be put in any order, and the
layout the shopper really saw travels with every event of the funnel — so a host can run an
experiment on the product page and read its conversion. The header (selling brand + close) and
the gallery stay where they are. Without any configuration nothing changes.

```js
// The whole page (every detail open now and later):
Vio.configureDetail({
  layout: {
    id: 'pdp-sizes-first',        // required
    revision: '3',
    sections: ['title', 'stock', 'price', 'options', 'purchase', 'description', 'shippingReturns'],
    experimentId: 'pdp-2026-11',  // optional
    variantId: 'B',               // optional — the experiment variant
  },
})
Vio.configureDetail({ layout: null }) // back to the default

// One element (wins over the page): the property, or the attribute as JSON.
detail.layout = { id: 'pdp-b', revision: '1', sections: ['price', 'title', 'options', 'purchase'] }
// <vio-product-detail layout='{"id":"pdp-b","revision":"1","sections":["price","title","options","purchase"]}'>

detail.appliedLayout   // what this detail applies
Vio.detailLayout()     // what a detail without its own layout applies (the page's or the default)
```

**Section ids**

| Id | What |
|---|---|
| `brand` | The product's brand line (`.brand`) |
| `title` | The product name |
| `stock` | «På lager» / «Kun 2 igjen i M» (1–3 units the feed reports for the chosen variant) / «Utsolgt» |
| `price` | Price + compare-at price |
| `options` | The size / option groups and their prompt («Velg størrelse») |
| `purchase` | The SDK's buy group, never split: «Frakt fra…», Vipps / Apple Pay / the other ways to pay, quantity + «Legg i handlekurv», «Du handler direkte hos …» and the terms links |
| `highlights` | The brand's promises |
| `description` | «Beskrivelse» |
| `shippingReturns` | «Frakt & retur» |

Default order — exactly the DOM before 0.34: `brand, title, stock, price, options, purchase,
highlights, description, shippingReturns` (title and stock on one row; the options inside the
buy zone; highlights, description and «Frakt & retur» after it).

**Rules**

- Ids, `revision`, `experimentId`, `variantId`: strings of at most 64 characters of
  `[A-Za-z0-9._:-]`. An invalid `id` (or `sections` that is not an array) ignores the layout, with
  one `console.warn`; an invalid `revision` / `experimentId` / `variantId` is treated as absent.
- Unknown section ids are ignored; a duplicate: the first wins.
- Essentials — `title`, `price`, `options`, `purchase` — are appended in that order when missing.
  Any other section left out is not rendered.
- `title` immediately followed by `stock` keep today's single row; otherwise each is its own block.
  A run of `title` / `stock` / `price` is one `.headline` block.
- `options` immediately before `purchase` render inside the buy zone (`.buy`), as today — so a
  sticky buy zone still holds them. Anywhere else they are their own block
  (`.buy-options.options-apart`, same `part="buy-options"`), and the buy buttons still require the
  choice: the same «Velg størrelse» prompt, and the options are scrolled into view.
- The real DOM is reordered (no CSS `order`), the same on phone and desktop. Every section after
  `purchase` goes inside `.purchase`, as the description does by default: a sticky buy zone
  (`detailBuyPosition: 'sticky'`) may slide over them, never over what comes before it.
  `detailHighlightsDisplay`, `detailShippingReturnsDisplay`, `description-mode` and `gallery`
  apply as before.

**Applied layout** — `el.appliedLayout`, `Vio.detailLayout()` and the event
`vio:detail-layout-applied` (bubbles, composed; React: `onLayoutApplied`), dispatched each time a
detail renders a product with a layout it was not yet shown with (every open, every change while
open; the detail also carries `productId` and `sponsorId`):

```ts
{
  id: string, revision: string, experimentId?: string, variantId?: string,
  sections: string[],                       // what is rendered, in order
  adjusted: Array<{ section: string, reason: 'unknown' | 'duplicate' | 'added-essential' }>,
  source: 'element' | 'global' | 'default',
}
// no configuration:
{ id: 'default', revision: '0', sections: [/* the default order */], adjusted: [], source: 'default' }
```

**Tracking contract** (shared with the collector). Only a non-default layout (`source`
`element` / `global`) adds anything; the default one sends nothing new on `view_item`.

| Where | Fields | Value |
|---|---|---|
| `view_item` — `context` (next to `campaign_id`, `location_id`) | `layout_id`, `layout_revision`, `experiment_id`, `variant_id` | The layout the detail is shown with. `variant_id` here is the **experiment** variant (`context` has no product variant). Absent for the default layout; `experiment_id` / `variant_id` absent when the layout has none |
| Every item of `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout`, `add_payment_info`, `purchase` — `commerce.items[]` | `layout_id`, `layout_revision`, `experiment_id`, `experiment_variant_id` | The layout the units were added under (their cart line origin). Always present on these items: `""` when the units came from no layout (a card, the default layout). `items[].variant_id` stays the **product** variant — hence `experiment_variant_id` |

- The detail stores the layout on the cart line origin when it adds to the cart (any buy button):
  `CartOrigin.layoutId`, `layoutRevision`, `experimentId`, `variantId` (the experiment variant),
  taken from the layout shown at that moment. They persist with the cart (`localStorage`), so they
  survive the return from Vipps / Stripe, a reload and another tab; changing the page's layout
  later never rewrites lines already in the cart.
- A line whose units came from several layouts is split per layout into several items (each with
  its quantity), the same way the units are split per campaign / slot (`Vio.cartSlices()` items
  carry `layoutId`, `layoutRevision`, `experimentId`, `experimentVariantId` when they have a
  layout). A purchase is never credited whole to the last product opened.
- `vio:added-to-cart` from the detail carries `layout: { layoutId, layoutRevision, experimentId?,
  variantId? }` for a non-default layout (`variantId` of the event itself stays the product's).
- Internal traffic stays excluded as before; campaign, sponsor, channel, content and slot are
  unchanged. The layout is **not** sent to Commerce (the line origin's wire to shopcart has no
  layout fields): the collector joins `order_paid` to these events by `checkout_id`.

### The hand-over to Vipps (0.28)

Between the tap on Vipps (detail, cart or checkout) and the Vipps page, the SDK shows
a full-screen «Åpner Vipps …» with a soft fade — no empty moment, and it takes every
tap, so a second payment cannot start. Events on `document`:

| Event | Detail | When |
|---|---|---|
| `vio:payment-redirect-start` | `{ method, sponsorId, source }` | At the tap. **Cancelable**: `preventDefault()` and the SDK draws no overlay — draw your own |
| `vio:payment-redirect-error` | `… , reason` | It could not start. The overlay goes; the checkout opens with Vipps preselected — unless Commerce refused it because of the cart's discount code: then the reason is said where the shopper is ([Discount codes](#discount-codes--the-brands-code-and-the-gift-it-brings)) |
| `vio:payment-redirect-cancel` | `… , reason` | `'express-off'` / `'not-started'`: the checkout opens instead (no error). `'back'`: the shopper came back with the browser's back button. `'cancelled'`: back through Vipps' own cancel (with `checkoutId`) |

`source` is `'detail'`, `'cart'` or `'checkout'`. The overlay is `.vio-redirect-overlay`
in the light DOM.

**The Vipps buttons pay the sponsor's whole cart with Express (2026-10-29).** The black
«Til kassen» in `<vio-cart>` is the way into our checkout; the Vipps buttons go to Vipps:

- **`<vio-cart>`**: the Vipps button starts **Vipps Express for the whole cart** of the
  sponsor (every line of its backend cart, never another sponsor's) — the hand-over above with
  `source: 'cart'`, `add_payment_info` once, and the return from Vipps and its confirmation
  exactly as from the detail. No `vio:checkout-open`.
- **`<vio-product-detail>`**: «Kjøp nå med Vipps» adds the product (size, quantity) and starts
  Express for the sponsor's cart. With an **empty** cart that is the product alone (the line
  under the button: «Vipps fyller inn navn og adresse – du godkjenner og betaler i appen»). With
  **lines already in it**, the whole cart is paid (shipping is chosen in Vipps). No line under the
  button says so: «Betaler hele handlekurven · {n} varer · {total}» was taken out in 0.57.0. A page
  that wants every line and the total on screen first sets `vipps-cart-payment="checkout"`.

When the brand has Express off, or the cart cannot have it (several suppliers, digital goods,
no rate for the country — shopcart answers `express: false` and creates nothing), the checkout
opens with Vipps preselected (`vio:payment-redirect-cancel` with `'express-off'` /
`'not-started'`, then `vio:checkout-open`).

**The option: `vipps-cart-payment` / `vippsCartPayment`.** `express` is the default.
`checkout` brings back 0.31–0.34 exactly: the cart's Vipps button opens the checkout with Vipps
preselected (`vio:checkout-open`, `paymentMethod: 'vipps'`, no hand-over), and the detail's
does the same when the cart already has lines (product added first); an empty cart is Express
either way.

**The checkout's Vipps is the standard payment** (2026-10-28), even when the
brand has Express on. Our form collects name, e-mail, **Mobilnummer**, address and the
delivery with its price before paying. The mobile is required for Vipps only and accepts any
market's number: the `+` prefix or the shipping country sets the calling code. The delivery is
saved on the cart first; if that fails, no payment starts. The payment goes out with
`express: false`, and the address (with `phone` + `phone_code`) is on the checkout's shipping
and billing address. **Apple Pay on the detail** has its sheet's amount fixed before the tap,
so it opens only on an empty cart, for the product × the chosen quantity; otherwise the
checkout opens (`paymentMethod: 'apple-pay'`).

### What the shopper pays is what the page shows — the cart, the server, the other tabs

The cart lives in this tab's memory and in `localStorage` (`vio.cart.v1`, one entry per
sponsor with the backend cart id), and the checkout — and the Vipps / Stripe page — is
built on the **backend** cart, every line of it. Three things keep the two the same:

- **Before a checkout is created or a payment link minted**, and **when `<vio-cart>` or
  `<vio-checkout>` opens**, the SDK asks the server for the cart (`GetCart`) and draws that
  answer: a line another tab added, a cart another tab emptied. `Vio.cart.refreshFromServer(sponsorId)`
  does the same on demand and resolves with the sponsor's cart. A `GetCart` that fails leaves
  the cart as it was (and warns) — the checkout then goes on with the lines the last mutation
  answered, as before.
- **Other tabs of the site are heard.** A payment in one tab (its cart cleared) empties the
  drawer of the others and the next add there opens a new backend cart; a line added in one
  tab is in the others without a reload. Through the browser's `storage` event — a tab that
  is mid-add for a sponsor keeps its own lines until its answer lands.
- **An open checkout follows its cart**: its lines and its total are recomputed when the
  cart changes under it (the widgets that captured an amount at mount ask to be refreshed,
  as they already did for a changed cart).

`vio:cart-updated` on `document` says when either of the first two happened:

```ts
document.addEventListener('vio:cart-updated', (e) => {
  const { sponsorId, cartId, items, itemCount, subtotal, currency, source } = e.detail
  // source: 'server' (GetCart, right before a checkout / on opening) | 'storage' (another tab)
  // with a discount code on the cart, also: discount (what it takes off `subtotal`) and discountCode
  // (or discountSource: 'CAMPAIGN' for the campaign's code, which is never shown)
})
```

`items` are copies of the lines (`CartLineItem[]`). A host that draws its own cart or badge
redraws it from this event; `<vio-cart>` and the badge wired to `Vio.cart`'s `change` need nothing.

## Price cuts and payment logos — said before the buy button (0.42)

Two things a shopper wants to know right before paying, in the cart and the checkout as much as
on the product: what it cost before, and how they can pay.

### «Før-pris» — the price before, beside the price now

A product whose shop has cut its price carries the price before in Commerce (`price.compare_at`,
taxes included in `compare_at_incl_taxes`) — the struck-through price the product detail already
shows. Since 0.42 the **cart**, the **checkout's summary** and the **receipt** show it too:

- **A line that costs less than it did** — its price before struck through, over what it costs.
  The same drawing a discount code already had; a line with both shows the «før-pris» struck
  through and what it costs with the code.
- **Nothing else is said of it.** No row adds the cuts up («Du sparer …»): the two prices on the
  line are the whole message.
- **What is paid does not change.** «Sum» and «Totalt» are the prices of today, as before; the
  «Rabatt» row is still the discount code alone.

Nothing to set up: it shows for every product that has a «før-pris» above its price in Commerce
(set by the shop's import — Shopify, Woo, a feed — or in the dashboard), and for nothing else.
The SDK never works out a «før-pris» of its own.

A line (`CartLineItem`) keeps `compareAtPrice`, what one unit cost before, only while it is above
`unitPrice`: taken from the product when it is added, and from Commerce's own answer about the
cart after that — a cut that ended goes with it. `addManual({ …, compareAtPrice })` takes it for a
host's own line. `lineBeforeTotal`, `lineSavings`, `cartSavingsTotal` and `compareAtFromPrice`
(exported, pure) do the sums for a host that draws its own cart, or wants to say what is saved in
its own words.

### The payment logos under the buy buttons — Kustom

Kustom's embedded checkout is one generic button from the outside («Kjøp nå», «Til kassen») and
Klarna, Vipps, cards and the wallets on the inside. For a brand paid with **Kustom** — and only
then — the product detail and the cart show, under their buy buttons, the logos Kustom's own
checkout shows under its buy button: **Klarna, Vipps, Visa, Mastercard, Apple Pay, Google Pay**
and Kustom's mark. Every other way to pay has its own branded button and gets no strip; nothing
shows while the brand's ways to pay are not known yet, or for a product that is sold out.

- The artwork is Kustom's own (its partner marketing toolkit), inline in the SDK: no request, no
  image host to allow in a CSP. About 5 kB compressed.
- The list is the SDK's — what Kustom's checkout takes in Norway. Kustom does not tell a page
  which methods a merchant has switched on without its own script and a domain registered in the
  merchant's Kustom Portal (Kustom Elements), so the SDK cannot ask. A Kustom brand that does
  not take one of the six would show a logo too many: hide the strip for that page with
  `paymentMarksDisplay: 'none'` (`--vio-payment-marks-display`) until the list can be set per
  brand.
- `--vio-payment-mark-height` (`24px`) sizes the logos; `--vio-payment-marks-color` colours
  Kustom's mark (`#161616`); `--vio-payment-mark-border` the hairline around the white logos.
  `::part(payment-marks)` for the rest.

## Discount codes — the brand's code, and the gift it brings

A brand's own discount code on the cart: a percentage off one product or off the whole cart,
or a product given away. Commerce takes **one code per cart**, looks it up when it is applied
(the brand's shop is asked live: one to three seconds) and checks it again right before a
payment.

**A campaign's code is set in Vio's dashboard, on the campaign, per brand** — the page names
nothing, and **the code itself never reaches the page**: the SDK asks Commerce to apply that
campaign's code to the brand's cart, and follows the dashboard when it changes
([below](#the-campaigns-code--set-in-the-dashboard-the-shopper-types-nothing)).
`Vio.init({ discountCode })` remains as an override.

**A code is applied — and validated — before paying**, in the cart or the checkout: the
shopper types it in the «Rabattkode» field, taps «Bruk» and sees what came of it there and
then. Taken: the discount or the «Gratis» gift, and a lower total, above the button that
pays. Not taken: why, and the total as it was. The check Commerce makes when a payment is
started is a **safety net** (a coupon that ended between applying and paying), not where a
shopper finds out about their code.

**Who is told what came of a code depends on who asked for it:**

| The code | Taken | Not taken |
|---|---|---|
| **Typed by the shopper** (the field's «Bruk», or a host's own field through `Vio.applyDiscountCode()`) | shown: the code with «Fjern», the discount, the new total | **always said**, with why — never in silence |
| **The page's own** (`discountCode`, `?vio_discount=`) — nobody typed it | shown the same way | **nothing is said**: the purchase goes on at its prices (a visitor who typed nothing never reads «invalid code») |
| **The campaign's** (set in the dashboard) — nobody typed it | shown **without its code**: «Rabatt», the discount, the new total | nothing is said, as for the page's own |
| Any of them, **refused when the payment is started** (the safety net) | — | said, with why; the cart is read again |

> **Only with the ways to pay that take discounts — Vipps, for now.** Commerce works the
> discounted amount out for those; the others work theirs out of the list prices. Each way to
> pay says whether it takes discounts in its own config (`discounts: 'true' | 'false'` on the
> methods `Vio.checkout.getAvailablePaymentMethods()` answers; a method that does not say:
> Vipps does, the others do not). So **with a code on the cart**, in the cart, the checkout
> and the product detail every way to pay that does not take it stays where it is but is off
> (`disabled`, `data-discount-off`), with «Med rabattkode kan du bare betale med Vipps.» under
> it (`::part(vipps-only-note)`); a method chosen in the checkout before the code went on is
> unchosen. When **none** of the ways to pay on offer takes it, the checkout and the cart say
> so and offer **«Fjern»** under them (`::part(discount-dead-end)`): the code comes off and
> every way to pay is back. Without a code nothing changes.
>
> **A code nobody typed** — the campaign's or the page's own — **goes only on the cart of a
> brand one of whose ways to pay takes discounts**: the bootstrap's `commerce.discountMethods`
> for that brand is not empty (a Commerce that predates the field: its `paymentMethods`
> include Vipps). Until the bootstrap has arrived the page's own code waits; a brand without
> such a method gets none, and its cart is the one it always was. A code the shopper types is
> asked as always (Commerce answers for it). A payment Commerce refuses because the chosen
> way to pay takes no discount says so (`DISCOUNT_PAYMENT_METHOD_UNSUPPORTED`).

### The campaign's code — set in the dashboard, the shopper types nothing

**The recommended way.** The code lives on the campaign, in Vio's dashboard, **per sponsor**:
each brand of the campaign with its own (picked from the brand's codes and its shop's
coupons), and the same brand may have one code in one campaign and another — or none — in the
next. The page names no code at all:

```ts
Vio.init({ apiKey: '…', environment: 'production', campaignId: CAMPAIGN_ID }) // nothing about codes
```

The bootstrap (`GET /v2/mobile/config`) names it **only by reference**: `discount: { ref }` on
every sponsor block of `campaigns[]` (`primarySponsor`, `secondarySponsors[]`), and on the
top-level ones for the default campaign; `null` is no code — or none for this brand, when none
of its ways to pay takes discounts. A Commerce that predates the field does not send it: the
same. (The sponsor blocks' old `discountCode` is always `null` and is not read.) **Which
campaign's code a sponsor's cart gets** is the page's campaign — the one the SDK already takes
as the page's: the campaigns its elements name (`vio-campaign`, an ancestor's
`data-vio-campaign`, in document order), then `Vio.init({ campaignId })` — the first of them
that is active and that the sponsor takes part in; when none of them has the sponsor (or the
page names none), the surface's default campaign, when the sponsor is in it. **Only that
sponsor's cart** gets it: one brand's code never goes on another brand's cart, and a brand
without a code in the campaign gets none.

The SDK applies it **by campaign** (`ApplyDiscount(cart_id, campaign_id)`): Commerce looks the
code up, checks that the campaign is running with that brand on the cart's channel, and
answers as for any code — with its gift. It goes on exactly as a page's own code does
([below](#what-the-sdk-does-with-a-code-nobody-typed)): by itself, in silence when it is not
taken, with its gift, waited for before Vipps — and only on a brand whose ways to pay take
discounts. **Its code is never shown**: the cart, the checkout's summary and the receipt show
«Rabatt» and what it takes off, without a code; nor does Commerce send it back (`GetCart`
answers `discount_code: null` and `discount_source: 'CAMPAIGN'`). Unlike a page's own code it
**does not turn the «Rabattkode» field on**; with `discountField: true` the field says
«Rabatt lagt til» in place of a code, with «Fjern».

**It follows the dashboard.** The bootstrap is read again when the tab comes back after five
minutes, and on every page load. Every time the dashboard sets a sponsor's code, its
reference changes: when the campaign a cart's code came from gives the sponsor **another
reference**, that cart's code comes off — with the gift the SDK put in for it — and the
campaign's goes on again (the cart keeps following its campaign); when it gives **none** (the
code removed, the campaign paused, ended or gone, no way to pay that takes it any more), the
code comes off with its gift and the lines are read again at their prices. A cart without a
code gets one the campaign gives mid-visit. Only what the SDK put on from a campaign moves: a
code the shopper **typed** and the page's own (`discountCode`, `?vio_discount=`) are never
touched, and a cart keeps the campaign's code on the other pages of the visit while that
campaign still gives it. A refresh that changes nothing asks nothing.

A gateway that does not take a campaign's code yet refuses the call at validation: the cart
goes on without the campaign's code, and nothing more is asked on that page load.

### A code of the page's own — the override

```ts
Vio.init({
  apiKey: '…',
  environment: 'production',
  campaignId: CAMPAIGN_ID,
  discountCode: 'SUMMER10', // for EVERY sponsor's cart, over the campaign's
})
```

…or `?vio_discount=CODE` in the page's URL, for a page whose config cannot be changed. It is
kept for the tab (`sessionStorage`, so it survives the pages of the visit and the way back
from Vipps); `?vio_discount=` (empty) forgets it; `discountCode` wins when both are there, and
either wins over the campaign's (for a cart that has no code yet). Use it to try a code, or for
a page that is not a campaign's; the campaign's code needs nothing on the page. Naming a code
turns discount codes on for the page, so the «Rabattkode» field shows too
([below](#the-rabattkode-field--where-a-code-is-typed-and-validated)); `discountField: false`
keeps the page's code and hides the field. It goes on a cart once the bootstrap says the
brand's ways to pay take discounts (above).

### What the SDK does with a code nobody typed

The campaign's and the page's own alike:

- **Puts it on the cart by itself**, through the same call a field makes (the campaign's by
  campaign): once the cart has lines (a code with a minimum purchase would be refused on an
  empty cart), on every new cart (after a purchase), on the cart the page opens with, and
  before a checkout or a payment is built on the cart — on a brand whose ways to pay take
  discounts. Nothing in the cart waits for it while the shopper browses. A payment, though,
  **waits for it in full**: «Kjøp nå med Vipps» from the product (the cart is born at the
  tap) holds for the apply — one to three seconds, the brand's shop asked live — and the gift
  it adds, so the page never leaves for Vipps without the gift. The request timeout (15 s) is
  the only cap; if the apply or the gift's AddItem fails, the purchase goes on without it.
  While it waits, the redirect overlay says **«Legger til gave …»**.
- **Adds the gift.** When Commerce answers that the code gives a product away
  (`ApplyDiscount` → `gifts`), one unit of it goes in the cart as soon as the cart has
  something to pay for — and, before a payment, _before_ it starts (above). A gift the shopper
  takes out stays out for that cart; when the last line to pay for goes, the gift the SDK put
  in goes with it (a cart of a gift alone cannot be paid for); when it cannot be added (not
  sold on that channel, out of stock) the purchase goes on without it; and it goes out again
  with its code.
- **Says nothing when the code is not taken.** A coupon that is over, unknown, used up or
  not for here is asked once per cart (the campaign's: once per reference), remembered with
  the cart, and the article keeps selling at its prices — a line in the console
  (`[CartManager] … not applied …`), nothing on screen: the field does not even show the
  page's code being checked, it stays empty until the code is taken. A code that asks for
  more in the cart (`COUPON_MIN_AMOUNT`) is asked again when the cart's lines change; a shop
  that could not be asked, twice at most.
- **A page without a code asks nothing** — no code of its own and none in the bootstrap for
  that cart's sponsor: not one request more than before.

### What the shopper sees

- A line the code takes something off: its list price struck through, then what it costs —
  **«Gratis»** when the code gives it away. A gift is **one unit**: its «+» does nothing.
- **«Rabatt (CODE)  −52 kr»** — **«Rabatt  −52 kr»** for the campaign's code, whose code is
  never shown — between «Sum» (the lines at their list prices) and «Totalt» (what is paid), in
  the cart, in the checkout's summary and on the receipt — the rows add up. «Totalt» and «Betal …
  med Vipps» are what is paid. The
  receipt after Vipps is read from the checkout that was paid.
- A cart of the gift alone cannot be paid for: «Legg til et produkt for å få med gaven.»
- The safety net: a payment Commerce refuses because of the code — the coupon ended between
  applying and paying, a gift line with two units, a way to pay that takes no discount —
  says why («Rabattkoden er ikke lenger gyldig. Handlekurven er oppdatert – prøv igjen.»),
  where the shopper is: in the checkout, on the cart, or on the page after «Kjøp nå med
  Vipps» (a notice where the «Lagt i handlekurven» toast shows, even with `no-added-toast`) —
  whoever put the code on the cart. A code that is no good any more comes off the cart with
  its gift, so the next attempt pays. `vio:payment-redirect-error` still carries the reason
  for a host.
- A tap on a Vipps button while a **typed** code is still being checked waits for the answer.
  Taken: the payment starts, discounted. Not taken: **no payment is started** — the page
  would leave for Vipps with the answer unread — and the reason is said the same way; the
  next tap pays for the cart as it is.

Every sentence is in `src/ui/discount-texts.ts` (Norwegian bokmål).

### The «Rabattkode» field — where a code is typed and validated

In `<vio-cart>` — over the totals and the buttons that pay; its Vipps button goes straight to
Express, without a checkout in between — and in the summary of `<vio-checkout>`. It shows
**wherever discount codes are on for the page**:

| `Vio.init({ … })` | The field | The code applied by itself |
|---|---|---|
| `discountCode: 'KODE'` (or a `?vio_discount=KODE` link) | **shown** | the page's, on every cart |
| `discountCode: 'KODE', discountField: false` | hidden | the page's, on every cart |
| `discountField: true` | **shown** | the campaign's, when it gives the brand one; else none — the shopper types the brand's |
| neither | none | the campaign's, when it gives the brand one (its «Rabatt» row shows); else none — the cart is the one it always was |

Its states: empty («Rabattkode» + «Bruk»); being checked («Sjekker…» — the field waits, the
rest of the cart does not, and a second tap sends nothing); applied (the code + «Fjern» —
for the campaign's, «Rabatt lagt til» + «Fjern» — with the «Rabatt» row, the «Gratis» gift and
the new total under it); or refused, with why and nothing else changed: one sentence per
reason Commerce gives (`COUPON_NOT_FOUND` · `COUPON_EXPIRED` · `COUPON_USAGE_LIMIT` ·
`COUPON_NOT_SUPPORTED` · `COUPON_MIN_AMOUNT` · `COUPON_OTHER_APPLIED` · `COUPON_UNAVAILABLE`)
and a generic one for anything else.

A code typed here always has its answer said. The page's own code — or the campaign's, with
`discountField: true` — shows in the field only once it is taken (with «Fjern», so the shopper
can take it off and type another); while it is being asked the field stays empty and usable,
and when it is refused nothing is said. A payment always waits for a code the shopper typed.

### From code — a host's own field, a host's own cart

```ts
const result = await Vio.applyDiscountCode('SUMMER10')          // every sponsor's cart, or (code, sponsorId)
// { status: 'applied' | 'pending' | 'refused' | 'failed', code, reason?, carts: [{ sponsorId, status, reason?, message?, answer? }] }
await Vio.removeDiscountCode()                                    // and none for the rest of this page load

Vio.cart.hasDiscountCode(sponsorId)          // a code is on that cart — whatever its source
Vio.cart.discountCodeForSponsor(sponsorId)   // the code on that cart, as it is shown (none for the campaign's)
Vio.cart.discountSourceForSponsor(sponsorId) // 'CODE' | 'CAMPAIGN' | undefined
Vio.cart.discountBusy(sponsorId)             // { kind: 'applying' | 'removing', code, asked } while Commerce answers (`change` says when)
Vio.cart.subtotalForSponsor(sponsorId)       // the lines at their list prices
Vio.cart.discountForSponsor(sponsorId)       // what the code takes off them
Vio.cart.totalForSponsor(sponsorId)          // what they cost (shipping apart)
```

Neither call throws: `pending` = no backend cart yet (the code is kept for this page load
and goes on the cart once it has lines); `refused` carries Commerce's `reason`; `failed` = it
could not be asked. `answer` is everything Commerce answered for that cart (`executed`,
`message`, `gifts`…). `removeDiscountCode()` takes the campaign's code off too: its entry says
`source: 'CAMPAIGN'` and `code: ''`. A host's own field shows what `applyDiscountCode()`
answers — taken or not, with why: that is the code someone typed. `discountBusy().asked` is
`true` for a code asked for by name (a field, these calls) and `false` for what the SDK does
by itself (the page's own code or the campaign's going on a cart), which a field shows only
once it is done; its `code` is `''` for the campaign's. A line (`CartLineItem`) keeps
`unitPrice` — the list price — and `discount`, what the code takes off the LINE;
`lineNetTotal`, `netUnitPrice`, `isGiftLine`, `cartDiscountTotal`, `cartNetTotal` (exported)
do the sums. `vio:cart-updated` carries `discount` beside `subtotal` when the cart has a code,
with `discountCode` — or `discountSource: 'CAMPAIGN'` for the campaign's — and
`Vio.checkout.currentState` has `discount` beside `subtotal`. `Vio.cart.totalAcrossSponsors`
and `formatTotal()` are what is paid. The `purchase` (and `begin_checkout`,
`add_payment_info`, `view_cart`) `value` and its items' `price` are what was paid: a gift is
worth 0.

**What it needs from the commerce gateway** (all additive; the SDK falls back, once per page
load, on a gateway that predates a field): `Discounts.ApplyDiscount(cart_id, code)` →
`{ executed, message, gifts { product_id variant_id quantity } }`, and
`ApplyDiscount(cart_id, campaign_id)` for the campaign's code (exactly one of `code` or
`campaign_id`); `DeleteAppliedDiscount(cart_id, code)`, and `DeleteAppliedDiscount(cart_id)`
without a code, which takes off whatever code the cart carries (how the campaign's comes
off); `price.discount` on every cart and checkout line (the amount off the line, taxes
included); `discount_code` and `discount_source` (`CAMPAIGN` | `CODE` | null) on `GetCart`;
the `discounts` flag in each payment method's `config`; and a payment refused for the
discount as a GraphQL error whose `extensions.code` is the reason (`GIFT_MAX_ONE_UNIT`,
`CHECKOUT_AMOUNT_ZERO`, `DISCOUNT_UNAVAILABLE`, `DISCOUNT_PAYMENT_METHOD_UNSUPPORTED`,
`COUPON_*`). **And from the campaigns service**, for the campaign's code: `discount: { ref } |
null` on every sponsor block of `GET /v2/mobile/config` (`campaigns[].primarySponsor`,
`campaigns[].secondarySponsors[]`, and the top-level `primarySponsor` / `secondarySponsors`),
and `commerce.discountMethods` on every selling block. A bootstrap without `discount` is a
campaign without codes: nothing happens.

`Vio.cart.getCart(sponsorId)` keeps, for the campaign's code the SDK put on that cart,
`discountSource: 'CAMPAIGN'`, `discountCampaignId` (the campaign it follows) and `discountRef`
(the reference it went on with) — never the code. They are absent for a typed code, the
page's own, or one the server cart already had.

## The brand's own promotions — applied by Commerce, no code (ADR-0044)

A brand on Shopify runs automatic promotions its web applies by itself: «PARTY25», 25 % off the
marked products for two of them and at least 699 kr, in Norway, from Tuesday to Sunday. Commerce
reads the live ones from the brand's shop and applies them in the cart, on the server — per unit,
at the list price, rounded to the øre, like a discount code; per line the larger of a code and a
promotion wins. The SDK shows them; it never works a promotion out by itself.

- **On the product.** `<vio-product>` (with `price-amount`, below), the carousel's cards and
  `<vio-product-detail>` show a small badge with the promotion's title and the price with it, the
  price before struck through — the shop's «før-pris» when it has one above the list price, else
  the list price. Only for a product of the promotion (`productIds`), while it is live
  (`[startsAt, endsAt)` by the browser's clock, checked on every render; a timer redraws the
  element when it ends; a promotion without an end, `endsAt: null`, stays), for the page's market
  (`markets`; `[]` is nowhere) and currency, and no more units than its `maxQuantity`. **Only
  shown**: the product's `price.*`, what goes in the cart and what analytics report stay the list
  price.
- **Does this purchase get it?** The product page counts the quantity chosen with the brand's cart
  as it is against `minQuantity`, `maxQuantity` and `minSubtotal`. When it does not, the price
  stays with its conditions under it («Kampanjepris ved kjøp av 2 varer for minst 699 Kr»), and
  «Kjøp nå med Vipps» or Apple Pay put the product in the cart and open the checkout — the real
  total and what unlocks it — instead of paying the list price in one tap. When it does, only the
  ways to pay that take discounts are on, as for a discounted cart.
- **In the cart and the checkout's summary**: a «Kampanje (PARTY25)» row with what it saves, apart
  from a code's «Rabatt (KODE)» row; per brand, when the cart is close to a promotion, a pill
  «PARTY25 · Spar 300 Kr» and what is missing — «Legg til én vare til for å låse opp 25 % rabatt»,
  «Legg til én vare til for minst 199 Kr …», «Handle for 99 Kr til …». The receipt after Vipps
  shows the promotion's row too.
- **Ways to pay**: like a code, a cart with a promotion can only be paid with the ways that take
  discounts (`discounts` in their config — Vipps today); the others are off, with «Med
  kampanjerabatt kan du bare betale med Vipps.». A promotion cannot be removed: no «Fjern».
- **At the payment** Commerce checks it again with fresh data: when the total would change it
  refuses the payment with `PROMOTION_CHANGED` — the SDK reads the cart again and says «Kampanjen er
  endret – prisene er oppdatert.»; `PROMOTION_PAYMENT_METHOD_UNSUPPORTED` when the way chosen does
  not take it; `PROMOTION_MARKET_MISMATCH` when the order goes to a country it is not for
  («Kampanjen gjelder bare for levering i Norge.»). A cart open past a promotion's end is read
  again then, and when the tab comes back into view.

`<vio-product>` learns the price as a number from three optional attributes; without
`price-amount` a card shows no promotion (the carousel sets them by itself):

| Attribute | |
|---|---|
| `price-amount` | List price of one unit, taxes included (`price.amount_incl_taxes ?? price.amount`) |
| `compare-at-amount` | The shop's «før-pris» of one unit, when it has one |
| `price-currency` | Currency of `price-amount` (`NOK`); the page's when unset |

`--vio-promo-badge-bg` / `--vio-promo-badge-color` / `--vio-promo-badge-radius` style the badge
(`::part(promotion-badge)`), `--vio-promo-pill-bg` / `--vio-promo-pill-color` the cart's pill
(`::part(promotion-hint)`, `promotion-pill`, `promotion-lead`).

**What it needs.** From the campaigns service, `commerce.promotions` on the sponsor's selling
block (`{ id, title, percentage, startsAt, endsAt, minQuantity, maxQuantity?, minSubtotal, markets,
productIds }`).
From the gateway, `promotions` / `promotion_hints` on the cart and the checkout,
`price.promotion_id` on the lines and `totals.promotion_discounts` — asked only for a cart whose
brand has a promotion that is not over; a gateway without them gets the query as before (gateway
features `cart_promotions`, `checkout_promotions`). A mutation's answer says what each line takes
off but not why: after the lines of such a cart change, the SDK reads it once more (GetCart).

**For a host that draws its own cards or cart**: `Vio.livePromotion(sponsorId, productId, { campaignId,
currency })` — the promotion a product shows now, or `null`; `promotionUnitPrice(listPrice,
percentage)` and `promotionPrices(promotion, listPrice, compareAt)` for the prices;
`Vio.cart.getCart(sponsorId)` keeps `promotions`, `promotionHints` and each line's `promotionId`
(and `vio:cart-updated` carries them); `cartDiscountParts`, `bestPromotionHint` do the rows and the
hint (all exported, pure).

### Free shipping, suggestions, the campaign banner and badge colours (ADR-0045)

- **Free shipping** — a free-shipping code typed in «Rabattkode» (it shows as applied, with
  «Fjern», like any code) or the brand's automatic free-shipping promotion (`kind:
  "free_shipping"` in `commerce.promotions`: no badge or price on products). The cart's and the
  checkout's «Frakt» row strikes the price and says «Gratis (FRIFRAKT)» / «Gratis (TITTEL)»; the
  total leaves it out. In the checkout's list of rates to pick from (our form's, Klarna's express
  panel and Nexi's), the rate in effect says the same over its button; the other rates keep their
  own price. Like any discount, only the ways to pay that take discounts can pay. A
  cart close to it: «Handle for 120 Kr til for gratis frakt.»
- **The pill and the lines, as the brand's own cart** — the pill is a padlock, the title and
  «Tilgjengelig» («Spar X» only above 500 kr, while no line has it yet); the lead line ends with
  a full stop. A line the promotion is on gets a chip under its name («PARTY25 −299,75 Kr», with
  a tag) and one unit's price struck through → its price with the promotion, in red
  (`--vio-promo-price-color`).
- **Suggestions** — under a brand's hint, up to three products of the same channel that unlock
  it: the promotion's (any, for free shipping without products), in stock, not in the cart, the
  cheapest reaching the amount still missing first. Each with its image, name, price (the
  promotion's when it is a percentage) and «Legg til» — or «Velg» for a product with sizes, which
  opens it (`vio:product-click`). Only products the page already has (the CDN snapshot, or loaded
  by the SDK: `Vio.channelProducts()`); nothing is asked for them, and nothing shows when none
  qualifies.
- **The product page**, with the brand's badge colour: «−25%» beside the struck price, and a
  block in that colour with white text — «Rabatten din på 25 % er aktivert» («25 % ekstra» on a
  product already on sale) and, underlined, «Gjelder ved kjøp av 2 varer over 699 Kr totalt» (the
  brand's wording; the amount counts once it is reached). Without a colour, the plain conditions
  line.
- **Badge colours** — `badge: { background, text }` on a promotion colours the product badge,
  the cart's pill and the banner (`#rrggbb` or a colour name; anything else is ignored).

**`<vio-promotion-banner>`** — the brand's live promotion as a campaign header, like the one
over a promotion's collection on its web:

```html
<vio-promotion-banner sponsor-id="1323" campaign-id="5"></vio-promotion-banner>
```

One row per live promotion for the page's market (percentages first, then free shipping): the
title, «25 % ekstra» or «Gratis frakt», and «t.o.m. 06.12 · ved kjøp av 2 varer for minst 699
Kr» — the last day is the Oslo date six hours before `endsAt` (a promotion ending in the small hours
belongs to the day before, as the brand says it). In the badge colours
when the promotion has them, else `--vio-promo-banner-bg` / `--vio-promo-banner-color`;
`::part(banner)`, `title`, `gives`, `details`. Without `sponsor-id`, the primary sponsor of the
page's campaign. It takes no room when nothing is live, and goes when the promotion ends. React:
`VioPromotionBanner`.

## The price before and after — switched on per brand in Vio (ADR-0046)

When the brand's selling block has `commerce.priceDisplay.enabled` (set in Vio; `null` is off and
prices show as always), the cards (`<vio-product>`, the carousel) and the product page show:

- **the main price** — the live promotion's when there is one, else the sale price — in the
  promotion's red (`--vio-promo-price-color`) when it is reduced;
- **«Opprinnelig: <s>999 Kr</s> −30 %»** when the compare-at price is above it (the difference in
  kroner with `saveType: 'amount'`);
- **«Siste laveste pris: <s>899 Kr</s> −22 %»** with `showLowest`, when the product shows a reduced
  price (the promotion's or its compare-at), has its lowest price of the last 30 days
  (`lowest_price`) and it is not the compare-at price — a product not reduced shows no such line;
- **an info button** (`infoNote`) opening «Varens veiledende pris og vår laveste pris siste 30
  dager» (the two are the same) or «Varens veiledende pris».

A shop priced in whole kroner (its sale price has no øre) shows every amount rounded to the krone,
half up, as its web does: a 25 % promotion on 1 139 Kr shows «854 Kr» and charges 854,25. The
percentages are worked out from the exact amounts.

The labels are the brand's (`originalLabel`, `lowestLabel`), else «Opprinnelig» / «Siste laveste
pris». Nothing to set up on the page; a host's own `<vio-product>` gives `compare-at-amount` and
`lowest-price-amount` beside `price-amount` (the carousel does it). `lowest_price` is asked only
for a brand that shows it (gateway feature `product_lowest_price`). Cart lines are unchanged.
`::part(price-main)`, `price-original`, `price-lowest`, `price-info`, `price-note`.
`Vio.priceDisplay(sponsorId)`, `priceDisplayView()` for a host's own cards.

## Automatic promotions on host pages (ADR-0047)

A host that renders its own product cards (server-side, not `<vio-product>`) gets the brand's
promotion on them with a few attributes and no code — what is shown is managed per campaign in
Vio's dashboard (apply the brand's promotions, the campaign banner, the price before and after).

| Attribute | On | What it does |
|---|---|---|
| `data-vio-product-id="422163"` | the card | the Vio product |
| `data-vio-sponsor-id="1323"` | the card | its brand |
| `data-vio-campaign-id="5"` | the card (optional) | the campaign whose channel sells it; else the nearest `[data-vio-campaign]`, else the page's |
| `data-vio-price` | the element with the price, inside the card | its content is replaced by the promotion's price (or the brand's before-and-after, ADR-0046) |
| `data-vio-badge-slot` | an element inside the card (optional) | where the badge goes; else first in the card |
| `data-vio-price-amount`, `data-vio-compare-at-amount`, `data-vio-lowest-price-amount` | the card (optional) | the prices as numbers, for a product the page has not loaded (the CDN snapshot usually has them) |
| `data-vio-campaign="5"` | the article's container | the campaign banner goes first in it, when the campaign shows one |

**Replit (Mote & Livsstil):** add `data-vio-product-id` and `data-vio-sponsor-id` on each
`.seo-product-card`, and `data-vio-price` on its `.price`:

```html
<article class="seo-product-card" data-vio-product-id="422163" data-vio-sponsor-id="1323">
  …
  <p class="price" data-vio-price>1 199 kr</p>
</article>
```

The articles already carry `data-vio-campaign="<id>"`. Nothing else.

- **What the card gets**, while a promotion of that brand that includes the product is live: the
  badge (`.vio-promo-badge`, in the brand's colours when it has them) and, in `[data-vio-price]`,
  the price with the promotion and the price before struck — or the brand's «Opprinnelig» /
  «Siste laveste pris» lines when its price display is on. The prices come from the CDN snapshot
  or the products the SDK loaded; without them, from the card's own `data-vio-*-amount`; else
  only the badge is shown.
- **What the server rendered stays** until the SDK has loaded, when there is nothing to show, and
  comes back when the promotion ends (while the page is open).
- **Cards added later** (infinite scroll, a client render) are decorated as they come
  (`MutationObserver`). Decorating is idempotent.
- **The banner**: when the campaign's brand has the banner on (`commerce.promotionBanner`), one
  `<vio-promotion-banner sponsor-id campaign-id>` goes first in `[data-vio-campaign="<id>"]`
  while a promotion is live; it goes when the flag is turned off or the promotion ends.
- **A page without these attributes**: nothing happens — not even a bootstrap request.
- Styling: `.vio-promo-badge`, `.vio-promo-prices`, `.vio-promo-price`, `.vio-promo-before`,
  `.vio-price-main`, `.vio-price-ref`; `--vio-promo-badge-bg`, `--vio-promo-price-color`.

## Headless / SSR

The root and `/core` entries export the framework-agnostic core with **no DOM side-effects** — SSR-safe and **tree-shakeable** (importing one helper pulls only that helper, ~0.5 kB):

```ts
import { Vio, formatPrice, type Product } from '@vio-live/web-sdk/core'
```

## Entry points

| Import | What you get | Registers `<vio-*>` |
|---|---|---|
| `@vio-live/web-sdk` | headless core (`Vio`, managers, types) — tree-shakeable | no |
| `@vio-live/web-sdk/core` | same as above, explicit | no |
| `@vio-live/web-sdk/ui` | registers the web components (+ injects design tokens) | yes |
| `@vio-live/web-sdk/react` | typed React wrappers | yes |
| `@vio-live/web-sdk/reel` | `<vio-reel>` as part of what the page loads (`VioReel`, `registerVioReel()`) — see [Shoppable video](#shoppable-video--vio-reel). Without it, `/ui` downloads the reel only when a page has one | yes, and `<vio-reel>` at once |
| `@vio-live/web-sdk/react/reel` | the React wrapper `<VioReel>` | yes, and `<vio-reel>` at once |
| `@vio-live/web-sdk/studio` | the editor of Vio reel experiences: `<vio-reel-studio>`, `<vio-reel-editor>`, `createSessionTransport`, `StudioClient` — see [Studio](#studio--the-editor-of-vio-reel-experiences). Not part of what a reader's page loads | only the studio's two |
| `@vio-live/web-sdk/studio/server` | `createEditorSession()` — **server only** (it sends the management key) | no |

> **Registration is explicit.** The root/`core` entries are headless so they tree-shake cleanly. Render the components by importing `/ui` (side-effect) or `/react`. `registerVioElements()` is also exported from `/ui` if you'd rather register manually.

## License

MIT © Vio
