# Changelog — `@vio-live/web-sdk`

What changed in each version, and **what a host has to know before upgrading**.
Every version has up to four parts:

- **Added** — new things you can use.
- **Changed** — the same feature behaves differently (screens, events, data on the wire).
- **Fixed** — bugs that are gone.
- **⚠️ Upgrade notes** — what a host (Vev, Replit, a custom page) must do, check or
  watch for. Read these before bumping, even for a patch.

Newest first. `Unreleased` is merged on `main` but **not published to npm** yet.
How to keep this file: see [CONTRIBUTING → Changelog](CONTRIBUTING.md#changelog).
The details of each feature live in the [README](README.md); this file says *what*
and *when*, and links there.

## Unreleased

## 0.58.1 — 2026-12-13

The reel's taps say the page they happened on, so a host that keeps only the events of its articles keeps them (#238).

### Fixed

- **Reel: every tap says the page it happened on.** The taps on the reel's own controls (`cta_click` with
  `cta_location` `reel`: play, sound, a swipe to the next video, the arrows, a card, the cart, full screen) carried
  the page only from the tag's `vio-content-id` / `vio-content-title`. A page without those attributes sent them
  with no `content_id` / `content_title`, while the reel's video events and its `select_item` took the page from
  `Vio.attribution` and had it. A host that keeps only the events of its articles dropped every tap: in the
  reel's reading `taps[]`, «moved to another video» and «slid the products» stayed at 0. Now the taps take the
  slot and the page from the same attribution as the video events; the tag's attributes still win.

### ⚠️ Upgrade notes

- Nothing to change. After the upgrade, the reel's taps start to show in the reel's reading (`…/reel`,
  `taps[]`, `video_change_sessions`, `product_scroll_sessions`) on pages that never set `vio-content-id`.

## 0.58.0 — 2026-12-12

The reel says «Gratis frakt» once, on the card, not over the video too (#234); the gift over the video can show
its product, when Vio names it (#235); in the checkout the rate picked shows what a code takes off it (#236).

### Added

- **Reel: the gift with its product.** Under «Kjøp nå og få gave», over the video, the reel can show the product
  the gift is — its photo, its name, its price struck and «Gratis» (design «Player – variant gave med produkt»).
  It shows when Vio says which product the campaign's code gives (`discount.giftProductId` in the bootstrap;
  `Vio.campaignOffer()` returns it as `giftProductId`) and can be turned off per reel in Vio
  (`player.giftProduct: false`): then, and with a Commerce that does not send the product, the label stands
  alone as before. On a narrow or low reel the product goes first and its label stays.
  [README](README.md) → «The gift with its product».

### Changed

- **Reel: «Gratis frakt» is said once, on the card.** Over the video the reel said «Gratis frakt» again, right
  above the product card that says it under its price. The label over the video now comes only when no card of
  that video says it: a video without products, or a reel whose text for it is off (`free-shipping-label=""`).
  «−25%», the gift and the countdown stay where they were. Nothing to do on the page.

### Fixed

- **Checkout: the rate picked says what a code takes off it.** With a free-shipping code or promotion, the
  summary's «Frakt» row struck the rate and said «Gratis (FRIFRAKT)», while the button of the same rate in the
  list above still said «49 Kr». The rate in effect now shows the struck price and what is left (or «Gratis»)
  in every list of rates of the checkout: our delivery form's, Klarna's express panel and Nexi's. The other
  rates keep their own price. [README → Free shipping](README.md#free-shipping-suggestions-the-campaign-banner-and-badge-colours-adr-0045)

### ⚠️ Upgrade notes

- A host that patched this into its copy of the SDK (the «.ship-price» of the selected rate) drops the patch
  with this version.

## 0.57.0 — 2026-12-12

The finger between videos comes about 4 s into the video instead of 7 (#229); the first-time hints wait while
something of the page covers the reel (#228); no whole-cart line under «Kjøp nå med Vipps» (#232). 0.56.0 and
0.55.0 were not published on npm: this release carries them too.

### Changed

- **Product page: no line under «Kjøp nå med Vipps» when the brand's cart already has lines.** «Betaler hele
  handlekurven · n varer · total» (0.35.0, 2026-10-29) is taken out: under the button it was more text than the
  reader wanted to see (feedback on the Faves article, 2026-12-12). The button still pays the whole cart with Vipps
  Express. The line for an empty cart («Vipps fyller inn navn og adresse – du godkjenner og betaler i appen») stays.

- **Reel: the finger between videos comes sooner.** The sound mark in the middle of a reel that covers the screen
  stays 3 s instead of 6 (`REEL_SOUND_OFFER_MS`). The first-time hints wait for that mark to go, so «Sveip opp for
  neste video» now comes about 4 s into the video instead of 7. The corner button for the sound is unchanged.

### ⚠️ Upgrade notes

- The whole-cart line under the Vipps button is gone. A page that must show every line and the total before Vipps
  sets `vipps-cart-payment="checkout"`: the checkout opens first, Vipps preselected.

### Fixed

- **Reel: the first-time hints wait while something of the page stands over the reel.** A site's cookie dialog
  comes up on the very visit a first-time reader gets the hints. A reel that covered the screen as the page
  loaded drew its hints under that dialog and remembered them as seen: the reader never saw one. Now no hint
  comes up, and none is remembered, while something of the page is in front of the reel down the middle of the
  screen; the reel looks again every 0.4 s (`REEL_COVER_WATCH_MS`) and the hints start, after their usual pause,
  once it is gone. Only a reader with a hint still to see pays for the look. Nothing to do on the page.

## 0.56.0 — 2026-12-12

The product page shows what the campaign offers whichever card opens the product; the gift label is shorter;
on the product page «Gratis frakt» and the gift move to the bottom left of the photo; `--vio-price-font` sets the
reel card's price typeface (#230). 0.55.0 was not published on npm: this release carries it too.

### Changed
- **Offer labels: «Kjøp nå og få gave».** The gift label is shorter (it was «Kjøp nå og få en gave»): on the video
  and over the photo it covered faces and products. Same on the reel and on the product page.
- **Product page (`show-offer`): «Gratis frakt» and the gift go to the bottom left of the photo.** «−25%» stays at
  the top left (`::part(offer-badges)`); «Gratis frakt» and «Kjøp nå og få gave» are a stack at the bottom left,
  above the dots of a gallery that has them (`::part(offer-badges-bottom)`, also named `offer-badges`). The labels
  over the video do not move.

- **Product page: what the campaign offers, whichever card opens the product.** The offer design (labels over the
  photo, the countdown at the end of the price row) was drawn only for a product a reel opened; a product opened
  from the page's own cards showed none of what the video promised. Now it is drawn whenever the page's campaign
  has something to say to the brand's shopper — a gift or free shipping its codes give any cart of the brand, or a
  countdown to its end (under 100 days away). A lower price alone does not draw it. The reel's ask and the
  `show-offer` attribute work as before.

### Added
- **`--vio-price-font`: the typeface of a reel card's price.** Default: the serif, as before. A page that wants
  its prices in the same sans as the struck price beside them sets it (e.g. `--vio-price-font: var(--vio-font-sans)`).

### ⚠️ Upgrade notes
- On a page whose campaign gives a gift or free shipping with its codes, or has an end date under 100 days away,
  every product page of that brand is now the offer design, whatever opened it.
- A host that styled `::part(offer-badges)` on the product page now styles both stacks (the top one and the bottom
  one share that name); to reach one, use `::part(offer-badges-bottom)` for the bottom one.

## 0.55.0 — 2026-12-11

What arrives in a cart or a checkout that is already open comes in softly instead of jumping (#226).

### Changed
- **Cart and checkout: what comes in after they are open comes in softly.** The pills of the codes, the gift a
  code gives, a discount, saving or shipping row, a notice or an error used to appear at once and push the rest
  down in one jump. Now a row opens to its height while it fades in (0.28 s), so what is under it glides; a pill
  beside the others, a line's new price and the buttons to pay only fade in. Not on the sheet's first paint, not
  for a reader who asked their device for less motion, and never a payment provider's own frame. Nothing to set.
  See README › *What comes into the open cart or checkout comes in softly*. (#226)

### ⚠️ Upgrade notes
- **Cart and checkout: a row that arrives late takes 0.28 s to reach its place.** Nothing to do on a page. A
  host's own automated check that reads the height or the position of a row the moment it appears can read it
  mid-way: wait for the element's animations to end (`el.getAnimations()`), or run the check with reduced
  motion, where everything is in place at once as before.

## 0.54.0 — 2026-12-11

The React components set their props again (#223), and three last details of the reel (#224): a lowered price in
red, a slightly larger video title, and the row of products in proportion to the frame.

### Changed
- **Reel: a lowered price and its labels are red.** The lowered price on a card, its tag, the «Salg» ribbon and
  the percentage over the video are red instead of the reel's gold, and so are the lowered price and the
  percentage on the product page opened from a card (offer design). The red is the page's own
  `--vio-promo-price-color` when it sets one, otherwise `#c40000`. The frame of the card the video shows now, its
  dot and the marks on the bar keep `--vio-reel-highlight`; «Gratis frakt» stays green. (#224)
- **Reel: the video's title is 17 px** in the design's 390 px frame (it was 15), never under 15. (#224)
- **Reel: the row of products scales with the frame's width.** Its cards and texts measure one pixel per pixel at
  390 px, less in a narrower frame (never under 78%), and do not grow in a wider one. On a 320 px phone a card is
  283 × 108 (it was 278 × 132); in a narrow column the row's heading stays on one line. (#224)

### Fixed
- **React: the components from `@vio-live/web-sdk/react` and `/react/reel` set their props on the element.** The
  build bundled the server-rendering build of `@lit/react`, which never sets a prop in the browser: a
  `<VioReel experienceId={2}>` rendered a `<vio-reel>` with no experience (0 px high), and the other components
  dropped theirs. `check:dist` now fails if that build comes back. (#223)

### ⚠️ Upgrade notes
- **React hosts: props you passed now arrive.** A page that worked around the bug (rendering `<vio-reel
  experience-id>` itself, or setting properties through a ref) keeps working; one that passed props it did not
  mean to will now see them take effect.
- **Reel: the sale colour changed.** A page whose lowered prices should not be `#c40000` sets
  `--vio-promo-price-color`.

## 0.53.0 — 2026-12-11

The reel and the product page (#214, #220) and the cart (#221): a reel that opens full screen by itself and plays
its videos as one, one player for the page, what the campaign offers said before there is a cart, the reel's new
card and «Salg» ribbon; in the cart a pill per discount code, the gift line and «Du sparer» as the whole saving.
Read the upgrade notes before bumping a host (Vev, Replit).

### Changed
- **Reel: «Salg» is a ribbon across the card's corner, and a free delivery reads «Gratis frakt».** A product
  with a lower price carries the sale text as a ribbon over the top-left corner of its card instead of a tag under
  the price; a text longer than 8 characters, or one with `{percent}`, stays a tag as before. The default of
  `free-shipping-label` is now **«Gratis frakt»** (it was «Fri frakt»), and the tag also shows when the page's
  campaign code frees the delivery. The editor's placeholder says the same.
- **Reel: a card is nearly the width of the reel.** `--vio-reel-card-width` defaults to `95.3%`, at most 384 px
  (it was `78%`, at most 300 px), with 9 px between cards; the card in front — or the one the video shows — is
  whole and the others are dimmed, so one product is read at a time and the next one peeks at the edge.
- **Product page: a campaign code's free delivery is said before the cart has a line.** Under the price the line
  reads «Gratis frakt» (green), and in «Frakt & retur» a delivery the code covers reads «Gratis» over its struck
  price. A code frees the cheapest delivery and those that cost no more; a dearer one keeps its price. A delivery
  that costs 0 reads «Gratis» on every page. Colour: `--vio-detail-free-color`.
- **Cart: each discount code is its own pill, and comes off on its own.** With a gateway that lists a cart's
  codes one by one (`applied_codes`), «Dine rabatter» is a row of pills: one per code («Gratis gave −179 Kr»,
  «Gratis frakt −59 Kr», the code's text or «Kampanjekode», with what it takes off), each with a × that takes
  only that code off (`Vio.cart.removeAppliedCode(sponsorId, ref)`). A code that takes money off, or gives a
  gift, AND frees the delivery is two pills — the code's text (or «Kampanjekode», or «Gratis gave») with what
  it takes off the goods, and «Gratis frakt −59 Kr» — each with its own ×; either takes the whole code off (one removal by its ref) and both go.
  Each amount is said once, as «Du sparer» counts it. The × reads the cart first and sends the
  ref only while the cart still lists it; Commerce takes the code's gift units off with it, and the cart is
  read again whatever the answer. A pill never takes the whole discount off: one without a ref has no ×. The
  brand's promotions and the campaign's free shipping are pills without a ×; «Ingen aktive rabatter» when only
  locked promotions are left. After a ×, no code goes on that brand's cart by itself for the rest of the page
  load (other brands' carts still get theirs), nor on a later one while the cart still carries a code, and a
  new campaign reference does not take off the codes the shopper kept. A code taken off does not come back on a
  later page load either: its ref is kept with the cart (`removedCodes`, for that backend cart), and when the
  SDK puts the campaign's set on the cart again — Commerce puts the whole set on — it comes straight off by its
  ref, and its gift is not put in; a new code of the set stays. The same for every code a removal without a ref
  takes off (`removeDiscountCode()`). Forgotten when the cart is emptied or gets another backend cart. A gateway
  without the list: the code is one row with «Fjern», as before, and once taken off, neither the page's code
  nor that campaign reference goes on that cart by itself again (a new reference does).
- **Cart: the gift line, «Du sparer» and «Totalt» as the new design has them.** A gift line has «GAVE» over its
  name and «Følger med kjøpet ditt · 1 stk» under it; its price, struck through over «Gratis», is a column of its
  own on the right, in the middle of the line. No steppers and no × (its pill takes it off; with more than one
  unit, «−» stays). «Du sparer» is a plain green row between «Frakt» and «Totalt», and is the sum of what the
  cart shows the shopper saves: on every line, the price it strikes through less what it charges — the cut
  from its før-pris ((før-pris − price) × quantity, a unit given away included, from the price before any code)
  and every discount on it (codes, the campaign, the brand's promotions, gifts); a brand that shows its lowest
  price strikes that one, and its line counts what its chip says — and every brand's free shipping as its pill
  shows it, whether the rate is known yet or not. Not drawn when that is 0. «Totalt» sits under a rule, bigger. The title, the lines' photo, name and quantity buttons and the brand over them take the design's
  sizes, and the design's density: on a phone the sheet starts 78 px from the top (12% of a short screen), the
  header is 60 px under the handle, 18 px from the brand to its first line, 12 px around each line, «Sum»,
  «Rabatt» and «Frakt» at 13 px — so «Totalt» shows over the payment button with one product and a gift. When a code's free shipping leaves every delivery still to pick
  at 0 kr, «Totalt» has no «fra» and no sentence under it; a brand that only takes Vipps reads «Frakt velger
  du i Vipps.».
- **Cart: no «Til kassen» for a brand that only takes Vipps.** Its Vipps button is the way to pay. A brand with
  any other way to pay, or whose ways could not be learnt, keeps it. While they load it is not drawn.
- **Reel: every first-time reader is shown each hint.** A hint (swipe to the next video, slide the row of
  products, tap a product) used to be skipped for a reader who had already made that gesture, was remembered as
  seen the moment it came up, and any touch took it away — so a reader who moved fast never saw one. Now each
  hint has its turn whatever the reader did before; it is remembered as seen only once it has been on screen
  for 1.5 s, or when the reader does what it shows while it shows; one taken away sooner comes back after the
  pause (three times at most in a page view); and none comes up while the strip of videos is under a finger or
  on its way to the next video. `player.hints: false` in Vio still turns them all off.
- **Reel: a product's name takes two lines on its card.** A long name is read whole instead of being cut at one
  line. Every card keeps room for two lines, so prices and tags stand at the same height on all the cards; a
  card that runs out of height (its tags wrapped to two rows on a narrow screen) falls back to one line, never
  a line cut through. A name that starts with the brand shown on the card's own brand line does not repeat it.
- **Reel: in the feed the frame stays still and only the videos move.** Brand and title, the buttons, the
  row of product cards and the bar no longer travel with the video when the reader goes to another one: they
  stay where they are and the videos pass beneath them. While the videos move, what belongs to one video
  (title, cards, the count, the bar) gives way to grey shapes in the same place, and fills in with the new
  video's when it lands (a 220 ms fade); a gesture taken back brings the real ones back (120 ms), with nothing
  drawn again or asked for again. Sound, bag, close and the arrows stay real and usable all the way. A card
  takes no tap while the videos are settling. Reduced motion: the swap is immediate.
- **Reel: what is not there yet is drawn as its shape.** On the first load the reel shows grey shapes of what
  is coming (the video, the brand, the cards) instead of an empty box, and a card that waits for the catalogue
  is a grey card of its size.
- **Reel: the swipe to the next video works on the product cards too.** In the feed a finger that goes up or
  down from a card, or from the heading over the cards, now moves the videos as it does on the video itself;
  before, the lower third of the screen took no swipe. Sideways on the row still slides the cards, a tap still
  opens the product, and the time bar is still for moving within the video. In the article nothing changes:
  a vertical gesture is the page's scroll.
- **Studio: «Player» is worded as two choices.** «Full screen» — with when it opens under it: «On load» (the
  default) or «When the reader reaches it» — and «Standard» (was «No full screen»): the reel in the article, its
  videos one below the other. The same three settings as before and the same `player` in the draft; a revision
  that went out without full screen reads «standard» in the history (was «full screen off»).
- **The product page opens as one movement.** The panel came in with a curve that covered almost half the way in
  its first 50 ms, and its photo popped into a grey box while the panel was still moving: it read as jumps. It now
  rises from rest and settles softly (0.6 s; 0.45 s on a browser without `linear()` easing), the photos fade in
  as they load, and under the main one stands a file of the same photo the browser already has — the one the
  card that opened the page drew (`vio:product-open` may carry it as `imageSrc`), else the strip's small one —
  so the panel opens with the photo in it. Closing is as quick as before. Readers who asked for less motion get
  none of it.
- **The next video of a reel that covers the screen is ready before the reader gets to it.** Once the video on
  screen shows frames, the next one's start is downloaded: where `hls.js` plays, its first piece (about 4 s,
  0.3–0.6 MB) instead of the whole next video as before; where the browser's own player does (Safari, every
  iPhone), the video is started in silence below the screen and rested at its first frame — that player decodes
  nothing ahead otherwise. The one after it gets the first pieces of its stream into the browser's cache (`hls.js`
  only), and a video the reader left stops downloading. After a step back it is the one before that is readied —
  the neighbour on the side the reader last moved to, one at a time — so a second step back no longer waits
  (WebKit 0.5–0.9 s → 0.11 s; Chrome on the 4G profile 2.2–2.4 s → 0.09 s). Measured after the swipe, to the first moving frame:
  Apple's engine (WebKit on a Mac, iPhone profile) 0.55 s with the wait mark → 0.11 s without it; Chrome on a 4G
  phone profile, a reader who gives each video one second, six in a row: 15.3 s of waiting → 11.1 s (the worst one
  7.2 s → 3.6 s); a reader who watches six seconds of each waited 0.09 s before and after. Not for a reader
  saving data, with less motion, `no-autoplay` or a `preview`; one video below the other, the next block's video
  gets its start and no more. Not checked on a real iPhone.

### Fixed
- **Cart: a brand that shows its lowest price of the last 30 days strikes it beside another brand too.** In a
  cart with several brands, its lines struck their «før-pris» and its promotion's chip said only what the
  promotion took off. Each line is now drawn as its own brand draws it alone: the lowest price struck, the chip
  with all the line saves from it; the other brands' lines as always. The rows under the lines are the usual
  ones while the cart has another brand, and «Du sparer» counts what those lines strike, from the lowest price.
- **Reel analytics: a reel that covers the screen was not counted as seen.** The reel's
  `component_impression` was watched only on its place in the article, so a reel that opens on
  load (its place is below what the page shows) never sent one while the reader was watching it.
  It is now also watched on its surface while it covers the screen; one impression per reel and
  page view, as before. Expect more impressions for full-screen reels from this version on.
- **Reel analytics: the first video's `view_item_list` was lost on a cold load in full screen.**
  When the products arrived after the reel was drawn, the list was sent only if the reel's place
  in the article was on screen; it now follows the same rule as on arrival at a video (the reel
  covers the screen, or its place is on screen).
- **The sound stays on from one video to the next on an iPhone.** A phone lets a video be heard only if a tap
  allowed that `<video>` element, a swipe is not a tap, and the feed made a new element for every video: each one
  started silent and offered the sound again. The feed is now drawn by three elements that stay — the one a
  video leaves is given the video that enters — and the tap that turns the sound on allows the three; any later
  tap in the reel allows the ones made since. A browser that refuses one all the same starts it silent and
  offers the sound again, as before. Nothing changes in the article, one video below the other, or in what is
  counted. Not checked on a real iPhone.
- **A reel whose document changed while its first video was starting stayed paused.** When another document took
  the place of the one on screen before its video had begun — a new revision reaching a returning reader, a page
  setting `experience` again — the browser cut the pending start short (`AbortError`), and the reel read that as
  «this browser does not let a page start a video» and waited for a tap. A start that was cut short is now asked
  again for the video on screen (up to three times); only a real refusal (`NotAllowedError`) leaves the play mark.

### Added
- **Reel and product page: what the campaign offers is said before there is a cart.** Top right of a reel's
  video, and over the photo of the product page a reel's card opens: **«−25%»** when the product shown now has a
  lower price than before, **«Gratis frakt»** and **«Kjøp nå og få en gave»** when Vio says the page's campaign
  gives them to any cart of the brand, and a countdown **«Kampanjen slutter om»** (days, hours, minutes, seconds)
  to the campaign's end date in Vio. Nothing is said that Vio does not say: no end date, or one 100 days or more
  away, shows no countdown; the two labels need the campaign's code to give them with no condition (the bootstrap's
  `discount.gift` / `discount.freeShipping`, exactly `true`) and a brand whose checkout takes discounts. The
  countdown goes away by itself when the time is up. On a short or narrow reel the countdown is dropped first,
  then the labels; they take no touch and never cover the buttons, the count of videos or the cards. See
  [README → Reel](README.md#shoppable-video--vio-reel) and
  [the product page's `show-offer`](README.md#options-of-the-detail-and-the-product-cards-032).
- **`Vio.campaignOffer(sponsorId)`** — `{ campaignId, gift, freeShipping, endsAt } | null`: what the campaign
  whose code goes on that brand's cart on this page offers, for a host that draws its own labels. `null` before the
  bootstrap is in, and for a brand with no campaign on the page.
- **Product page: `show-offer`.** The attribute (and `showOffer: true` in the detail of a `vio:product-click`,
  which a reel's card sends) gives the page the look above: the labels over the photo (`::part(offer-badges)`), the
  countdown at the end of the price row, photos the full width with dots to tap, and — with the buy buttons
  pinned — «Kjøp nå med Vipps» above quantity + «Legg i handlekurv». Without it the page is as before.
- **Reel: every reel of the page is one player in full screen.** An article places one `<vio-reel>` per reel,
  with its own text between them, and writes nothing else. In the article each tag is its own reel, as before.
  Covering the screen — from any tag — it is one player with the videos of every reel of the page, in the
  page's order, each once, a ring that starts at the video of the tag that opened it; closed, that tag is on its
  own video again. Every video keeps its own reel's brand, texts, products and time marks. The page's first reel
  (the first tag in the document with a published reel) says how the player is — full screen, when it opens,
  the first-time hints — and its A/B test is the page's: one half, one `experiment_exposure`. The player opens
  by itself once for the page; one video plays at a time across the tags, with one sound; a reel's document,
  products and shipping rates are asked for once however many tags show it; and every video is counted as its
  own reel's, once per page view, wherever it played. See
  [README → Shoppable video](README.md#shoppable-video--vio-reel).
- **Reel: a fourth first-time hint, on the product page — how to add to the cart.** A reader who opens a
  product from a reel that covers the screen is shown a finger that presses «Legg i handlekurv», with «Trykk for
  å legge i handlekurven» above the button (`cart-hint-label` on `<vio-reel>`; empty: the finger alone). The
  product page may be the page's own, so the reel only asks for it (`cartHint` in its card's
  `vio:product-click`) and remembers it (`vio.reel-hint.cart`); `<vio-product-detail>` draws it over its own
  button — new `cart-hint` / `cart-hint-label` — and says how it went with the new event `vio:cart-hint`
  (`shown`, `read`, `added`, `dismissed`; React: `onCartHint`). Same rules as the other three: a touch screen only, never from a
  preview, off with `player.hints: false` in Vio; 3.5 s after a pause (a short one here, 0.3 s, that does not wait for
  a scroll let go to die out: the reader is already at the button); seen after 1.5 s on screen or when the
  reader adds to the cart while it shows; a touch takes it away, and one taken away unread comes back, three
  times at most in a page view. It waits for a button that can be pressed and is in view. A drawing: it takes
  no touch and is no analytics event. See [README → Shoppable video](README.md#shoppable-video--vio-reel).
- **Product page: the buy buttons pinned to the bottom — new `pinned-buy`.** On a phone every buy button of
  the product page is below the photo: nothing to press is in view when it opens. With `pinned-buy` on
  `<vio-product-detail>` quantity + «Legg i handlekurv», and «Kjøp nå med Vipps» under them, leave the buy zone
  and stay at the lower edge of the panel while the shopper scrolls (`::part(buy-bar)`); the other ways to pay
  stay where they are. Off by default. **`<vio-reel>` asks for it for the products its cards open** (`pinnedBuy: true` in the card's
  `vio:product-click`), so the button — and its first-time hint — are there as the product page opens.
- **A/B test of the reel's player** — half of the readers get one player, half another, and every event says
  which. A published reel may carry `experiment: { id, variants: [{ id, weight, player }, …] }` next to `player`;
  a reader is placed in a half once per browser and test (`localStorage['vio.ab.<test id>']`; a browser without
  storage, or without analytics consent, keeps it for that page only), before the reel draws or takes the screen,
  and gets that half's `player`. The reel's `component_impression`, `view_item_list`, `video_*`, `select_item`
  and `cta_click` carry `experiment_id` and `variant_id`, and a new event, **`experiment_exposure`**, is sent once
  per page view and reel when the half is chosen (before the impression). Never in the editor's preview; a reel
  without a test sends neither. Nothing is read from the URL and the page does nothing. New from code:
  `placeReader`, `pickVariant`, `rememberedVariant`, `forgetVariant`, `experimentStorageKey`, `readExperiment`
  and the types `ExperienceExperiment`, `ExperimentAssignment`; `Vio.analytics.mayPersist`;
  `experimentId` / `experimentVariantId` in `Vio.trackCta()` and in the details of `vio:cta-click` and
  `vio:product-click`. README → [A/B test of the player](README.md#ab-test-of-the-player--two-halves-of-the-readers-each-with-its-own).
- **Studio: «A/B test» in Player, where the host allows it.** `<vio-reel-editor allow-experiments>` (and
  `<vio-reel-studio allow-experiments>`) adds a third choice next to «Full screen» and «Standard»: readers split
  50/50 in two halves, each with its own player. It is part of the draft (`draft.experiment`), a change of a half
  starts another test with a new id, the history says what each half of a revision got, and the preview shows one
  half at a time. Without the attribute — a publisher's CMS — the editor shows the two choices only and leaves a
  running test as it is. Needs a campaigns service that knows `experiment`; it takes a test only from a Vio-team
  account, and keeps the one a draft had when anyone else saves.
- **The first-time hints are turned on and off in Vio**: `player.hints` (`false` = none; absent or `true` =
  shown) in the experience's type and the studio's draft, and a switch «First-time hints» in the editor's
  «Player», on by default, in every editor. In an A/B test it holds for both halves.
- **Whose reel it is, what its texts say and what its tags show are decided in Vio.** Over the video the reel
  shows the brand's own avatar and name from its Vio profile (the avatar fills the round mark; a brand with only
  a logo gets it shown whole; one with neither, its initials — of its first two words now, «Vendela Kirsebom» → «VK», where it was the first two letters). The editor has two new sections: «Brand» — a
  name and an avatar image for this reel, and for one video when it is of another brand (a shop that sells
  several) — and «Texts» — the heading over the cards, the text on the product of the moment, the sale tag
  (`{percent}` in it becomes the discount) and the free delivery tag, each with «Hide». What is left empty is the
  brand's own, or the page's attribute, else the Norwegian default; the new `sale-label` attribute is the page's
  text for the sale tag, which was fixed to «Salg». They are part of the draft (`draft.brand`, `draft.labels`,
  `draft.videos[].brand`), saved, previewed and published like the rest. Needs a campaigns service that knows
  them (an older one drops the fields).
- **A product in one of the brand's promotions says so on its reel card**: the promotion's title as the tag, in
  the brand's badge colours, the promotion's price and the list price struck out — live by the reader's clock, so
  it appears and goes away by itself on a page left open. It takes the place of the sale tag. As everywhere, only
  shown: the cart applies the promotion.
- **Every tap in a reel is reported** (`cta_click`, `cta_location: reel`): play and pause, sound, full screen and
  close, next and previous (buttons, keys, a swipe), the bar let go (with the second), a product card, the row of
  cards moved to another product, its arrows, the cart, retry — each with the reel, the revision and the video
  (`experience_id`, `experience_revision`, `video_id`, `video_index`, which `Vio.trackCta()` and `vio:cta-click`
  now take too). README «Button tracking» lists the ids. A preview reports none.
- **How a reel uses the screen is chosen in Vio, per reel — one of three.** The editor's «Player» section has:
  «Opens when the page loads» (the default: the reel covers the screen as soon as the page has it, the article
  under it), «Opens when the reader reaches it» (it plays in the article and covers the screen once the reader
  stops on it; one who only scrolls past is left alone) and «No full screen» (no expand button, also when the
  page sets `expanded`; several videos are shown one below the other, each with its products, and the one the
  reader sees most of plays). It opens by itself once per visit to the page — closed, it stays in the article and
  its button opens it again — and never in the editor's preview, with `no-autoplay`, for a reader who asked for
  less motion, or over another reel that is open. A configuration is tried by changing it in Vio and publishing,
  without touching the page. The setting is part of the draft (`draft.player`: `fullscreen` and `opens`,
  `'load' | 'view'`), so it is saved, previewed and published like the rest; the editor's history says which
  revision went out with what, and the reel's impression carries `fullscreen` (and `fullscreen_opens`) in its
  `props` next to the revision. Needs a campaigns service that knows `player` (an older one drops the field: the
  choice then goes back to the default after a save).
- **In full screen the videos of a reel play as one**: a video that ends hands over to the next one by itself.
  While the reader has a product, the cart or the checkout open it plays again instead. In the article a video
  repeats, as before.
- **The videos of a reel are a ring.** After the last one comes the first, and before the first the last: the
  finger keeps going in the feed, the up/down arrows are never disabled, the arrow keys go round, and the video
  after the last one slides in like any other. With two videos the other one is both the next and the previous.
- **The reel's bar is marked where a product comes up**, at the seconds of the video's cues (a product without a
  card has no mark, nor a cue at the very start). The bar is now drawn by the reel — a thin line, white up to the
  second playing, the marks in the reel's accent colour, a round knob — so it looks the same in every browser; it
  is still one native range control, with the same label and keys.
- **Going to another card takes the video to that product.** The row of cards followed the video; now the video
  follows the row too. When the reader moves the row — a finger, the wheel, the arrows over the cards — and it
  comes to rest on another card, the video goes to the second that product first comes up and plays on from
  there. A product no cue names moves nothing (the video's first product is the start). While a finger is on the
  row the video does not pull the row from under it. One below the other, only the video that is playing answers
  to its row.
- **The sound is offered in the middle of a reel that covers the screen.** A reel starts without sound because a
  browser starts a video by itself only that way, and the small button in the corner was the only way to turn it
  on. While the reel covers the screen and plays by itself, a large speaker mark with **«Trykk for lyd»**
  (`unmute-label`; empty: the mark alone) now stands in the middle for six seconds, and a tap anywhere on the
  video gives the sound — for that video and the ones after it — instead of pausing. After that, or once the
  reader answered (that tap, the corner button, a product or the cart opened), the video is the pause again and
  the corner button is the way. A sound the reader turned off is never offered again; one a browser took back
  (a phone that starts the next video only without sound) is, for one tap. Never in the article, in a `preview`,
  with `no-autoplay`, for a reader who asked for less motion, or where the browser refused to start the video.
  The tap is reported as `reel_unmute` ([README → Button tracking](README.md#button-tracking-cta_click)). The phone's
  volume buttons cannot do it: a web page is not told about them.
- **A first-time reader on a phone is shown how the reel works, once.** In a reel that covers the screen, after
  the sound mark is gone: a finger that slides up with **«Sveip opp for neste video»** (`swipe-hint-label`; only a
  reel of several videos), a finger that slides along the row of products with **«Sveip for flere produkter»**
  (`row-hint-label`; only a video with more cards than its row shows), then a finger that presses the product
  card the row is at with **«Trykk for å se produktet»** (`product-hint-label`) — 3.5 s each, one at a time, never
  together with the sound mark. Each is shown once per browser (a mark in `localStorage`, `vio.reel-hint.swipe` /
  `vio.reel-hint.row` / `vio.reel-hint.product`; where the storage is blocked, once per page view), and not at
  all to a reader who already did it — moved to another video by themselves, slid the row of products, opened a
  product. They are drawings: they take no touch (what is under them answers), the first touch anywhere takes
  the one on screen away, none is reported as a tap, and the finger along the row moves neither the row nor the
  video. Only where a finger points (`pointer: coarse`); never in the article, in a `preview`, over a pause, or
  under a product, the cart or the checkout. A reader who asked for less motion gets them still. **Vio turns them
  off per reel**: a reel whose document says `player.hints: false` shows none, and remembers none as seen.

### ⚠️ Upgrade notes
- **Reel: three defaults changed.** `free-shipping-label` is «Gratis frakt» (it was «Fri frakt»),
  `--vio-reel-card-width` is `95.3%` (at most 384 px; it was `78%`, at most 300 px), and «Salg» — a short
  `sale-label` — is drawn as a ribbon across the card's corner instead of a tag under the price. A host that set
  any of them keeps its own; one that relied on the old look sets `--vio-reel-card-width: 78%` and its own label.
- **Cart: «Du sparer» is the whole saving now.** It adds up what the cart shows the shopper saves: the cut from
  each line's før-pris (times its quantity), every discount (codes, the campaign, the brand's promotions, a
  gift's value) and the free shipping. It is bigger than before where a line strikes a før-pris, and shows on a
  cart whose only saving is a cut. A page that shows its own saving next to the cart, or checks the amount,
  sees the new one.
- **Cart: a code that takes money off, or gives a gift, AND frees the delivery is two pills** in «Dine
  rabatter» — the code's (or «Gratis gave») and «Gratis frakt» — each with a × that takes the whole code off. A
  host that counts the pills, or the `discount_remove` clicks per code, sees two for that code.
- **Cart: a code the shopper takes off stays off, also after a reload.** The carts in storage carry a new field,
  `removedCodes` (`Vio.cart.getCart(...)`): when the SDK puts the campaign's codes on that cart again, the ones
  the shopper took off come straight off and their gift is not added. The campaign's other codes, and new ones,
  still go on; emptying the cart, or a new backend cart, starts over.
- **The labels «Gratis frakt» and «Kjøp nå og få en gave» need the backend that says what a campaign's codes
  give.** Until the bootstrap carries `discount.gift` / `discount.freeShipping`, only the percentage and the
  countdown show.
- **The cart looks different** (see Changed). A host that styled `::part(cart-savings)` as a box, or the steppers
  of a gift line, sees the new look. New parts: `discount-pills`, `discount-pill` (with `discount-pill-gift`,
  `-shipping`, `-code`, `-promotion`), `discount-pill-title`, `discount-pill-value`, `discount-pill-remove`,
  `discount-none`, `cart-gift-line`, `cart-gift-badge`, `cart-gift-meta`. New custom properties:
  `--vio-discount-pill-bg`, `--vio-discount-pill-border`, `--vio-discount-pill-color`, `--vio-gift-badge-bg`,
  `--vio-gift-badge-color`, `--vio-saving-color`, `--vio-cart-total-border`. The brand over the lines and the
  struck prices (a line's, a gift's, «Frakt»'s) take the design's greys unless the page themed
  `--vio-color-text-tertiary`; «Sum», «Rabatt», «Frakt», «Dine rabatter» and a gift's note unless it themed
  `--vio-color-text-secondary`; the brand its letter-spacing unless it themed `--vio-tracking-label`, and the
  quantity buttons their border unless it themed `--vio-color-border`. On a phone the sheet is taller (it starts
  at 78 px, not at 12% of the screen) and the header, the lines and the summary are tighter; a host that styled
  `::part(cart-gift-line)` sees its price in a column of its own. A page that counted on «Til kassen»
  (`data-vio-cta="checkout"`) in the cart of a Vipps-only brand: it is not there any more, and in any cart it
  shows only once the brand's ways to pay are known. «Du sparer» and the two pills: see above.
- **A page with more than one `<vio-reel>` behaves differently from this version on**, with no change to the
  page. (1) Full screen from any of them shows the videos of all of them, not only that tag's. (2) Whether there
  is a full screen, when it opens and the first-time hints are the **first reel's** for every reel of the page:
  a reel set to «Standard» in Vio gets the expand button on a page whose first reel is «Full screen», and the
  other way round. (3) Only one opens by itself, and only one video plays at a time (before, each reel in view
  played). (4) An A/B test on a reel that is not the first of its page is not run on that page; the reels of a
  page all report the first reel's `experiment_id` / `variant_id`, each under its own `experience_id` — **a
  report that reads a test by `experience_id` alone misses the other reels of the page: group by
  `experiment_id`**. (5) A reel that is not the first waits for the first one's document (at most 4 s) before it
  draws. A page with one reel is as before.
- **Reel events of a page with several reels**: a video seen inside the player another tag opened reports the
  slot (`location_id`) of its own tag, not of the tag that was open, and a reel can send its
  `component_impression` from there. Per-slot numbers stay each reel's own.
- **A product opened from a reel's card has quantity + «Legg i handlekurv» and «Kjøp nå med Vipps» pinned to
  the bottom of the product page**, also when the product page is the host's own `<vio-product-detail>`: they
  are no longer inside `.buy` there, they are in the last child of the panel (`::part(buy-bar)`, with
  `::part(quantity-row)`, `::part(add-to-cart)` and `::part(buy-vipps)` in it as before), the row first and
  Vipps under it. A host that styles the row through its place in the buy zone, or
  that draws something of its own at the bottom of the product page, should look at it once. Products opened
  by anything else (a product card, a slider) are laid out as before unless the page sets `pinned-buy`.
- A reel that covers the screen downloads the start of the next video while the reader watches one. Where
  `hls.js` plays that is less data than before (one piece instead of the whole next video). On Apple's browsers
  it is more: the next video is played in silence below the screen until its first frame, and how much that
  player then keeps downloading is its own decision — WebKit on a Mac took the whole next video; an iPhone on
  mobile data has not been measured. A reader with `Save-Data`, less motion, `no-autoplay` or a `preview` gets
  none of it. A host that counted the reel's `<video>` elements or their `play()` calls (a test, a script) sees
  three elements while the reel covers the screen, the same three from video to video, and a silent `play()` on
  the one below the screen.
- A reel that covers the screen shows the sound mark over the video for its first six seconds, with no change on
  the page. A host that drew its own «tap for sound» over the reel removes it. A host that names the reel's
  buttons in its own analytics has one more: `reel_unmute`.
- A reel that covers the screen on a phone shows up to three hints to a first-time reader (the swipe, the row of
  products, the product card) and writes up to three keys to `localStorage` (`vio.reel-hint.swipe`,
  `vio.reel-hint.row`, `vio.reel-hint.product`: «shown», nothing about the reader). A host that listed the SDK's
  storage keys in its privacy notes adds them; a host that drew its own «swipe up» over the reel removes it, or
  the hints are turned off for that reel in Vio.
- **A reel now covers the screen by itself when the page loads, unless Vio published it otherwise.** That is what
  a reel reads as when its document does not say — every reel published before this version included. A host that
  wants the reel in the article first changes it in Vio («Opens when the reader reaches it», or «No full
  screen»), not on the page; `no-autoplay` on the tag also keeps it from opening by itself. The page under the
  reel does not scroll while it is open, and `vio:reel-expanded` says when it opens and closes.
- A reel can now come without full screen, when Vio published it so. A page that sets `expanded` itself, or
  draws its own «open full screen» button for the reel, will see nothing happen for such a reel: `expanded` goes
  back to false and no `vio:reel-expanded` is sent. Such a reel is as tall as its videos one below the other. A
  host with hand-written TypeScript drafts for `createStudioClient` needs no change (`player` is optional there,
  and so is `opens` inside it).
- The product page takes 0.6 s to open instead of 0.35 s, for every host and not only from a reel. A host that
  waits for it (a test, a script that acts once the page is in) waits for the panel's `transitionend`, not a
  fixed time.

## 0.52.0 — 2026-12-10

It carries everything since 0.48.1: 0.49.0, 0.50.0 and 0.51.0 were never published on their own. Same code as
0.52.0-beta.1 (dist-tag `beta`).

### Changed
- **Cart, checkout summary and receipt as the brand's own cart, for a brand that shows its lowest price.** When
  the brand's price display shows its lowest price of the last 30 days, the lines strike that price, the
  promotion chip carries all the line saves, and the totals read Varer / Rabatt / Frakt / Totalt (no «Du sparer»;
  «Dine rabatter» without amounts). Saved amounts round to the krone in shops of whole kroner; what is charged
  stays exact. Other brands look as before. Cart lines keep the product's lowest price, and the page's products
  fill it for lines that do not carry it.
- **The receipt shows the shipping that was paid.** After a payment page it reads the checkout again at 3 s and
  8 s: a first read could still answer with the delivery preselected before Vipps.
- **Cards say which promotion gives their price:** «513 Kr med <promotion>».
- **Low stock names the size:** «Kun 2 igjen i M» (it said «Få igjen — 2 stk»), only for 1–3 units of the chosen
  variant as the feed reports them. A variant without a quantity, or a yes/no `available`, says nothing.
- **What Vio publishes reaches a returning reader on the same visit.** A reader who had a reel's revision from an
  earlier visit kept seeing it for one more visit after a new one was published. Now the new revision takes its
  place as soon as the service answers (about 0.1 s later on a fast connection), unless that would take something
  from under the reader — they touched the reel, it covers the screen, or its video has played 3 s — in which
  case it waits for the next open, as before. Nothing is asked twice: the answer that brings the news is the one
  shown. That check now always reaches the service (`cache: 'no-cache'`): a page on another origin cannot read the
  `ETag`, so no `If-None-Match` went out and the browser's own cache answered for up to eleven minutes — whoever
  looked at the article, published, and looked again saw the old reel. Unchanged still costs no body.
- **A reel deleted in Vio stops showing.** A stored revision was shown for up to a week after its experience was
  deleted. A 404 from the service now forgets it, and takes it down under the same rule; a failing service or
  network still shows the stored one.
- An editor's text in `descriptions` made only of invisible characters (`\u200B`) draws no description line; it
  drew an empty one before (it still hides the catalogue's text).
- The product page no longer draws a picker for an option with a single value that is not a colour or a size (a
  «Season» that only says «26-4»). It is still chosen, so the variant added is the same. «Storlek», «Taille»,
  «Größe» and a size name with more words («Størrelse EU», «Size (EU)») count as a size (the size guide link and
  «Velg størrelse»).

### Fixed
- **A page that mounts its own product page, cart or checkout after the reel had added them is no longer left with
  two of each.** The reel adds the three at the first need on a page that has none. A host whose own elements
  appeared only later (a component that renders once its setup is done) ended with both, and two product pages
  answered one click. The ones the SDK added now go the moment the page's own appear — unless the reader has one
  open right then; that one goes once it is closed.
- The reel's impression, when it had not been sent yet, reported the experience the reel first loaded with after
  another one took its place (what the slot holds, a new `experience-id`). It reports the one on screen.

### Added
- **`size-guide-url` on the product page:** a «Størrelsesguide» link on the size line (https only; new tab;
  `cta_click` `size_guide`). Without the attribute, or without a size, nothing changes.
- **«Fri frakt» on the reel's cards**: the card of a product with a free delivery for the page's country says so,
  in the same row as «Salg». Free means what the product page means by «Gratis frakt» before anything is in the
  cart — a rate at 0, or the campaign's free shipping (ADR-0051) — except that collecting the order in a shop does
  not count and unknown rates say nothing; a brand whose checkout picks the delivery (Kustom) shows none. Asked
  after the first frame, in one request for all the products of the experience (none when the snapshot has the
  rates), and only for a reel the reader is near. `free-shipping-label` changes the text; empty turns it off.
- `commerce.channel.product.getShippingRatesByIds(ids, { currency?, country? })`: the shipping rates of several
  products in one request (from the snapshot when it has them).
- **The shop's reviews, fit and material.** A product card says «★ 4,4 (133)» under the name (from 5 reviews;
  `review-rating` / `review-count` on `<vio-product>`); the product page shows five stars and «4,4 · 133
  anmeldelser» under the title, how the size runs under the size pills («Stor i størrelsen»…) and «Passform» /
  «Materiale» before «Beskrivelse» (with the size note there when the product has no size picker) — in the
  page's language (nb, en, sv, da). Read from `review_rating`,
  `review_count` and `specs` on the product, asked with the products. A product without them looks as before.
  See [Reviews, fit and material](README.md#reviews-fit-and-material--what-the-shop-says-of-the-product).
- **The editor's label on a card's image.** An editor's text in `descriptions` that starts with `[Bestseller]`
  puts «Bestseller» on the card's image, where the promotion badge goes (under it when both), and the rest under
  the name. 1–24 characters, otherwise the text shows as it is (brackets with only an invisible character are
  dropped); the catalogue's description is never read this
  way. `badge` on `<vio-product>` sets it directly; `--vio-card-label-{bg,color,radius}` style it. See
  [Options of the detail and the product cards](README.md#options-of-the-detail-and-the-product-cards-032).

### ⚠️ Upgrade notes
- **An editor text in `descriptions` that starts with `[…]` is now a label.** `[Bestseller] Warm` paints
  «Bestseller» over the card image and «Warm» as the description. A host whose texts start with brackets for another
  reason changes how they look; texts without them look as before.
- **Reviews and specs need the gateway that has them** (`Product.review_rating`, `review_count`, `specs`). An
  older gateway refuses the products query with them: the SDK asks once more without them and remembers it for
  the page — the products still come, one request later on the first load. Deploy the gateway first.
- A reel's cards can now carry «Fri frakt» with no change on the page. A host that drew its own badge over the
  reel's cards removes it; to show none, `free-shipping-label=""`.

## 0.51.0 — 2026-12-09

### Changed
- **The reel is a module of its own: a page without a reel does not download it.** `@vio-live/web-sdk/ui` and
  `/react` no longer include `<vio-reel>` (17 kB gzipped less for every page: `/ui` goes from 100 to 84 kB of its
  own code). A page gets the reel in one of three ways:
  - `import '@vio-live/web-sdk/reel'` (React: `@vio-live/web-sdk/react/reel`): part of what the page loads, defined
    at once. For a page that shows a reel;
  - the tag alone, with `/ui`: the SDK sees a `<vio-reel>` in the document — on load or added later — and downloads
    the reel then;
  - `await loadVioReel()` (from `/ui`): now, by name.

  Measured on a 4G phone profile with the same video (first frame, median of five first visits): 4.96 s before this
  release's reel, 4.95 s with the new reel imported, 5.04 s with the tag alone. See
  [Shoppable video](README.md#shoppable-video--vio-reel).

### Added
- Entries `@vio-live/web-sdk/reel` (`VioReel`, `registerVioReel()`) and `@vio-live/web-sdk/react/reel` (`<VioReel>`,
  now also with `onReelExpanded`); `loadVioReel()` in `@vio-live/web-sdk/ui`.
- `npm run check:dist`, run before every publish: each entry registers its elements in its own file, and the reel
  is only in the two reel entries.

### ⚠️ Upgrade notes
- **A page with `<vio-reel>` that imports `@vio-live/web-sdk/ui` needs no change** — the reel arrives one request
  later. Add `import '@vio-live/web-sdk/reel'` where a reel is shown to have it at once.
- **`VioReel` moved.** The class is no longer a value exported by `@vio-live/web-sdk/ui` (it is a type there), and
  the React component is no longer exported by `@vio-live/web-sdk/react`. Import them from `@vio-live/web-sdk/reel`
  and `@vio-live/web-sdk/react/reel`.
- **`customElements.get('vio-reel')` right after importing `/ui` is `undefined`** on a page whose reel has not been
  seen yet. Wait with `customElements.whenDefined('vio-reel')`, or `await loadVioReel()`.
- **A `<vio-reel>` inside a shadow root** is not seen by the SDK's watch of the document: import
  `@vio-live/web-sdk/reel`, or call `loadVioReel()`.
- A host that bundles the SDK gets the reel as a chunk of its own in its build (as the product page, the cart and
  the checkout already are).

## 0.50.0 — 2026-12-09

_Not published to npm by itself: it reaches npm inside 0.51.0._

### Changed
- **`<vio-reel>` has the look and the behaviour of the publisher's reel.** In the article it is a 9:16 column with
  one video (arrows and «1/3» for the others); the expand button lays it over the page as a vertical feed where the
  finger moves from one video to the next, with the next one already downloaded. Over the video: the brand's logo
  and name, the video's title, sound, the cart with its count, expand/close. At the bottom: «Direkte kjøp», «3
  produkter», white product cards (a lowered price shows the one before and «Salg»), the product of the current
  second marked «I videoen nå» with a pulsing frame, and a bar that shows where the video is and moves it. Tap pauses
  and plays; a reader's pause stays. See [Shoppable video](README.md#shoppable-video--vio-reel).
- **Covering the screen is a layer of the page, not the browser's fullscreen.** It works on an iPhone, and the
  product page, the cart and the checkout open over it while the video keeps playing. Before, the reel left
  fullscreen to open them.
- **The first product of a video is marked from its first second**, until a cue names another — also in a video
  without cues. Before, nothing was marked until the first cue.
- **A product that could not be loaded has no card.** Before, it kept an empty one.
- **The cart button of the reel is always there** (unless `no-shell`), with the number of items once there are any.
  Before, it appeared with the first item.

### Added
- `<vio-reel>`: the `expanded` attribute/property (reflected) and the event `vio:reel-expanded` (`{ expanded }`);
  the `products-label` attribute («Direkte kjøp»).
- Reel knobs: `--vio-reel-max-width`, `--vio-reel-card-radius`, `--vio-reel-highlight`, `--vio-reel-z`.

### Fixed
- A `<vio-reel>` that was given another `experience` object after the first one was drawn showed it without playing
  it. It plays.

### ⚠️ Upgrade notes
- **The reel looks different after the bump, with no change on the page**: a centred 9:16 column at most 420 px
  wide (it was as wide as its container, `min(85vh, 100vw·16/9)` tall), square corners, wider cards. To keep a size
  of your own: `--vio-reel-max-width` and/or `--vio-reel-height`; corners: `--vio-reel-radius`,
  `--vio-reel-card-radius`; cards: `--vio-reel-card-width` (now a share of the reel, `78%`; it was `232px`).
- **`--vio-radius-lg` no longer rounds the reel** (it still rounds the product page and the cart). Use
  `--vio-reel-radius`.
- **A page with its own `<vio-product-detail>`, `<vio-cart>` or `<vio-checkout>` needs no change** — the reel uses
  them, as before. They must sit above `z-index: 90` to open over a reel that covers the screen (the SDK's own are
  at 998 and above); or lower the reel's layer with `--vio-reel-z`.
- **A host that listened to `fullscreenchange` for the reel** gets nothing now: listen to `vio:reel-expanded`.
- While a reel covers the screen its view is a child of `document.body` (`[data-vio-reel-stage]`); the `<vio-reel>`
  element does not move. CSS that reaches the reel through `::part(reel)` applies while it is in the article, not
  while it covers the screen.

## 0.49.0 — 2026-12-09

_Not published to npm by itself: it reaches npm inside 0.51.0._

### Changed
- **`<vio-reel preview>` can be bought from.** A product card of a reel in preview opens the product page, and the
  cart, the reel's cart button and the checkout follow, as for a reader. Before, a preview opened none of them. It
  still declares no slot and reports nothing. `no-shell` turns it off, as on any reel.

### Added
- **Studio: `vio-studio-preview`, cancelable.** Fired when Preview is pressed. A host that calls `preventDefault()`
  shows its own preview — a page with its own address, where the purchase opens too — and the editor's dialog does
  not open. A host that does nothing gets the dialog as before.

### ⚠️ Upgrade notes
- The studio's own Preview dialog is as it was: its reel has `no-shell`, so a product card opens nothing there.
- A page that shows a draft in a `<vio-reel preview>` of its own now gets the product page, the cart and the
  checkout from it. If that page has its own, or wants none, add `no-shell`.

## 0.48.1 — 2026-12-08

### Fixed
- **A cart line with the brand's promotion strikes the product's «før-pris».** When the product has a compare-at
  price above its price (the product page's «Opprinnelig»), the line in the cart and in the checkout's summary
  strikes that price over what one unit costs with the promotion (1 299 Kr → 674,25 Kr), as a line without a
  promotion already did. Before, it struck the current price (899 Kr), so the cart and the product page disagreed.
  Without a compare-at price above the price, the line is as before. «Du sparer» does not change: it still adds up
  the discounts and the free shipping.

### ⚠️ Upgrade notes
- Only a version bump: no code change on the host. Check a cart line with the brand's promotion on a product
  with a compare-at price: it strikes the product page's «Opprinnelig» price.

## 0.48.0 — 2026-12-08

### Added
- **`<vio-reel>` is the whole integration: one tag.** A page with no `<vio-product-detail>`, `<vio-cart>` or
  `<vio-checkout>` of its own gets them from the reel at the first need (a product card, the cart button), with the
  experience's look, and the reel opens the checkout it added. The reel shows a cart button once the cart has
  something. `no-shell` leaves all of it to the page. README → *Shoppable video*.
- **The slot decides what a reel plays.** An experience put in the reel's slot from the Vio dashboard plays in place
  of the page's `experience-id`; a reel can carry only `vio-slot`. `Vio.experienceForSlot(slot)`.
- **`video_start` says how long the reader waited** for the first frame (`props.startup_ms`) and the quality it
  started in (`props.height`). `Vio.analytics.currentSessionId()`.
- `preview` on `<vio-reel>` (an editor's preview: no slot declared, nothing reported) — the studio sets it.
- **Studio: the editor of Vio reel experiences, as web components** — a new entry, `@vio-live/web-sdk/studio`, with
  `<vio-reel-studio>` (the experiences of a campaign: list, create, edit in place) and `<vio-reel-editor>` (one
  experience: title, videos by upload or by the address of a file (both served as streaming), products from the
  sponsor's catalogue, cues, theme tokens, save,
  preview in the real `<vio-reel>`, publish, restore a revision, delete). The same editor for Vio's dashboard and for
  a publisher's CMS; English and Norwegian Bokmål (`lang="nb"`). Events: `vio-studio-saved`, `vio-studio-published`,
  `vio-studio-deleted`, `vio-studio-error`, `vio-studio-close`. README → *Studio*. **Publish** is off and reads
  "Published" while the saved draft is already what readers get, and the header says "Unpublished changes" when it is
  not (`unpublishedChanges` of the experience, from the service).
- **`createSessionTransport({ session })`** (same entry): connects the editor to Vio with a short-lived editor session
  your page gets from your own server; an expired session is renewed by itself. `StudioClient`, `createFetchTransport`
  and `StudioError` for a host that talks to the experiences routes from code or through another door.
- **`createEditorSession()`** in a second new entry, `@vio-live/web-sdk/studio/server`: what a publisher's server calls,
  with the surface's management key, to open that session. **Server only.**

### Changed
- **The reel's video goes first: 5.0 s → 3.7 s to the first frame** on a 4G phone profile, first visit. The reel is
  drawn as soon as the experience is known (the products fill their cards after); until the first frame the surface
  snapshot and the code of the detail, the cart and the checkout wait (5 s at most); the first pieces of the stream
  are asked for at once; a reel more than a screen away downloads no video. README → *Shoppable video*.
- **HLS goes through `hls.js` everywhere but on Apple's browsers** — also in Chrome, whose own player was slower to
  start and stayed on the lowest quality. The first segment is light on a slow connection; then the measured speed
  decides, never above what the player draws.
- **The video events are once per visit, not per page view**: a reader who comes back to an open tab in a new
  analytics session starts again (`video_start`, the marks, the end, the sound). `video_start` is sent with the first
  frame — or, when none came, before anything else of that video.
- The build has two more entries. Nothing of the studio is in what the reader entries (`.`, `/core`, `/ui`, `/react`,
  `/preload`) load; two small modules they already had (the environments table and the HLS loader) are now chunks of
  their own because the studio uses them too.

### ⚠️ Upgrade notes
- **A page with a `<vio-reel>` and no `<vio-product-detail>` / `<vio-cart>` / `<vio-checkout>`** now gets them from the
  reel when a card is tapped. If your page shows the product its own way on `vio:product-click`, add `no-shell` to the
  reel. A page that already has the three elements sees no change.
- **A page with a reel that is on screen when it loads**: the surface snapshot and the detail/cart/checkout code now
  start after the reel's first frame (5 s at most). Product cards elsewhere on that page ask the API meanwhile.
- **Nothing to do for a page that shows products without a reel**: no element, event or API it uses changed.
- **A CMS that mounts the studio**: the management key stays on your server — import `…/studio/server` only from server
  code, never from a page (it refuses to run where there is a `document`). The preview needs `Vio.init({ apiKey })`
  with the surface's public key on the editing page; do not start the analytics there (`Vio.analytics.start()`), the
  preview's reel would report as a reader's.
- **The campaigns service has to have the editor routes** (`/v2/experiences/sessions`, `/:id/catalog`,
  `X-Editor-Session`) deployed in the environment the studio points at.

## 0.47.1 — 2026-12-08

### Changed
- **«Frakt & retur» on the product page shows the campaign's free shipping** (ADR-0051): the delivery the
  page's campaign makes free — and any that costs no more — reads «~~29 Kr~~ Gratis» on a soft green row,
  with a pill «Bare i artikkelen» under its name. Also once the cart has lines, whatever delivery it chose:
  the product bought here comes from the campaign. A code's free shipping on the cart marks the deliveries it
  covers the same way, without the pill. The pill's text is `DISCOUNT_TEXT.campaignFreeShippingTag`.

### ⚠️ Upgrade notes
- Nothing to do: a page without a campaign free shipping looks as before.

## 0.47.0 — 2026-12-07

### Added
- **The campaign's free shipping** (ADR-0051): a campaign can make one of the brand's shipping methods free, set
  per campaign and brand in Vio's dashboard, with no code. The product page shows «Gratis frakt» under the price,
  as for a code whose name is hidden:
  - once the brand's cart has a line, from the cart (`shipping_discounts` with `source: "CAMPAIGN"`): the cart is
    the truth, so without it in the cart nothing shows;
  - before, from the bootstrap (`commerce.freeShipping: { shippingId, name, countries }` on the brand's block of
    the page's campaign), only for the page's country. «Frakt fra 39 Kr» says «Gratis frakt» when that method is
    among the product's rates (Commerce makes free any rate that costs no more than it).
- **«Dine rabatter» names it**: its own row «Gratis frakt» with what it takes off, never as a code and with no
  «Fjern»; «Du sparer» counts it and «Frakt» says «Gratis». A code on the cart keeps its own row, as before.
- `Vio.campaignFreeShipping(sponsorId, { campaignId })`: the bootstrap's, checked (`null` without one).

### Changed
- The cart of a brand whose campaign gives free shipping asks Commerce what takes its shipping off (GetCart
  `shipping_discounts`), also after every change of its lines, as with a code or a promotion.
- With only the campaign's free shipping on the cart, the notes and errors about the ways to pay say
  «kampanjerabatt» and never offer to remove it, as with the brand's promotion.

### ⚠️ Upgrade notes
- Needs Commerce with ADR-0051 (campaigns sends `commerce.freeShipping`, shopcart answers `source: "CAMPAIGN"`).
  With an older Commerce, or a campaign without it, nothing changes. Codes and the brand's promotions
  show as before.

## 0.46.5 — 2026-12-07

The brand's promotions discount at most their maximum of units, and the checkout says why a payment stopped
when the cart changed. Also brings 0.46.3 and 0.46.4, which were tagged on `main` but never published.

### Fixed
- **A promotion's maximum is how many units it discounts, not a condition**
  ([#194](https://github.com/vio-live/vio-web-sdk/pull/194)): with more units than the promotion's maximum (80 in
  the brand's shop), the product page and the cart still show the promotion and its price, and the total discounts
  at most that many units, the cheapest first, as the brand's shop and Commerce do. Before, the page hid the
  promotion and called the purchase unmet. See
  [The brand's own promotions](README.md#the-brands-own-promotions--applied-by-commerce-no-code-adr-0044).
- **Why a payment stopped, in Norwegian** ([#195](https://github.com/vio-live/vio-web-sdk/pull/195)):
  - the cart changed while Vipps was being started: «Handlekurven ble endret. Se over handlekurven og prøv igjen.»;
  - a payment for this cart is already starting (a double tap): «En betaling for denne handlekurven pågår
    allerede. Vent litt og prøv igjen.»;
  - back from Vipps, the payment was for another cart than the one there is now, so Commerce made no order and
    cancelled the authorization: the checkout opens again with «Handlekurven ble endret mens du betalte, så
    betalingen ble avbrutt. Ingenting er trukket. Se over handlekurven og prøv igjen.»
- **Free shipping comes off the «fra» shipping and total too** (0.46.3,
  [#190](https://github.com/vio-live/vio-web-sdk/pull/190)): with several rates and none chosen, «Frakt» shows the
  cheapest rate struck through and «Gratis (CODE)», and «Totalt fra» is that much lower, as in «Dine rabatter» and
  «Du sparer».
- **The «−n %» beside the reference price** is in the reduced price's colour, as on the brand's web (0.46.4,
  [#192](https://github.com/vio-live/vio-web-sdk/pull/192)).

### ⚠️ Upgrade notes
- Needs Commerce with ADR-0049 (shopcart `CART_CHANGED` and `PAYMENT_IN_PROGRESS`, promotions discounting at most
  their maximum of units). In production since 2026-12-05; with an older Commerce the new texts never show and the
  rest behaves as before.
- No API, attribute or event changes. A host on 0.44.x or older should also read the upgrade notes of 0.45.0 to
  0.46.2 below.

## 0.46.2 — 2026-12-04

The product page says when the cart already has free shipping from a code.

### Added
- **Free shipping from a code on the product page**: under the price, after the brand's promotion, the free
  shipping the brand's cart has from a code, as the cart names it: «ALLERFRAKT · Gratis frakt» when the campaign
  shows its code (or the shopper typed it), just «Gratis frakt» when it does not. The line under the price says
  «Gratis frakt» instead of «Frakt fra 39 Kr» when the code takes the cheapest delivery off. In the soft green of
  «Dine rabatter» (same variables); part `free-shipping`.

### Upgrade notes
- It shows once the brand's cart has a line: before, the page knows the campaign's code only by reference
  (`discount: { ref }` of the bootstrap), so on the first product, with the cart empty, it does not show.

## 0.46.1 — 2026-12-04

On a phone the cart shows its products and what they come to together.

### Changed
- **The cart's totals scroll with the lines**: «Dine rabatter», the code field, «Sum», «Frakt», «Du sparer»,
  «Totalt» and the brand's promises sit right under the products and scroll with them. Only the ways to pay
  stay fixed at the bottom of the cart, so the last thing in it is the payment button (with the totals in the
  fixed footer, the products got a sliver of the sheet on a phone).

### Upgrade notes
- A host that styled the cart's footer (`.footer` has no part) to hold the totals: they are in a new part,
  `cart-summary`, inside the scrolling body. The parts of the rows (`cart-shipping`, `cart-total`,
  `cart-discount`, `discount-list`, `highlight`, …) are unchanged.

## 0.46.0 — 2026-12-04

The cart names every discount together and says what they save, and the brand's prices show exactly as its web
does (compared with villoid.no on the same products). 0.45.1 was prepared but never published: its changes are
here.

### Changed
- **«Dine rabatter» in the cart**: every discount the cart has, together, over the totals — the brand's
  promotions that apply («EKSTRA25 · 25 % rabatt · −1 067 Kr»), the code on the cart with its «Fjern» (a
  campaign's code is named by its free shipping's title when it has one, else «Kampanjekode»; never by its
  code), a free shipping, and the promotions still locked with what they lack («Legg til én vare til for å låse
  opp 25 % rabatt.»). In a soft green (`--vio-discount-bg`, `--vio-discount-border`, `--vio-discount-color`,
  `--vio-discount-strong`); a locked one dashed. The code no longer shows in a field that looks like one to fill
  in; the field stays only to type a code.
- **«Du sparer»**: what the discounts and the free shipping save together, over «Totalt».
- **No promotion pill over the lines**: the promotion and what it lacks are in «Dine rabatter»; over the lines
  only the products that would unlock it, under «Legg til for å få PARTY25».
- Several discounts are one «Rabatter» row in the totals (each is named in the list); one keeps its own row.
- **Whole kroner**: a shop priced in whole kroner shows every amount of its price display rounded to
  the krone, half up — the main price, «Opprinnelig» and «Siste laveste pris» (a 25 % promotion on
  1 139 Kr shows «854 Kr»; the cart still charges 854,25). The percentages are worked out from the
  exact amounts. On the cards, the product page and a host's own cards. See
  [README → The price before and after](README.md#the-price-before-and-after--switched-on-per-brand-in-vio-adr-0046).
- **«Siste laveste pris» only on a reduced product**: a product that shows no reduced price (no
  promotion, compare-at not above its price) shows no lowest-price line, even with a lowest price.
- **The product page's promotion block**, in the brand's words: «Rabatten din på 25 % ekstra er
  aktivert» on a product already on sale (else «… 25 % er aktivert»), and «Gjelder ved kjøp av 2
  varer over 699 Kr totalt» (it said «for minst 699 Kr»; the amount still counts once it is
  reached). The banner and the other condition lines keep «for minst».

### Upgrade notes
- A host that styled `::part(promotion-pill)` in the cart: the cart has none now (the product badges keep
  theirs). New parts: `discount-list`, `discount-entry`, `discount-entry-title`, `discount-entry-detail`,
  `discount-entry-value`, `cart-savings`.
- The checkout's own code field is unchanged.
- A host that reads the texts of the product page's block, or the main price of a card with the price
  display on, sees the new ones.

## 0.45.0 — 2026-12-03

### Added
- **The brand's own automatic promotions (ADR-0044)**, applied by Commerce in the cart with no code: a badge with the
  promotion's title and the price with it (the price before struck through) on `<vio-product>`, the carousel's cards
  and `<vio-product-detail>`; a «Kampanje (TITTEL)» row in the cart, the checkout's summary and the receipt; per brand,
  the pill «TITTEL · Spar X» and what the cart still lacks («Legg til én vare til for å låse opp 25 % rabatt»…). With a
  promotion on the cart only the ways to pay that take discounts can pay («Med kampanjerabatt kan du bare betale med
  Vipps.»). See [README → The brand's own promotions](README.md#the-brands-own-promotions--applied-by-commerce-no-code-adr-0044).
- `<vio-product price-amount compare-at-amount price-currency>`: the price as a number, for the promotion's price.
- `Vio.livePromotion()`, `Vio.sponsorPromotions()`, `promotionUnitPrice()`, `promotionPrices()`, `cartDiscountParts()`,
  `bestPromotionHint()` and the types `SponsorPromotion`, `CartPromotion`, `CartPromotionHint`. `SponsorCartState`
  carries `promotions` and `promotionHints`, `CartLineItem` `promotionId`; `vio:cart-updated` carries both.
- Payment refusals `PROMOTION_CHANGED` (the cart is read again: «Kampanjen er endret – prisene er oppdatert.»),
  `PROMOTION_PAYMENT_METHOD_UNSUPPORTED` and `PROMOTION_MARKET_MISMATCH` («Kampanjen gjelder bare for levering i
  Norge.», from the promotion's `markets`).
- The product page works out whether **this purchase** gets the promotion (the quantity chosen, with the brand's cart
  as it is, against `minQuantity`, `maxQuantity` and `minSubtotal`). When it does not, the badge and price stay with
  its conditions under them («Kampanjepris ved kjøp av 2 varer for minst 699 Kr») and «Kjøp nå med Vipps» / Apple Pay
  add to the cart and open the checkout instead of paying the list price in one tap. When it does, only the ways to
  pay that take discounts are on, as with a discounted cart — and the line under Vipps («Betaler hele handlekurven ·
  n varer · total») says the total with the promotion, as Commerce will charge it (no amount when it cannot be
  worked out).
- **Automatic promotions on host pages (ADR-0047)**: a host's own cards with `data-vio-product-id` and
  `data-vio-sponsor-id` get the promotion's badge and price (in `[data-vio-price]`, the brand's before-and-after when it
  is on), cards added later included; `[data-vio-campaign="<id>"]` gets the campaign banner when the campaign's brand
  has `commerce.promotionBanner`. Nothing on a page without the attributes. See
  [README → Automatic promotions on host pages](README.md#automatic-promotions-on-host-pages-adr-0047).
- Review fixes: a free-shipping discount is dropped from the cart as soon as a change's answer does not say it (lines,
  shipping) and the cart is read again — a cap the new rate is above never shows a total too low; «Gratis» only for a
  known rate the discount covers («Beregnes i kassen» and «fra» stay); the product page's «−X%» is against the price
  struck beside it; the lowest-price line is hidden when the difference rounds to 0 and struck only when above the main
  price; the banner says a free-shipping cap; the free-shipping market refusal says «Gratis frakt gjelder …»;
  GetCheckout asks the discount fields only when a discount may be on the checkout.
- Back from Vipps with an address outside the countries of the brand's promotion or free shipping (Vipps' status
  `PROMOTION_MARKET_MISMATCH`: no order, the reservation released), the checkout says «Kampanjen gjelder bare for
  levering i Norge.» (or the general sentence) instead of a failed payment, and the cart stays.
- A cart that shows a promotion is read again when the promotion ends, and when the tab comes back into view after
  it ended.
- **Free shipping (ADR-0045)**: a free-shipping code or the brand's free-shipping promotion strikes the shipping
  price and says «Gratis (KODE)» / «Gratis (TITTEL)» in the cart, the checkout and the receipt; hint «Handle for X til
  for gratis frakt.». **Suggestions** under a brand's hint (up to three products of the channel already on the page
  that unlock it, «Legg til» / «Velg»). **`<vio-promotion-banner>`**: the brand's live promotion as a campaign header
  (title, «25 % ekstra» / «Gratis frakt», «t.o.m. 06.12», conditions). **Badge colours** from the bootstrap on the
  badge, the pill and the banner. As the brand's own cart: the pill says «Tilgjengelig» («Spar X» above 500 kr), a
  promotion line has a chip and its unit price struck → promotion price; the product page shows «−25%» and, in the
  badge colour, «Rabatten din på 25 % er aktivert» with its conditions. `Vio.channelProducts()`.
- **The price before and after, switched on per brand in Vio (ADR-0046)**: with `commerce.priceDisplay.enabled`, the
  cards and the product page show the main price (the promotion's, else the sale price; red when reduced),
  «Opprinnelig: <s>veiledende</s> −X %», «Siste laveste pris: <s>laveste</s> −Y %» and an info note. Off (`null`):
  prices as always. `<vio-product compare-at-amount lowest-price-amount>`, `Product.lowest_price` (asked only for a
  brand that shows it), `Vio.priceDisplay()`. See
  [README → The price before and after](README.md#the-price-before-and-after--switched-on-per-brand-in-vio-adr-0046).
- Promotions without an end (`endsAt: null`) are accepted; `markets: []` applies nowhere (`null`: everywhere);
  `maxQuantity`, when the bootstrap sends it, hides the promotion's price above it.

### Changed
- A cart line Commerce answers with a discount now turns off the ways to pay that do not take discounts, as a code on
  the cart did (a promotion unlocked by the last change, before the cart is read again).
- GetCheckout asks for the promotions (once more without them for a gateway that does not know them).

### Upgrade notes
- **Backends first**: the badge needs `commerce.promotions` in the bootstrap (campaigns), the cart rows need the
  gateway's `promotions` / `promotion_hints` / `price.promotion_id` (graphql) and shopcart applying them. Without
  them nothing shows and nothing changes.
- **Replit**: add `data-vio-product-id` and `data-vio-sponsor-id` on `.seo-product-card` and `data-vio-price` on its
  `.price` (README → Automatic promotions on host pages); the rest is managed in Vio's dashboard per campaign.
- A host that draws its own `<vio-product>` cards sets `price-amount` (and `compare-at-amount`, `price-currency`) to
  show the promotion; server-rendered cards that do not use the element need their own badge (`Vio.livePromotion` +
  `promotionUnitPrice`).
- For a cart whose brand has a live promotion — or a discounted line without a code — the SDK sends one more GetCart
  after each change of its lines.
- A cart with a code or a promotion in play asks GetCart for `shipping_discounts` too (gateway feature
  `cart_shipping_discounts`; GetCheckout: `checkout_shipping_discounts`). The fields are written from ADR-0045 ahead
  of the gateway: until it has them the SDK sends the query once more without them, once per page load.
- The promotion lead lines end with a full stop now («… 25 % rabatt.»).
- **TypeScript**: `CartPromotionHint.kind` is new and required; `SponsorPromotion.kind`, `badge`, `maxShippingPrice`
  are new; `SponsorCartState.shippingDiscounts`.
- **TypeScript**: `DiscountReason` / `DiscountPaymentReason` (and `DISCOUNT_PAYMENT_REASONS`) gain
  `PROMOTION_CHANGED`, `PROMOTION_PAYMENT_METHOD_UNSUPPORTED` and `PROMOTION_MARKET_MISMATCH`; a host with an exhaustive
  `switch` over them has to handle the three. `SponsorPromotion.endsAt` is `string | null`.

## 0.44.1 — 2026-11-30

### Fixed
- **Every card image was downloaded twice.** 0.44.0 gave the browser the 500 px and the 1024 px files in a `srcset`
  and let it choose. Measured on Boots' article the same day (Lighthouse, a 412 px phone at 1.75x): each card image
  came first as the 500 px file and again as the 1024 px one when the page mounted — 450 KB on top of the 130 KB that
  were needed — and on a 3x phone a two-column card loaded the 1024 px file (118 KB where the 500 px JPEG of before
  was 34 KB), so the second card painted about 2 s later on a slow connection. **`imageSources()` now gives one file
  per place, `src` alone**: `'card'` the 500 px WebP, `'detail'` the 1024 px one, `'thumb'` the 150 px one. `srcset`
  and `sizes` are never set. The SDK's own cards, reel tiles, product detail and line thumbnails load that one file.

### Changed
- `<vio-product image-src="…">`: the file the card paints when it is not `image-url`. `image-srcset` and
  `image-sizes` stay for a host that wants a `srcset` of its own; the SDK no longer sets them.

### ⚠️ Upgrade notes
- **A host that uses `imageSources()` only has to bump**: `srcset` and `sizes` come undefined, so an `<img>` written
  as 0.44.0 asked (leave them out when undefined) ends with `src` alone. A card as wide as the page is better asked
  as `'detail'`.

## 0.44.0 — 2026-11-30

### Added
- **`imageSources(image, role)` and `primaryImage(product)`**: which file of a product image to load for where it
  is painted (`'card'`, `'detail'` or `'thumb'`), as `src` + `srcset` + `sizes`. Every product image of Commerce's own
  storage now comes with `image.sizes { thumbnail_webp medium_webp large_webp }` — WebP variants of 150, 500 and
  1024 px, from `getByIds()` and from the CDN snapshot. README → *Image sizes*.
- **`<vio-product image-srcset="…" image-sizes="…">`**: the card loads the variant that fits instead of `image-url`.

### Changed
- **The SDK's own images load the size they need, as WebP.** `<vio-product-carousel>` cards and `<vio-reel>` tiles
  load the 500 px variant (the 1024 px one on a wide or dense screen); the product detail loads the 1024 px one, the
  500 px one on a narrow screen, and 150 px thumbnails in its gallery strip. Until now all of them loaded
  `image.url`: the 1024 px file in the original format, or the merchant's own file — on Boots' article, 4.8 MB for
  17 products where the 500 px WebP files add up to 0.27 MB (2026-11-30). An image without variants (`sizes: null`,
  one still on the merchant's host) loads `url` as before.
- **The line thumbnails of the cart and of the checkout load the 150 px WebP** (the 500 px one on a dense screen)
  instead of the 1024 px file. A cart line keeps the sizes of its image (`CartLineItem.imageSizes`) from the product
  it was added from — `addProduct()` takes them from the product, `addManual({ imageSizes })` from the host — and
  through Commerce's answers about the cart. `imageUrl` is unchanged: it is what the payment providers get. A line
  without them (a cart kept from before, an image on the merchant's host) paints `imageUrl` as before.

### ⚠️ Upgrade notes
- **The product query now asks for `images { sizes { … } }`.** QA and prod have the field since 2026-11-30. A gateway
  without it gets the same query once more without `sizes` and the page works as before (`image_sizes`, one more
  gateway feature of `withGatewayFeature`); the console says so once.
- **A host that paints its own cards** (Replit) gets nothing from the bump alone: replace its own choice of file
  (`…large.jpg` → `…medium.jpg`) with `imageSources(primaryImage(product), 'card')` and put `src`, `srcset` and
  `sizes` on its `<img>`. `image.url` and `primaryImageUrl()` are unchanged.

## 0.43.0 — 2026-11-27

### Added
- **`snapshotUrl()`** in `@vio-live/web-sdk/preload`: the address of the surface's snapshot script, for a host that
  renders on a server and writes the `<script async>` in its HTML — the snapshot then starts with the page, not after
  the host's JavaScript. The SDK already used a tag with that address found on the page. README → *Loading fast*.

### Changed
- **`getByIds()` while the snapshot is still loading waits up to 350 ms before it also asks GraphQL.** Until now both
  were asked at once and the first answer won: on an article with 18 blocks that was 18 GraphQL requests thrown away,
  all answered by the snapshot first (Boots, 2026-11-27). A snapshot that says it cannot answer sends the question to
  GraphQL at once; after the wait both run as before.
- **`getByIds()` calls made in the same turn are sent as one GraphQL request** when they ask the same thing (currency,
  country, image size, `useCache`) for different ids — at most 50 ids per request. Each caller gets its own products.

### ⚠️ Upgrade notes
- A `getByIds()` that was **joined** with others returns its products **in the order it asked for them**, leaving out
  the ids the API does not return. A call on its own still gets the API's answer untouched. Code that maps the answer
  by id (as the README does) sees no difference.
- Nothing to change in a host. To gain the most: write the snapshot's `<script async>` in the HTML (`snapshotUrl()`).

## 0.42.0 — 2026-11-26

### Added
- **The price before, in the cart and the checkout.** A product whose shop cut its price (a «før-pris» in Commerce,
  `compare_at`) now shows that price struck through over what the line costs — in the cart, in the checkout's summary
  and on the receipt, as the product detail already did. A line with a discount code too shows the «før-pris» struck
  through and what it costs with the code. Nothing adds the cuts up (no «Du sparer» row), and what is paid does not
  change. README → *Price cuts and payment logos*.
- **Payment logos under the buy buttons of a brand paid with Kustom.** Klarna, Vipps, Visa, Mastercard, Apple Pay,
  Google Pay and Kustom's mark, under «Kjøp nå» in the product detail and under «Til kassen» in the cart — only when
  the brand's way to pay is Kustom. Same README section.
- A cart line carries `compareAtPrice`; `lineBeforeTotal`, `lineSavings`, `cartSavingsTotal`, `compareAtFromPrice`
  are exported; `addManual` takes `compareAtPrice`. Theme: `paymentMarksDisplay`. Parts: `payment-marks`,
  `payment-mark`, `payment-marks-provider`.

### Changed
- **A line with a discount code draws its two prices one over the other**, the struck-through one on top, instead of
  side by side: two prices in a row squeezed the product's name on a phone. Cart, checkout summary and receipt.

### ⚠️ Upgrade notes
- Nothing to do in the host. Both show by themselves: the struck-through price for products with a «før-pris» above
  their price in Commerce, the logos for brands paid with Kustom. Check the pages of such brands once after bumping.
- To hide the logos: `applyVioTheme({ paymentMarksDisplay: 'none' })`.
- The logos are the six Kustom's checkout takes in Norway, for every Kustom brand. A Kustom brand that does not take
  one of them would show a logo too many — hide the strip on its pages until the list can be set per brand.
- The bundle grows about 5 kB compressed (the logos are inline: no request, nothing to allow in a CSP).
- A cart kept in the browser from before the upgrade gets its «før-pris» with Commerce's next answer about the cart
  (the drawer refreshes it on opening).

## 0.41.2 — 2026-11-25

### Changed
- **The shipping rates of a product come from the CDN snapshot too.** `getShippingRates()` answers from the
  surface's snapshot when it has the product for the page's market and its copy carries the rates (campaigns writes
  them since 2026-11-25). Until now it asked GraphQL once per card, without cache: 17 queries on the Boots article's
  load. Anything the snapshot cannot answer (still loading, another market, an older snapshot without the rates) asks
  GraphQL as before.

### ⚠️ Upgrade notes
- Nothing to do in the host. Until campaigns writes the rates into the snapshot (vio-campaigns-microservice#48), the
  SDK asks GraphQL as before.

## 0.41.1 — 2026-11-25

### Fixed
- **A brand paid only with Kustom no longer shows its Vio rate as a shipping price before the checkout.** Kustom picks
  the delivery and its price inside its widget (the brand's Shipping Assistant), so the brand's rate in Vio is only a
  placeholder: Boots has one at 1 kr so that a host does not read it as free shipping. The product detail now says
  «Frakt beregnes i kassen · 14 dagers angrerett» instead of «Frakt fra 1 Kr», and «Frakt & retur» lists no rates.
  The cart says «Frakt: Beregnes i kassen», shows no total with that rate, and says «Frakt velger du i kassen.»
  A brand also paid with something else (Vipps…) keeps its rates as before. The rule is
  `shippingPickedAtCheckout(sponsor.commerce)`: every `paymentMethods` entry is `kustom`.

## 0.41.0 — 2026-11-25

### Added
- **The surface's CDN snapshot paints the first products without the API.** `Vio.init()` loads the snapshot
  campaigns publishes every ~90 s (`container.vio.live`, a `<script>`). While it is fresh, `Vio.bootstrap()` and
  `getByIds()` answer from it, and the API's bootstrap still replaces it in place. See the
  [README](README.md#loading-fast-the-cdn-snapshot-and-preloadvio).
- **`@vio-live/web-sdk/preload`**: `preloadVio({ apiKey, environment, platform })`, a few KB to call before the SDK
  loads. It starts the snapshot and opens the connections to the API, GraphQL and the CDN.
- **`Vio.init({ snapshot: false })`** turns the snapshot off, for a page whose CSP does not allow scripts from
  `https://container.vio.live`.
- `Vio.init()` adds `preconnect` hints to the API, GraphQL and the CDN.
- **`loadVioElements()`** (from `./ui`): loads and defines the detail, the cart and the checkout now, and resolves
  with their classes.

### Changed
- **`./ui` loads the detail, the cart and the checkout in a second step.** Importing `./ui` defines the cards at
  once (`vio-product`, `vio-product-carousel`, `vio-reel`). The other three, about 80 % of the UI's code, come in
  their own chunk when the browser is idle, or at once when the page needs one. Before the first products the
  SDK now weighs about 78 KB gzipped instead of 138 KB. Nothing done meanwhile is lost: `show()` / `close()` on
  one already in the document, and a card's `vio:product-click`, are replayed once it is defined. The React entry
  is unchanged: it defines everything at once.

### ⚠️ Upgrade notes
- **`VioCart`, `VioCheckout` and `VioProductDetail` are no longer values exported by `./ui`** (types only).
  A host that used the classes takes them from `await loadVioElements()` or from `./react`. A host that creates
  one of these elements and calls `show()` in the same task should `await loadVioElements()` first. One already
  in the document waits by itself.
- **Replit:** drop the server-side bootstrap (`/api/vio/bootstrap`) and the `cachedBootstrap` assignment. Call
  `preloadVio()` as soon as the key is known, then `Vio.init()` and `await Vio.bootstrap()`. A bootstrap set from
  outside skips the snapshot.
- With a strict Content-Security-Policy, add `https://container.vio.live` to `script-src` or pass
  `snapshot: false`.
- Nothing changes until campaigns publishes the per-platform snapshot (`<hash>.<platform>.js`). Until then the
  SDK asks the API exactly as before.

## 0.40.2 — 2026-11-24

### Fixed
- **Kustom: the summary no longer says «Gratis» before Kustom names the shipping.** With Kustom picked, the
  shipping and its name are the widget's own pick, never a Vio rate it did not choose. Until the shopper has
  given an address and Kustom has a rate, the row reads «Beregnes ved kasse» and the total is the products alone.
  Before, the summary fell back to the brand's first Vio rate. Boots's only Vio rate is a 0 NOK placeholder,
  because its Shipping Assistant decides the shipping, so the summary read «Gratis» until the address was in
  (prod, 2026-11-24). After an address, the name was still that Vio rate's, next to Kustom's price.

## 0.40.1 — 2026-11-17

### Fixed
- **«Kjøp nå» on the page of the cart's gift.** With the product already in the cart as the gift, the Vipps note
  counted it once more («Betaler hele handlekurven · 3 varer · 2 625 Kr» for a cart of 2 lines and 1 260 kr). Now
  the note shows the cart as it is, and a «Kjøp nå» from that page adds nothing: it pays the cart as it is (#162).

## 0.40.0 — 2026-11-16

The reel reports what readers do with each video, so the dashboard can show views, watch time, retention and
product clicks per video. Also brings the fixes of 0.39.4, which was never published to npm.

### Added
- **Video analytics of the reel (ADR-0043).** `<vio-reel>` reports what the reader does with each video:
  `video_start` (with `props.autoplay`), `video_progress` at 25/50/75 %, `video_complete`, `video_watch` (seconds
  played, on pause, swipe, leaving the screen, the page hiding and every 30 s) and `video_unmute`. The reel's
  impression, list and product clicks carry `experience_id` / `experience_revision`, and the list and the click
  also `video_id` / `video_index`. New `AnalyticsContext` fields `experienceId`, `experienceRevision`, `videoId`,
  `videoIndex`, `videoPercent`, `watchSeconds` for a host's own player
  ([README «Shoppable reel analytics»](README.md#shoppable-reel-analytics--the-video-events)).

### ⚠️ Upgrade notes
- The collector must know the video events before a page sends them (vio-analytics with ADR-0043); an older
  collector rejects them one by one and keeps the rest of the batch.

## 0.39.4 — 2026-11-13

> Prepared but **never published to npm**; these fixes ship in 0.40.0.

The cart's gift is not added again from the product page, and a refused payment with a discount code no longer
suggests another way to pay.

### Fixed
- **The cart's gift is not added again.** A product the discount code gives away is one unit, and adding it again
  already changed nothing in the cart — but the product page still said «Lagt i handlekurven» and sent
  `vio:added-to-cart`. While the product is the gift, «Legg i handlekurv» is off, with «Produktet er allerede med som
  gave. Maks én gave per bestilling.» (`CartManager.giftLineFor`).
- **No «velg en annen betalingsmåte» when only Vipps can pay.** With a discount code on the cart and at most one
  offered way to pay that takes discounts, a payment error says «Prøv igjen.» only.

## 0.39.3 — 2026-11-12

A coupon the brand changed in its shop after it was applied is said on the cart.

### Fixed
- **A coupon the brand changed in its shop is said on the cart.** Commerce refuses the first payment when the
  coupon on the cart changed in the shop since it was applied (`COUPON_CHANGED`), so the shopper sees the new price
  first. The SDK did not know that word: the cart said nothing and opened the checkout. Now the cart says «Rabatten er
  endret av butikken. Handlekurven er oppdatert – prøv igjen.» and stays where it is (QA, 2026-11-12).

## 0.39.2 — 2026-11-12

Two fixes found in QA on the day of 0.39.1: a product added while the Kustom widget is open reaches the order,
and the gift of a discount code shows its picture in the cart.

### Fixed
- **Kustom: a product added while the widget is open reaches the order.** The update of the open Kustom order
  now waits for the cart change still on its way to Commerce (the widget stays suspended meanwhile). Before, it
  could read the cart a moment too early: Kustom kept the old lines and total while the page showed the new ones
  (QA, 2026-11-12).
- **The gift of a discount code shows its picture in the cart.** A line the page never drew itself — the gift a
  code adds, or a line another tab put in the cart — takes its image from Commerce, which sends it as a list; only
  an object was read, so those lines showed a grey square (QA, 2026-11-12).

## 0.39.1 — 2026-11-12

Two Kustom fixes: reopening the checkout keeps one order, and a tab whose checkout another tab replaced
stops instead of writing into the other tab's order.

### Fixed
- **Kustom: reopening the checkout no longer leaves an order behind.** Closed and opened again in the same
  tab, on the same page and for the same cart, the checkout takes up the checkout it already has while
  Commerce still has it open. Commerce then updates the same Kustom order instead of creating a new one each
  time. The tab keeps that checkout in `sessionStorage` (`vio.kustom.checkout.v1`), so it survives a reload,
  and never takes up another tab's.
- **Kustom with the same cart open in two tabs.** When another tab has replaced this tab's checkout, Commerce
  refuses this tab's update (`CHECKOUT_SUPERSEDED`). The widget comes down, Kustom is unselected and
  «Handlekurven ble endret i en annen fane…» shows; nothing mounts again by itself. Picking Kustom again
  builds a checkout of this tab's own. Before, the stale tab wrote its page into the other tab's order, and
  the shopper who paid there returned to the wrong article (QA, VIO-4707).

### ⚠️ Upgrade notes
- The two-tab fix needs the Commerce release where a Kustom order belongs to the checkout that asks for it
  ([vio-shopcart-microservice#120](https://github.com/vio-live/vio-shopcart-microservice/pull/120)). With an
  older Commerce, reopening works as above and two tabs behave as in 0.39.0.

## 0.39.0 — 2026-11-11

The campaign's discount code is applied by reference — the code never reaches the page — and only on brands
with a way to pay that takes discounts. Needs the Commerce release that serves `discount: { ref }`; see the
upgrade notes.

### Added
- **The campaign's code is applied by reference: the code never reaches the page.** The bootstrap names it
  only by an opaque reference (`discount: { ref } | null` on every sponsor block); the SDK asks Commerce to
  apply that campaign's code to the brand's cart (`ApplyDiscount(cart_id, campaign_id)`) and Commerce looks it
  up. Which campaign, when, its gift and its silence when refused are as before. A new reference (the
  dashboard set the code again) swaps it on the cart; none takes it off — without naming it
  (`DeleteAppliedDiscount(cart_id)`). See
  [README → The campaign's code](README.md#the-campaigns-code--set-in-the-dashboard-the-shopper-types-nothing).
- **«Fjern» where no way to pay takes the code on the cart.** The checkout and the cart drawer say so under
  the buttons that are off and offer «Fjern» (`::part(discount-dead-end)`): the code comes off and every way
  to pay is back.
- `Vio.cart.hasDiscountCode(sponsorId?)` and `Vio.cart.discountSourceForSponsor(sponsorId)` (`CODE` |
  `CAMPAIGN`); `SponsorCartState.discountSource` / `discountRef`; `Sponsor.discount` and
  `SponsorCommerceBlock.discountMethods` are typed. `vio:cart-updated` says `discountSource: 'CAMPAIGN'` for
  the campaign's code.
- A payment refused because the chosen way to pay takes no discount (`DISCOUNT_PAYMENT_METHOD_UNSUPPORTED`)
  is said where the shopper is, as the other discount refusals.

### Changed
- **The campaign's code is never shown.** Its «Rabatt» row has no code («Rabatt −52 kr»), in the cart, the
  checkout's summary and the receipt; with `discountField: true` the field says «Rabatt lagt til» with
  «Fjern». `Vio.cart.discountCodeForSponsor()` answers nothing for it, and `removeDiscountCode()` reports it
  as `source: 'CAMPAIGN'` with `code: ''`.
- **A code nobody typed — the campaign's or the page's own — goes only on the cart of a brand one of whose
  ways to pay takes discounts** (the bootstrap's `commerce.discountMethods` is not empty; without that field,
  `paymentMethods` include Vipps). The page's own code waits for the bootstrap to know. A code the shopper
  types is asked as before.
- **Which ways to pay a code turns off** is read from each method's own `discounts` config, as Commerce
  offers it; a method whose config does not say: Vipps takes codes, the others do not — as before.
- The bootstrap's `discountCode` on the sponsor blocks is no longer read (Commerce sends it as `null`).

### ⚠️ Upgrade notes
- **Needs the Commerce release with discount codes by reference** (gateway: `campaign_id` on
  `ApplyDiscount`, `DeleteAppliedDiscount` without a code, `discount_source` on the cart; campaigns service:
  `discount: { ref }` and `commerce.discountMethods` in the bootstrap). On a gateway without them the cart
  goes on without the campaign's code — one refused call per page load, nothing on screen; a bootstrap
  without `discount` is a campaign without codes.
- **0.38.0 pages get no campaign code from that Commerce release**: it sends the sponsor blocks'
  `discountCode` as `null`. Upgrade the pages that rely on the campaign's code together with it.
- **The other way round** — this version against a Commerce that still sends `discountCode` and no
  `discount` — gives no new campaign code either (a campaign's code already on a cart is left as it is).
  Deploy Commerce first.
- A page with its own `discountCode` (or `?vio_discount=`) now applies it once the bootstrap has arrived,
  and not on a brand none of whose ways to pay takes discounts.

## 0.38.0 — 2026-11-10

Discount codes and the gift they bring, two analytics fixes, and everything of
[0.38.0-beta.1](#0380-beta1--2026-11-05-beta) (`<vio-reel>`), now under `latest`.

### Added
- **Discount codes: the brand's own code on the cart, and the gift it brings.** A code is applied — and
  validated — **before paying**, in the cart or the checkout: the shopper types it in the «Rabattkode» field
  and sees what came of it there and then (the check at a payment's start is only a safety net). When the
  code gives a product away (`gifts`), one unit goes in the cart as soon as there is something to pay for —
  «Gratis», one unit, removable; it goes out again with the last line to pay for, or with its code. **Only for
  brands that are paid with Vipps.** See
  [README → Discount codes](README.md#discount-codes--the-brands-code-and-the-gift-it-brings).
- **The campaign's code, set in Vio's dashboard per campaign and per brand — the page names nothing.** The
  bootstrap gives it (`discountCode` on every sponsor block of `campaigns[]`, and on the top-level ones of the
  default campaign; `null` = none) and the SDK puts it on **that brand's cart** by itself, without the shopper
  typing anything: once the cart has lines, on every new cart, on the cart the page opens with, and before a
  checkout or a payment is built on it (`Discounts.ApplyDiscount`, one code per cart). The campaign is the
  page's — its elements' `vio-campaign` / `data-vio-campaign`, then `Vio.init({ campaignId })`: the first one
  active with that brand, else the default campaign; another brand's cart never gets it. **It follows the
  dashboard**: when a newer bootstrap (the tab back after five minutes, the next page) gives the brand another
  code in that campaign, the cart's old one comes off with its gift and the new one goes on; when it gives
  none, it comes off with its gift. A code the shopper typed, and the page's own, are never touched. It does
  not turn the «Rabattkode» field on (`discountField: true` does). `Sponsor.discountCode` and
  `SponsorCartState.discountCampaignId` are typed. See
  [README → The campaign's code](README.md#the-campaigns-code--set-in-the-dashboard-the-shopper-types-nothing).
- **A code of the page's own, as an override**: `Vio.init({ discountCode })`, or `?vio_discount=CODE` in its
  URL (kept for the tab), goes on **every** brand's cart the same way, over the campaign's; it also turns the
  «Rabattkode» field on.
- **Who is told what came of a code depends on who asked for it.** A code the shopper **typed** always has its
  answer said — taken, or not and why; never in silence. A code **nobody typed** — the campaign's, or the
  page's own (`discountCode`, `?vio_discount=`) — shows only once it is taken: not taken (expired, unknown,
  used up), it is asked once per cart and nothing is said — not even that it was being checked — and the
  article keeps selling at its prices.
- **What a code takes off shows where the money is said.** A line the code takes something off has its list
  price struck through and then what it costs («Gratis» for a gift; a percentage on a product or on the whole
  cart shows its net price); a «Rabatt (CODE)» row sits between «Sum» (list prices) and «Totalt» (what is paid)
  in the cart, the checkout's summary and the receipt; «Betal … med Vipps» and the detail's «Betaler hele
  handlekurven · … · total» are what is paid.
- **The «Rabattkode» field**, in `<vio-cart>` (over the totals and the buttons that pay) and in the summary of
  `<vio-checkout>`: «Bruk», «Sjekker…» while Commerce asks the brand's shop (one to three seconds; the rest of
  the cart does not wait, a second tap sends nothing), the applied code with «Fjern», and a sentence per reason
  when a code is refused (`COUPON_NOT_FOUND`, `COUPON_EXPIRED`, `COUPON_USAGE_LIMIT`, `COUPON_NOT_SUPPORTED`,
  `COUPON_MIN_AMOUNT`, `COUPON_OTHER_APPLIED`, `COUPON_UNAVAILABLE`) — the cart and its total as they were. It
  shows **wherever discount codes are on for the page**: a page that names a `discountCode` (or was opened with
  `?vio_discount=`), or `Vio.init({ discountField: true })` on a page with no code of its own.
  `discountField: false` hides it; a page that says nothing about codes has none — a campaign's code on the
  cart shows there as its «Rabatt» row, not as a field.
- **From code**: `Vio.applyDiscountCode(code, sponsorId?)` and `Vio.removeDiscountCode(sponsorId?)` (never throw;
  the answer says `applied` / `pending` / `refused` with Commerce's `reason` / `failed`, and carries everything
  Commerce answered per cart), `Vio.cart.discountCodeForSponsor()`, `discountBusy()` (with `asked`: someone
  asked for the code by name, as opposed to the page's own going on by itself), `discountForSponsor()`,
  `totalForSponsor()`; a cart line keeps its list `unitPrice` and its `discount`, and `lineNetTotal`,
  `netUnitPrice`, `isGiftLine`, `cartDiscountTotal`, `cartNetTotal` are exported for a host that draws its own cart.
- A payment Commerce refuses because of the cart's code (it is checked again right before charging:
  `GIFT_MAX_ONE_UNIT`, `CHECKOUT_AMOUNT_ZERO`, `DISCOUNT_UNAVAILABLE`, `COUPON_*`) says why, in the checkout, on
  the cart or on the product page — whoever put the code on the cart; a code that is no good any more comes off
  the cart with its gift, and the cart is read again, so the next attempt pays.
- A tap on a Vipps button while a typed code is still being checked waits for the answer; when the code is not
  taken, **no payment is started** (the page would leave for Vipps with the answer unread): the reason is said,
  and the next tap pays for the cart as it is.
- **With a code on the cart, only Vipps.** Commerce works the discounted amount out for the Vipps payment;
  Apple Pay, Stripe, Klarna and the embedded checkouts work theirs out of the list prices. While a code is on
  the cart their buttons — in the cart, the checkout and the product detail — are off, with «Med rabattkode kan
  du bare betale med Vipps.» under them, and a method chosen in the checkout before the code went on is
  unchosen. They are back when the code comes off; without a code, or for a brand that only takes Vipps,
  nothing changes.
- `cta_click`: `discount_apply` and `discount_remove` (cart and checkout). New `::part` names: `cart-discount`,
  `cart-notice`, `cart-gift-note`, `summary-discount`, `summary-gift-note`, `confirm-discount`, `line-list-price`,
  `line-net-price`, `discount-field`, `discount-input`, `discount-apply`, `discount-code`, `discount-remove`,
  `discount-error`, `vipps-only-note`.

### Fixed
- **The carousel's impression says its sponsor.** Without a `sponsor-id` on `<vio-product-carousel>` (Replit
  sets none) its `component_impression` and `view_item_list` reached the collector with no `sponsor_id`, while
  the clicks, carts and purchases of the same products carried the brand's: in the dashboard, filtered by brand,
  impressions read 0 and conversion 0 % (prod, 2026-11-06: `sponsor_id: 0, product_ids: ["421319"]`). The
  context now names the sponsor the carousel buys with — the host's `sponsor-id`, else the one sponsor of the
  products shown, else the primary sponsor of the campaign the slot shows — and every `commerce.items[]` line
  says its own product's **`sponsor_id`**. A carousel mixing brands (`product-refs` of several sponsors) names
  no single sponsor in the context; its items still do.
- **The `purchase` after Vipps (or any payment page) says what was paid.** Back from a payment page the
  purchase was built from this tab's cart, which by then may be empty (another return cleared it) or hold the
  next purchase: Faves orders 4136, 4139 and 4142 (prod, 2026-11-05) reached the collector with `value: 0`,
  `items: []` and no `location_id`, and a cart holding the next product would have been reported as this order.
  The lines now come from the checkout that was paid (`GetCheckout`, as the receipt reads them); the cart's own
  lines are kept only when they hold exactly the checkout's products and quantities. See
  [README → The purchase](README.md#the-purchase--order_id-is-vios-order-number-checkout_id-beside-it).

### Changed
- **No `purchase` without lines.** When the checkout cannot be read, has no lines, or the page hides while it
  is read, no `purchase` is sent at all (before: one with no value and no items). Commerce's `order_paid` still
  says the sale, and the checkout's `add_payment_info` ties it to the session.
- `vio:payment-success` from a return carries **`returned: true`** (redirect returns, and a provider's receipt
  reached after one).
- **With a discount code on the cart, "total" is what is paid.** `Vio.cart.totalAcrossSponsors` / `formatTotal()`
  are the lines less what the code takes off them (`subtotalForSponsor()` stays the list prices);
  `Vio.checkout.currentState` has `discount` beside `subtotal`; `vio:cart-updated` carries `discount` and
  `discountCode`; a cart of a gift alone opens no checkout and starts no payment; and the `value` and the items'
  `price` of `purchase`, `begin_checkout`, `add_payment_info` and `view_cart` are what was paid (a gift is worth
  0). Without a code on the cart every one of these is exactly what it was.
- After «Kjøp nå med Vipps» or the cart's Vipps button, a payment refused **because of the discount code** no
  longer opens the checkout (it would refuse the same payment): the reason is said in place. Any other failure
  opens the checkout with Vipps preselected, as before.

### ⚠️ Upgrade notes
- A return's `purchase` now waits for one `GetCheckout` (one request, besides the receipt's) before it is
  built; if the page hides in that moment there is no `purchase` for that order, only its `order_paid`.
- A host that emits `vio:payment-success` itself is read as before (its cart is the paid one) unless it sets
  `returned: true`; with an empty cart the SDK now reads the checkout named by the detail, and sends nothing
  when it cannot.
- **Discount codes change nothing for a page that does not use them**: without a code in the bootstrap, and
  without `discountCode`, `?vio_discount=` or `discountField`, the SDK sends the same requests and draws the
  same cart and checkout as before.
- **To use them** (README → Discount codes): the brand must be paid with **Vipps only** — Apple Pay and Klarna
  work their amounts out of the list prices and do not count a code; the commerce gateway must answer
  `price.discount` per line, `discount_code` on `GetCart` and `gifts` on `ApplyDiscount` (the SDK falls back on
  a gateway that predates `discount_code` or `gifts`, once per page load — a code is then applied, but a gift is
  not added); and the code must exist in the brand's shop. For a campaign with a gift: **set the code in Vio's
  dashboard, on the campaign, for that brand** — the page needs nothing more than its campaign
  (`Vio.init({ campaignId })` or `vio-campaign`), and there is no «Rabattkode» field unless it asks for one
  (`discountField: true`). `Vio.init({ discountCode })` is only for overriding it on a page.
- **To use the campaign's code, Commerce must have the release that serves it in the bootstrap**
  (`discountCode` on the sponsor blocks of `GET /v2/mobile/config`, campaigns service). With an older backend
  nothing happens: the field is not there, so no code goes on and no extra request is made — the page sells at
  its prices as before.
- A cart with a code to get (the campaign's for its brand, or the page's own) asks Commerce for it once per
  cart (one `ApplyDiscount`, plus one `AddItem` for a gift and one `GetCart`); a dashboard change swaps it at
  the next bootstrap (one `DeleteAppliedDiscount`, a `DeleteItem` for its gift, then the same). «Kjøp nå med
  Vipps» **waits for the code and its gift in full** before leaving for Vipps — the apply is one to three
  seconds (the brand's shop asked live) — so the gift is never lost, with the request timeout (15 s) the only
  cap, a short «Legger til gave …» on the overlay meanwhile, and the purchase going on without the gift only if
  the apply or the AddItem fails. A cart with no code to get waits for nothing and makes no extra call.
- A host that draws its own cart from `vio:cart-updated` or from the lines: a line's `unitPrice` is still its
  list price — subtract `discount` (the line's, or the event's) to show what is paid.
- **Check that Commerce has the discount-code release before relying on a code.** It is in QA from
  2026-11-10; until it reaches production, a code there — the campaign's or a page's — is not taken (silently)
  and the page sells at its prices.
- `<vio-reel>` (from 0.38.0-beta.1) is in this version, but its backend is in staging only: keep it to QA pages
  and the editor's preview for now. Pages without a `<vio-reel>` are not affected.

## 0.38.0-beta.1 — 2026-11-05 (beta)

Published under the npm dist-tag **`beta`**, not `latest`: `npm install @vio-live/web-sdk@beta` (or the exact
version) gets it; a plain `npm install @vio-live/web-sdk` keeps 0.37.8. Only `<vio-reel>` and what it needs are
new; nothing else changed since 0.37.8. The reel is the Vio-managed shoppable video of ADR-0042 and its backend is
in staging only, so this is for Replit QA and the editor's preview until it is released as 0.38.0.

### Added
- **`<vio-reel experience-id>` — shoppable video managed from Vio** ([ADR-0042](https://github.com/vio-live/vio-handbook/blob/main/docs/decisions/0042-vio-reel-experiencias-gestionadas-desde-commerce.md)).
  Ordered videos with the products on screen and their cues, edited in Vio's dashboard or in the publisher's CMS
  and published in revisions; the page only names the experience. Vertical feed with snap, loop, muted autoplay,
  the next video preloaded, product cards that open the detail without stopping the video, a cue badge
  («I videoen nå»), mute, fullscreen, progress. HLS through `hls.js` loaded from the CDN only when a reel is on
  the page. Keeps the revision it mounted with (a newer one applies on the next open), keeps the last good one for
  when the network fails, and renders nothing for an experience of another campaign than the page's
  (`sdk_error` `reel_incompatible`). React wrapper `VioReel`. README «Shoppable video».
- `Vio.api.experience(id, { ifNoneMatch })` and the pure helpers in `core/experience` (`parseExperience`,
  `experienceCompatible`, `cueProductAt`, the cache).
- `Vio.analytics.observeImpression(…, { props })`: free-form props on an impression (the reel's `experience_id`).

### ⚠️ Upgrade notes
- Nothing changes for pages without a `<vio-reel>`. A page with one loads `hls.js` from `cdn.jsdelivr.net` on
  browsers without native HLS (everything but Safari): allow that host in a CSP.
- Slot kinds gain `reel` (`componentKindOf`, auto ids `reel-N`).

## 0.37.8 — 2026-11-05

### Fixed
- **The receipt after Vipps lists the order** — after paying with Stripe on the page the «Takk!» showed the lines,
  «Frakt – … · Gratis» (or the price) and the total; after Vipps it showed none of them. Vipps comes back through a
  payment page, to a page that reloaded or to another tab, so the cart the receipt printed was not there. The receipt
  now reads the checkout of the return URL: each line (title — variant, quantity, price), the shipping row («Gratis»
  for a free rate) and the total charged, plus where the receipt goes. The same for a Stripe link return (from the
  read that found it paid, no second ask) and an Adyen redirect (Adyen's own total stays). A checkout that cannot be
  read leaves the receipt as before. ([#139](https://github.com/vio-live/vio-web-sdk/pull/139))

### ⚠️ Upgrade notes
- Nothing to do. A paid Vipps or Adyen return now makes one more `GetCheckout` read, with the same key as the
  payment check; the lines appear on the «Takk!» a moment after it, like the order number.

## 0.37.7 — 2026-11-03

### Fixed
- **«Avbryt» on the «Åpner Vipps …» overlay** — on an iPhone the Vipps app can open without the page leaving; closing
  the app brought the shopper back under the full-screen «Åpner Vipps …», which took every tap, with no way out until
  the payment expired. After 4 s, or as soon as the page is visible again after the app hid it, the overlay offers
  «Kom du tilbake fra Vipps uten å betale?» and an «Avbryt» button: it removes the overlay and emits
  `vio:payment-redirect-cancel` with `reason: 'user'`.

### Added
- **«Avbryt» on the Vipps wait** — back from Vipps, the checkout asks Vipps for the payment every 5 s (up to about two
  minutes) under «Bekrefter betalingen med Vipps…». A shopper who closed the Vipps app without approving or cancelling
  left the payment CREATED and could only wait. An «Avbryt» button now ends the wait at once and brings the checkout
  back with the cart and the address as they were, saying the payment was not completed. A payment approved in Vipps
  afterwards still becomes an order, and the notice says so.

## 0.37.6 — 2026-11-03

### Fixed
- **Free shipping reads «Gratis» in the checkout** — a rate at 0 showed «0 Kr» in the shipping picker, «Beregnes ved
  kasse» in the summary, and no shipping row on the receipt. Now the picker and the express summary say «Gratis», the
  summary says «Frakt – <rate> · Gratis», and the receipt keeps the row («Gratis»). With no rate yet, the summary still
  says «Beregnes ved kasse». The amount charged is unchanged: items + 0.

## 0.37.5 — 2026-11-02

### Fixed
- **Prices show no decimals or two, never one** — 30 % off 499 is 349.3, and the product sheet showed
  «349,3 Kr». A whole amount still reads «499 Kr»; any other now reads «349,30 Kr». Display only: no amount
  sent to a payment provider goes through this formatter.

## 0.37.4 — 2026-10-30

### Fixed
- **Kustom, Qliro, Walley and Adyen: the return read is tried again while the key is refused** — on a page
  that boots in steps (Vev: init, bootstrap, init again with the page's campaign) the returning checkout's
  channel key is not known for the first seconds, the read went out with the platform key and got a 401,
  and a paid order still came back to «Vi kunne ikke bekrefte betalingen». A refused key is now retried
  (after 1.5, 3, 5 and 8 s); any other error is shown at once, as before.

## 0.37.3 — 2026-10-30

### Fixed
- **Kustom, Qliro, Walley and Adyen: the return confirms the order on a page that calls `Vio.init()` after
  mounting the checkout (Vev)** — the return read the order at once, before init: no cart yet and no key,
  so a paid Kustom order came back to «Handlekurven er tom.» over «Vi kunne ikke bekrefte betalingen», and
  the cart stayed full (a second purchase paid again). Like the Vipps return since 0.37.1, they now wait for
  init (up to 10 s), reopen on the cart and then read.

## 0.37.2 — 2026-10-30

### Fixed
- **Vipps: after a cancelled payment the delivery form comes back filled** — the page reloads on the way
  back from Vipps and the form was empty, so «Betal … med Vipps» stayed greyed out under «Vennligst fyll
  ut leveringsadresse» until the shopper typed it all again. The checkout now refills the empty fields
  (name, email, mobile, address) from the checkout it left with; nothing the shopper typed is overwritten.

## 0.37.1 — 2026-10-30

### Fixed
- **Kustom: the return confirms the order again on a page with two brands' carts** — the return read
  the order with the platform key when its own cart was already closed, and said «Vi kunne ikke
  bekrefte betalingen» for a paid order. It now reads with the returning checkout's sponsor and
  channel, as Qliro and Walley do; Kustom, Qliro, Walley and Adyen reopen on that sponsor
  ([#123](https://github.com/vio-live/vio-web-sdk/pull/123)).
- **Vipps: coming back from a cancelled payment no longer leaves «Henter betalingsmåter…» for good** —
  on a page that mounts the checkout before it calls `Vio.init()` (Vev), the return found no cart
  (each connection keeps its own), so nothing asked for the payment methods. The checkout now reopens
  on the cart once `Vio.init()` lands (up to 10 s) and lists the methods; a paid return also clears the
  connection's cart. With no checkout at all, the payment step says «Handlekurven er tom.» instead of
  loading.

## 0.37.0 — 2026-10-29

> **Deploy the collector `89f2766` (vio-analytics#38) before using this version:** an older collector rejects
> `cta_click` (the rest of the batch is kept, those clicks are lost).

### Added
- **Button tracking: `cta_click`** — which buttons shoppers use. Every tap on a button of
  `<vio-product-detail>`, `<vio-cart>`, `<vio-product>` and `<vio-checkout>` sends one `cta_click`
  (in `context`: `cta`, `cta_location`, `cta_label`, `option_value`, `product_id`,
  `product_variant_id`, the detail's layout, and the usual attribution), on the tap, before the
  action. Each tap also dispatches **`vio:cta-click`** (bubbles, composed; React `onCtaClick`).
  **`Vio.trackCta({ cta, location, label, variant, … })`** sends the same event for a host's own
  buttons (`location: 'host' | 'card' | 'block'`, `cta_variant` for the button option being
  tested). Ids and fields: [README → Button tracking](README.md#button-tracking-cta_click).

### ⚠️ Upgrade notes
- **The collector must know `cta_click`** (and its context fields) before this ships: an older
  collector rejects the event — the rest of the batch is not affected.
- On `cta_click`, **`variant_id` is the layout's experiment variant** (as on `view_item`); the
  product variant is **`product_variant_id`**.
- Hosts with `autoTrack: false` (Vev) get no `cta_click` from the SDK's buttons unless they forward
  `vio:cta-click` themselves (`Vio.trackCta(e.detail)`).
- Nothing is sent before `Vio.analytics.start()`, `Vio.trackCta()` included.

## 0.36.0 — 2026-10-29

### Changed
- **The cart says where shipping is chosen.** Under «Frakt» / «Totalt» a note: «Frakt velger du i Vipps eller i
  neste steg.» (`part="cart-shipping-hint"`). While no rate is chosen and the brand offers several, the shipping and
  the total read «fra …» (the cheapest).

### Added
- **The heading of the description fold is configurable**: `Vio.configureDetail({ descriptionLabel: 'Produktbeskrivelse' })`
  for the page, or `description-label` on `<vio-product-detail>` (wins). Default «Beskrivelse». Feedback from Aller
  (29/10): a folded «Produktbeskrivelse» right under the price — with the section order
  `[..., 'price', 'description', 'options', 'purchase', ...]` and `detailDescriptionMode: 'folded'`.
- **The brand's promises in the cart** too, under the ways to pay (same strip as the product detail, from the
  sponsor block's `highlights`). Hide them with `applyVioTheme({ cartHighlightsDisplay: 'none' })`.

## 0.35.0 — 2026-10-29

> 0.34.0 was never published on its own: its changes (section order of the product detail and layout tracking,
> below) ship in this version too.

### Added
- **`vippsCartPayment: 'express' | 'checkout'`** (theme key, `--vio-vipps-cart-payment`) and the
  attribute **`vipps-cart-payment`** on `<vio-cart>` and `<vio-product-detail>`. `express` is the
  default; `checkout` restores the 0.31–0.34 behaviour exactly. See
  [README → The hand-over to Vipps](README.md#the-hand-over-to-vipps-028).

### Changed
- **The Vipps buttons pay the sponsor's whole cart with Vipps Express** (Angelo, 2026-10-29: «el
  botón negro va con el nuestro y el botón de Vipps paga el carrito entero»). The black «Til
  kassen» is the way into our checkout; Vipps goes to Vipps.
  - **`<vio-cart>`**: the Vipps button starts Express for the sponsor's whole cart — every line of
    that sponsor's backend cart, never another sponsor's — the same Express as the detail: the
    «Åpner Vipps …» overlay, `vio:payment-redirect-*` with `source: 'cart'`, `add_payment_info`
    once, the return from Vipps and its confirmation. It no longer dispatches
    `vio:checkout-open`. One payment at a time (the overlay takes every tap; a second tap while
    one is starting does nothing).
  - **`<vio-product-detail>`**: «Kjøp nå med Vipps» with lines already in the brand's cart adds the
    product (size and quantity) and pays the **whole cart** with Express, instead of opening our
    checkout. The line under the button says what will be paid before the tap: «Betaler hele
    handlekurven · {n} varer · {total}» (n = every unit with this product at the chosen quantity,
    total = the cart's subtotal with it; shipping is chosen in Vipps). It follows the cart and the
    quantity. With an empty cart nothing changes.
  - Express off for the brand, or a cart that cannot have it (several suppliers, no rate): the
    checkout opens with Vipps preselected, as before.
- **A redirect payment (Vipps, Stripe link) reuses only its own sponsor's open checkout.** A
  payment for one sponsor's cart started while another sponsor's checkout was open would have
  gone out on that checkout; it now creates its own.

### ⚠️ Upgrade notes
- **Hosts listening to `vio:checkout-open` from the cart's Vipps button no longer get it** by
  default: the cart goes to Vipps directly. «Til kassen» still sends `vio:checkout-open`, and the
  Vipps button sends it only when Express cannot start (then with `paymentMethod: 'vipps'`). To
  keep the old flow, set `vipps-cart-payment="checkout"` or `applyVioTheme({ vippsCartPayment:
  'checkout' })`.
- **`vio:payment-redirect-start` / `-cancel` / `-error` with `source: 'cart'` are back** (gone
  since 0.31). A host that draws its own loader (`preventDefault()` on the start) gets them from
  the cart too.
- The same for the detail with lines in the cart: no `vio:checkout-open` any more, the hand-over
  events (`source: 'detail'`) instead.
- **Backend:** nothing new. shopcart already builds Express on the checkout's cart, every line;
  it refuses Express (`express: false`, no payment) for a cart of several suppliers, and the
  checkout opens instead.

## 0.34.0 — 2026-10-29

### Added
- **Section order of `<vio-product-detail>` and layout tracking** (asked by Replit for Mote &
  Livsstil). `Vio.configureDetail({ layout: { id, revision, sections, experimentId?, variantId? } })`
  orders the sections below the gallery for the page (`{ layout: null }` resets; open details
  re-render); the element's `layout` property / attribute (JSON) wins. Section ids: `brand`,
  `title`, `stock`, `price`, `options`, `purchase`, `highlights`, `description`,
  `shippingReturns`; unknown ids are ignored, duplicates keep the first, the essentials (`title`,
  `price`, `options`, `purchase`) are appended when missing. The real DOM is reordered, the same
  on every screen. `el.appliedLayout`, `Vio.detailLayout()` and the event
  `vio:detail-layout-applied` say what was applied. See
  [README → Section order and layout tracking](README.md#section-order-and-layout-tracking-034).
- **The layout on the funnel events.** `view_item` of a non-default layout carries `layout_id`,
  `layout_revision`, `experiment_id`, `variant_id` in its `context`. The detail stores the layout
  on the cart line origin (`CartOrigin.layoutId`, `layoutRevision`, `experimentId`, `variantId`),
  and every item of `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout`,
  `add_payment_info` and `purchase` carries `layout_id`, `layout_revision`, `experiment_id`,
  `experiment_variant_id` (`""` when none; `items[].variant_id` stays the product variant). A line
  with units from two layouts is two items. Nothing goes to Commerce.

### ⚠️ Upgrade notes
- **No change without configuration:** the detail renders exactly as in 0.33 and `view_item`
  sends nothing new. The only difference on the wire: the items of the cart events now always
  carry the four layout keys, empty (`""`) when the units came from no layout — the collector
  ignores keys it does not know yet.

## 0.33.0 — 2026-10-28

### Fixed
- **One cart per connection.** Every connection of a site (environment + key) shared one stored
  cart, and every tab adopted what the others wrote: two tabs on two connections (Staging and Prod
  side by side) could take each other's cart for a moment. Each connection now keeps its own
  (`vio.cart.v1:<environment>:<hash of the key>` — never the key itself), a tab only listens to
  its own, and `Vio.init` with another key switches `Vio.cart` to that connection's carts (the
  first one's come back if the page switches back). An answer that arrives for the connection the
  page left lands in that connection's cart, silently — never in the new one.
- **The commerce key is the channel of the article's campaign, not the sponsor's first block.**
  With two campaigns of one sponsor on a surface (Careless: campaign 2 on channel 482, an internal
  test campaign 1 on channel 480), products, carts and checkouts used the default campaign's
  channel even for an article of the other. The key now follows the campaign in context (the
  click's `campaignId`, `vio-campaign`, `data-vio-campaign`, `Vio.init`'s), among the sponsor's
  blocks (a block with `commerce: null` is skipped instead of throwing). `Vio.commerceFor(sponsorId)`
  still works and takes an optional `{ campaignId?, channelId? }`; commerce clients are kept per
  sponsor and key. New: `Vio.sponsorCommerce(sponsorId, ctx?)`.
- **A cart remembers its channel.** `SponsorCartState.channelId` is stored when the backend cart is
  created, and every later cart and checkout call for it (also the return from Vipps / Stripe,
  through the per-checkout memory) uses that channel's key. If the bootstrap no longer lists the
  channel, the stale `cartId` is dropped and the cart is created again on the current channel with
  its lines — never a call with another channel's key. Carts from before keep the sponsor's first
  block, as when they were created.
- **The order's campaign belongs to the cart's sponsor.** `attribution.campaign_id` on the checkout
  and `campaignId` on `vio:checkout-created` (→ `add_payment_info`) took the page's campaign even
  when it was another sponsor's. Now: the campaign the cart's lines were added from, else the
  page's (`data-vio-campaign` / `vio-campaign` on the page, then `Vio.init`'s) only when the sponsor
  takes part in it, else the slices' rule — only campaigns of that sponsor.
- **The bootstrap no longer lives for the whole page.** When the tab becomes visible again and the
  cached bootstrap is older than 5 minutes, it is fetched again (the old one stays until the new
  one arrives, and if the refresh fails). Carts keep their lines; an open checkout keeps paying
  with its channel's key.
- **«Frakt & retur» no longer shows filler as the delivery time.** A rate's description equal to
  its own name (dashboard-created rates copied it), `By Outshifter` or `Default Shipping Method`
  (products' defaults) is no description in `getShippingRates`; the detail also drops one equal
  to the product's title or the brand / seller name.

### ⚠️ Upgrade notes
- **Hosts with several articles (Replit, Vev):** pass `sponsorId` **and** `campaignId` on
  `vio:product-click`, set `data-vio-campaign` on each article's wrapper, and do **not** set a
  site-wide `Vio.init({ campaignId })` — the campaign in context decides which channel sells.
- The carts kept in the old shared entry move, once, to the first connection that opens with none
  of its own. Nothing to do.
- `Vio.cart` is the same object for the whole page, so listeners added to it keep working across a
  re-init. A host that archived and restored carts per connection itself (Replit's
  `vioCartConnections`) can rely on this instead.

## 0.32.0 — 2026-10-28

> First version published to npm since 0.29.0: **0.30.0 and 0.31.0 were never published on their own** — their
> changes (below) ship in this version too. A host on 0.29.0 should read the three sections.

### Added
- **Options for the product detail** (README → *Options of the detail and the product cards*):
  `gallery="carousel"` (every photo in one swipeable row with dots, no thumbnails),
  `description-mode` (`preview` · `folded` · `open`), `highlights`, `delivery-time`,
  `carrier-logos`; theme keys `detailGallery`, `detailCarouselPeek`, `detailDescriptionMode`,
  `detailDescriptionPreviewLines`, `detailHighlightsDisplay`, `detailShippingReturnsDisplay`.
- **The brand's promises** under the buy zone (icon, title, line of text — up to three), from the
  sponsor block's `highlights` (dashboard Settings → Brand) unless the host passes its own.
- **«Frakt & retur»** fold after «Beskrivelse»: one row per carrier (its logo from Commerce's
  `logo_url`, or `carrier-logos`, or a line icon by the kind of delivery), how it delivers, the
  price; the delivery time the brand wrote on the rate («Leveringstid 1-5 dager»); the right of
  withdrawal and the brand's pages.
- **Product cards:** `<vio-product-carousel layout="list">` (one under the other),
  `show-description` / `descriptions` (the catalogue's text or the editor's own per product),
  `button-style` (`icon` · `bar` · `hidden`) and `button-label` (the Vev card's «Kjøp» bar); card
  look through theme keys `card*` and `--vio-card-*`.
- `commerce.channel.product.getShippingRates` returns each rate's `description` and `logoUrl`.

### Changed
- **The detail's order is the same on every screen**: sizes first in the buy zone, «Frakt fra …»
  under them, stock on the name's line, «Beskrivelse» at the very bottom. The buy zone no longer
  pins itself on desktop (`detailBuyPosition: 'sticky'` brings that back).
- **«Beskrivelse» shows a preview** (the first three lines and «Les mer») instead of being folded
  shut. `description-mode="folded"` keeps the old behaviour.
- **The sheets close with a pull down from anywhere** while their content is at the top, not only
  from the grab bar or the top bar (detail, cart, checkout).

### ⚠️ Upgrade notes
- Rates are asked with `logo_url`; a gateway without the field is asked again without it once
  (and not again on that page), so the rates never go missing over a logo.
- A host that styled `details.description-block` for «Beskrivelse» now gets
  `.description-preview` (`part="description"` unchanged).

## 0.31.0 — 2026-10-28

### Added
- **Delivery and returns under the price in the product detail.** It reads «Frakt fra X · 14
  dagers angrerett», where X is the product's cheapest shipping rate for the page's market (the
  same `product_shipping` rates the backend cart offers). A cheapest rate of 0 reads «Gratis frakt».
  With no known rate, only «14 dagers angrerett» is shown (`part="delivery-note"`). The rates come
  from a separate query (`commerce.channel.product.getShippingRates`), so a failure there only
  loses this line.
- **The cart drawer shows shipping and the total including it.** It uses the rate chosen on the
  server cart, or the cheapest rate offered. Without a known rate it reads «Frakt: Beregnes i
  kassen» and shows no total (`part="cart-shipping"`, `part="cart-total"`).
- **«Lagt i handlekurven» after «Legg i handlekurv».** The detail closes and a small toast offers
  **«Til kassen»** and **«Fortsett å handle»** (`part="added-toast"`). «Til kassen» dispatches
  `vio:checkout-open` for that brand, the same event the cart's «Til kassen» sends. It does nothing
  when the cart was emptied in the meantime. The toast closes by itself after 8 s.
- **A line under «Kjøp nå med Vipps» in the product detail:** «Vipps fyller inn navn og adresse –
  du godkjenner og betaler i appen» (`part="vipps-note"`). It is shown only when that button goes
  straight to the app: Express is on for the brand and the brand's cart is empty. In other cases
  the button opens the checkout first.
### Changed
- **The product detail no longer picks a size for the shopper.** Only an option with a single
  value is preselected. The chosen value is shown beside the option's name («Størrelse: M») and
  on its pill. Every buy button (Vipps, «Legg i handlekurv», «Kjøp nå», Stripe, Klarna, Apple Pay)
  checks for a missing choice first: it shows «Velg størrelse» (or «Velg farge», etc.) and adds or
  pays nothing. «Få igjen — N stk» now counts only the variant actually chosen. Before a size is
  chosen it says «På lager» if any size is in stock.
- **Two Vipps paths.** The product detail's «Kjøp nå med Vipps» stays **Express**. The
  **cart's** Vipps button now opens the checkout with Vipps preselected. It no longer starts
  Express or hands over to Vipps. **The checkout's Vipps is always the standard payment**, even
  when the brand has Express on:
  - the address form, the delivery and its price are required before paying, as for Stripe;
  - the summary counts our shipping rate, so «Velges i Vipps» is gone;
  - the payment is `startVippsPayment(sponsorId, form, { express: false })`, which now puts the
    form's complete address on the checkout's shipping and billing address.

  `COLLECTS_OWN_ADDRESS` no longer lists Vipps. See
  [README → Two Vipps paths](README.md#the-hand-over-to-vipps-028).
- **«Mobilnummer» in the checkout's address form.** It is required only for the standard Vipps
  payment, and optional for every other method; it never blocks their buttons or widgets.
  - It accepts any market's number. A `+`/`00` prefix sets the calling code; without one, the
    shipping country does (NO 47, SE 46, DK 45, FI 358, DE 49, GB 44…), falling back to the
    page's country. A trunk 0 is dropped.
  - A number that cannot be read shows «Skriv et gyldig mobilnummer…».
  - It is sent as `phone` (national digits) + `phone_code` (digits, no plus) on the shipping and
    billing address of every method that takes our form. `CheckoutAddress.phone` is new.
- **The checkout's Vipps refuses to start without the delivery saved.** If the chosen rate cannot
  be saved on the cart, the Vipps or Stripe-link payment does not start and the checkout says
  «Kunne ikke lagre fraktmetoden. Prøv igjen.». This covers a failed save and a rate without a
  supplier. `startVippsPayment(…, { express: false })` also throws before creating anything when
  the address is incomplete or has no usable mobile.

### Fixed
- **«Velg størrelse» no mueve las tallas.** El aviso sale en la misma línea que el nombre de la opción, así que tocar comprar sin talla ya no desplaza los botones bajo el dedo.
- **No checkout and no payment for an empty cart or a total of 0 kr.** `Vio.checkout.open()`
  throws for a cart that totals 0, as it already did for an empty one. Vipps (`startVippsPayment`,
  `startVippsExpress`), the Stripe link, native Stripe and Adyen read the cart from the server and
  refuse to create a checkout or a payment when it is empty or 0 kr. The buttons check the same
  thing first: the cart's «Til kassen» is disabled, the checkout's pay buttons are disabled and
  say «Handlekurven er tom.», and the detail shows no Vipps or Apple Pay button for a product at 0 kr.
- **Desktop: the product detail's pinned buy bar no longer covers the size picker.** The option
  pickers now sit at the top of the buy zone (`part="buy-options"`), so they move with the
  buttons whether the zone is static or sticky.
- **No buttons for payment methods the brand does not have while its methods load.** The
  product detail and the cart drawer show a neutral placeholder (`part="buy-pending"` /
  `.methods-pending`) until `getAvailablePaymentMethods` answers. They used to show every method,
  so a Vipps-only brand flashed Stripe and Klarna. «Legg i handlekurv» and «Til kassen» are there
  from the start. A failed lookup still shows every button, as before.
- **Storage never blocks add to cart or checkout (in-app browsers, private modes).** Every read
  and write of `localStorage`/`sessionStorage` goes through one guard, `src/core/safe-storage.ts`.
  A storage property that throws on access, a `null` storage or a refused write now falls back to
  the page's memory. This covers the cart, the customer session id, the market's
  currency/country/locale and the Klarna return. Before, `typeof localStorage` outside a `try`
  could throw while the SDK started. Without storage, every browser also sent the same customer
  session id, `cs_session_default`. It is now one id per page.

### ⚠️ Upgrade notes
- The detail's buy buttons stay enabled before a size is chosen. Tapping one shows the prompt
  instead of buying. A host that clicks `.add-to-cart` from a script needs a value in every option
  first.
- A host's `vio:checkout-open` handler that calls `Vio.checkout.open()` must still catch the throw
  (it already threw for an empty cart). It now also throws for a cart of 0 kr.
- Host CSS that placed `::part(option-group)` relative to `::part(buy)` should be checked: the
  option groups are now inside `buy`.
- A host that already answers `vio:added-to-cart` with its own UI (for example, opening its cart
  drawer) can turn the new toast off with `<vio-product-detail no-added-toast>`. The toast's
  «Til kassen» relies on the host's `vio:checkout-open` handler, like the cart's does.
- **Backend (shopcart):** the checkout's Vipps payment is now `express: false` with the address
  already on the checkout. shopcart must not request the Vipps profile on these standard
  payments, and must carry the address `phone`/`phone_code` through to the order. Until that is
  deployed, check a QA order to confirm the phone arrives.
- Hosts that pre-fill the checkout form through `Vio.checkout.setAddress()` should include
  `phone`, or the shopper has to type it when paying with Vipps. Other methods do not need it.
- **The cart's Vipps button now opens the checkout through `vio:checkout-open`**, with
  `paymentMethod: 'vipps'`. A host without a handler for that event loses direct Vipps from the
  cart. The `vio:payment-redirect-*` events with `source: 'cart'` are gone; those with
  `'detail'` and `'checkout'` remain.
- **`startVippsPayment(sponsorId, form, { express: false })` writes the full address**, including
  the mobile, to the checkout's shipping and billing address before it creates the payment.
  Without the flag, or with `express: true`, nothing changes.
- `Vio.checkout.open()` throws on a cart that totals 0, as well as on an empty one.
- The «Lagt i handlekurven» toast is on by default. Use `<vio-product-detail no-added-toast>` to
  turn it off.

## 0.30.0 — 2026-10-27

### Added
- **Internal traffic** (ADR-0041): opening any page with **`?vio_internal=1`** marks the browser
  (`localStorage`, `vio.internal.v1`) and `?vio_internal=0` clears it; read once at `Vio.init()`.
  While marked, every analytics event carries **`client.internal: true`** and the collector's
  reads leave it out. **`Vio.analytics.setInternal(boolean)`** / `Vio.analytics.isInternal` for
  hosts; one `console.info` when marked. See
  [README → Internal traffic](README.md#internal-traffic--mark-your-browser-as-a-tester).

### Changed
- **Stripe.js (~300 KB) is downloaded only for a brand that uses Stripe.** It used to load on
  every page as soon as the SDK started, to have Apple Pay ready. Now it loads when the brand's
  payment methods come back with a Stripe key (or when the host passes `stripePublishableKey`
  to `Vio.init`). A brand that only takes Vipps never downloads it. Apple Pay still has it before
  the tap: its button waits for the same key.
- **`component_impression` of `<vio-product-carousel>` carries `commerce.items`** — the products
  shown, like its `view_item_list` — so the collector can count per-product impressions
  (ADR-0041). The impression is observed once the products have loaded (the 1 s dwell starts
  then); a failed fetch still counts it, without items. `Vio.analytics.observeImpression()` takes
  a `commerce` getter, read when the impression fires. See
  [README → Impressions carry the products shown](README.md#impressions-carry-the-products-shown).
- Events never carry more than 100 `commerce.items` (the collector rejects the whole event above
  its cap).

### ⚠️ Upgrade notes
- `client.internal` needs the collector that knows the field; an older one strips it (the event is
  kept, just not marked). Nothing to do on the host.

## 0.29.0 — 2026-10-24

### Added
- **`vio:cart-updated`** on `document` — `{ sponsorId, cartId, items, itemCount, subtotal, currency, source }`,
  `source: 'server'` when the cart was just read from the server (right before a checkout is
  created or a payment link minted, and when the drawer or the checkout opens), `'storage'` when
  another tab of the site changed it. For hosts that draw their own cart or badge.
  `Vio.cart.refreshFromServer(sponsorId)` asks on demand. See
  [README → What the shopper pays is what the page shows](README.md#what-the-shopper-pays-is-what-the-page-shows--the-cart-the-server-the-other-tabs).
- **`add_payment_info`** (analytics, GA4 name) the moment a backend checkout exists for a payment
  — Vipps from the detail, the cart or the checkout, a Stripe payment link or Element, Klarna,
  Apple Pay, Nexi, Kustom, Qliro, Walley, Adyen — with `commerce.checkout_id`, `payment_method`,
  the cart's lines and the same context as `begin_checkout` (per campaign like it). Once per
  checkout per page load, none when the checkout could not be created, and by beacon BEFORE the
  page leaves for Vipps or a Stripe link. It is how a paid order whose `purchase` never came back
  keeps its session, page and slot (ADR-0039; order 4128, 2026-10-23). The checkout manager
  announces it on `window` as **`vio:checkout-created`** `{ sponsorId, checkoutId, paymentMethod,
  campaignId?, redirect }`. See [README → `add_payment_info`](README.md#add_payment_info--the-checkout-linked-to-this-session-0290).

### Changed
- **«Kjøp nå med Vipps» on the product detail goes straight to Vipps only when the cart is
  empty.** With lines already in the cart, the product is added and the checkout opens first
  (`vio:checkout-open`, Vipps preselected, no `vio:payment-redirect-*` events), every line and
  the total on screen. Before, the tap paid the WHOLE cart with only the Vipps page saying so
  (Mote & Livsstil, 2026-10-23: a jumper left in the cart 13 minutes earlier was paid along
  with the top bought «nå»). The cart's own Vipps button is unchanged: it pays the lines it shows.
- **Apple Pay on the product detail shows what it charges.** The sheet's amount is fixed before
  the tap and was the product's price, while the charge was the sponsor's whole cart. The sheet
  now opens only on an empty cart, prepared for the product × the chosen quantity (it is prepared
  again when the quantity or variant changes); with lines already in the cart — or while the
  sheet for a new quantity is still being prepared — the product is added and the checkout opens
  (`vio:checkout-open` with `paymentMethod: 'apple-pay'`), where Apple Pay charges the total shown.

### Fixed
- **The lines the shopper pays for are the lines the page shows.** The checkout, and the
  Vipps / Stripe page, are built on the backend cart — every line in it — while the drawer
  and the checkout summary drew this tab's memory. Now the SDK reads the server's cart right
  before a checkout is created or a payment link minted, and when `<vio-cart>` / `<vio-checkout>`
  open, and draws that; an open checkout recomputes its lines and total when the cart changes
  under it.
- **Other tabs of the site are heard.** The carts are shared through `localStorage` but each
  tab read them once, at load: a payment in one tab left the others showing — and adding to —
  a cart that was already paid; a line added in one tab was missing from the others until a
  reload. Now a tab adopts what another tab wrote (`storage` event), except for a sponsor it is
  mid-add for.
- **Vipps Express: the checkout no longer adds our shipping to the total.** The delivery is
  chosen and paid inside Vipps, but with Vipps selected the checkout still added the seller's
  first rate (Careless QA, 2026-10-24: «Frakt – Default Shipping» 10 kr, 1 308 kr on screen and
  on the button, 1 298 kr in Vipps). With Vipps as the method and Express on for the seller,
  the summary says «Frakt: Velges i Vipps» and the total and «Betal … med Vipps» are the items.
  Vipps without Express, and every other method, still add the rate as before.
- **The `purchase` of a paid return is sent, not left in the queue** (2026-10-24). Order 4128
  (Careless, prod, 2026-10-23 22:40, after two abandoned trips to Vipps): the shopper
  paid, came back, saw the confirmation, and the brand's panel never counted the sale — Commerce
  had its `order_paid`, the collector no `purchase`. The return was read as paid; the one way the
  code loses that purchase is the queue: it was built, with the order number, into a queue sent
  every 5 s, and leaving the page right away (back to the Vipps app, the home screen) beaconed
  only a purchase still waiting for its number — a phone that discards a hidden tab never runs
  the next tick. Now the purchase is sent as soon as it is built, and when the page hides
  everything still queued leaves by beacon.

### ⚠️ Upgrade notes
- **The collector must accept `add_payment_info`** before it is counted: one that does not know the
  name rejects that event alone (`202` with `rejected`), the rest of the batch is kept. Nothing to
  do in the host.
- A host that handles `vio:checkout-open` only from the cart: the product detail now emits it
  too when «Kjøp nå med Vipps» or Apple Pay is tapped on a non-empty cart (it already did when
  Express was off for the seller), now also with `paymentMethod: 'apple-pay'`. Check that your
  handler opens `<vio-checkout>` for the detail's event.
- A host with its own cart drawer or badge: listen to `vio:cart-updated` (or `Vio.cart`'s
  `change`) — the lines can now change without a tap in that tab.
- One more `GetCart` per checkout creation / payment link and per opening of the drawer or the
  checkout.

## 0.28.0 — 2026-10-22

### Added
- **The detail's layout is public**: 31 new `applyVioTheme` keys, each a `--vio-*` property
  (logo height and zoom, image fit / aspect / max height / zoom / side margin, thumbnail size and gap, option
  height and gap, button height and radius, a sticky buy zone, cart / checkout widths,
  confirmation logo and title, the redirect overlay), plus `::part` names on every piece of
  the detail and the confirmation. The same keys serve our demo, Replit and Vev's Config block.
  See [README → Layout](README.md#layout-of-the-detail-cart-checkout-and-confirmation-028).
- **The hand-over to Vipps**: a full-screen «Åpner Vipps …» with a soft fade from the tap to
  the Vipps page (detail, cart, checkout), which also stops a second tap; events
  `vio:payment-redirect-start` (cancelable — draw your own loader), `vio:payment-redirect-error`
  and `vio:payment-redirect-cancel`. See [README → The hand-over to Vipps](README.md#the-hand-over-to-vipps-028).
- `commerce.checkout_id` on every `purchase` the SDK can tie to a checkout, and
  `props.order_id_kind` (`'order'` | `'checkout'`).
- `vio:payment-success` may carry `orderNumber` when the checkout already knows it.
- `purchaseIdsOf(detail)` → `{ orderId, checkoutId, orderIdKind }` (from `/core`) for
  hosts with their own analytics sink.

### Changed
- **Product detail** (asked by Mote & Livsstil): the selling brand's logo (its name without
  one; a square logo with the name beside it) sits **top left beside ✕**, no longer above the
  image; every main image shows in **one 4:5 box it fills** (`cover`) — no white bars, no jump
  between photos of different shapes; thumbnails are **one row** (swipe, arrows with a mouse,
  the selected one kept in view) instead of wrapping; sizes are **compact** (36px); **Vipps
  comes first**, above quantity and «Legg i handlekurv»; the **description folds** («Beskrivelse»
  opens on a tap); under the buy buttons, **«Du handler direkte hos {brand}.»**, with links to the
  brand's «Kjøpsvilkår» and «Angrerett og retur» when its sponsor block carries `termsUrl` /
  `refundPolicyUrl` (https only; `Vio.sponsorIdentity()` returns them too). On desktop the
  description comes before the buy zone, which stays pinned at the bottom of the panel; phones
  keep buy zone, then description.
- The confirmation's brand logo is 40px tall (was max 32px).

### Fixed
- **Phones: the detail, the cart and the checkout close by pulling them down**, from the grab bar
  or the top bar (logo / title and ✕): the sheet follows the finger, and closes when let go far
  enough or with a flick, or springs back. Before, the grab bar only answered a tap — pulling it
  scrolled the sheet. The checkout never closes this way mid-payment.
- **Phones: the page behind stays put while a sheet is open.** A swipe past the end of the
  detail, cart or checkout used to scroll the article underneath. The page is locked while any
  sheet is open and comes back to the same place when the last one closes. Desktop drawers are
  unchanged.
- **The `purchase` event's `commerce.order_id` is Vio's order number** (`4415`), not the
  checkout's uuid. Before, every purchase paid through a redirect (Vipps, Klarna, hosted
  Stripe) or whose order a webhook creates carried the uuid, so Commerce could never net
  a cancellation or refund (`order_cancelled` / `order_refunded`, ADR-0036) against it.
  ([#88](https://github.com/vio-live/vio-web-sdk/pull/88))

### ⚠️ Upgrade notes
- **The product detail looks different** after upgrading (see *Changed*). A host that styled
  `.sponsor-header` / `.topbar-brand` from outside: they are gone — use `::part(sponsor)`.
  Hosts that want the old look back: `detailImageAspect: '1 / 1'`, `detailImageFit: 'contain'`,
  `detailOptionHeight: '42px'`, `detailBuyPosition: 'static'`. The `4 / 5` box crops photos of
  other shapes: pick the proportion that fits the catalog, or `contain`.
- A host with its own «loading Vipps» screen: call `preventDefault()` on
  `vio:payment-redirect-start`, or the SDK's overlay shows on top of yours.
- **The `purchase` may leave up to 10 s after `vio:payment-success`**: the SDK asks the
  checkout for the order number at once and then after 0.5, 1, 2, 3 and 3 s. The confirmation screen, the
  cart and the payment never wait — only the analytics event. If the page hides first,
  the event leaves at once with the checkout id (`order_id_kind: 'checkout'`).
- **Hosts with their own sink (Vev):** read the ids with `purchaseIdsOf(detail)` and wait
  for the number the same way (`Vio.checkout.getOrderReference(checkoutId)`), or your
  purchases keep the uuid.
- **Dashboards / queries** that joined purchases by checkout uuid: use `checkout_id`.
- **Hosts that lock the page themselves when a Vio sheet opens** (phones): the SDK does it now —
  `position: fixed` on `<body>` at the current offset, its own inline styles restored and the
  scroll put back on close. Drop yours, or make sure it does not undo the body's styles while a
  sheet is still open.
- One `purchase` per checkout per page load: a second `vio:payment-success` for the same
  checkout adds nothing.
- **«Kjøpsvilkår · Angrerett og retur» need the backend**: the links show only when the
  sponsor block carries `termsUrl` / `refundPolicyUrl`, which the campaigns service sends
  once the brand fills them in (Settings → Brand → Shopper policies). Until then the
  sentence «Du handler direkte hos {brand}.» shows alone. Nothing to do on the host.

## 0.27.0 — 2026-10-21

### Added
- **The brand that sells is named** — name and logo — in the product detail (top),
  the checkout header («Du handler hos …») and the confirmation («Du har handlet hos
  …»), also after a Vipps return and a reload. ([#91](https://github.com/vio-live/vio-web-sdk/pull/91))
- `Vio.sponsorIdentity(sponsorId, { checkoutId? })` → `{ id, name, logoUrl, avatarUrl } | null`.
- `vio:checkout-open` and `vio:payment-success` carry `sponsor: { id, name, logoUrl }`.
- `Vio.checkout.getOrderReference(checkoutId, sponsorId?)` also answers `sponsor`.
- `sponsorIdentityFrom(bootstrap, sponsorId)` exported from `/core`.

### Changed
- The detail's top line names the seller only once (no repeated seller name).
- The checkout remembers, per tab, which sponsor each checkout belongs to
  (`sessionStorage` `vio.checkoutSponsor.v1`, last 20 checkouts).

### ⚠️ Upgrade notes
- The sponsor in the checkout and its confirmation is **the checkout's** (the cart's
  brand), never the article's: an article of one brand can sell another brand's product.
- A host confirmation page that must survive a reload keeps `checkoutId` and `sponsorId`
  in its own URL and asks `getOrderReference` again: the SDK cleans its return
  parameters after using them. Recipe in [README → Sponsor identity](README.md#sponsor-identity--name-and-logo).
- New marks are styled with `--vio-*` tokens and exposed as `part="sponsor"`.

## 0.26.1 — 2026-10-21

### Fixed
- A surface with **no active campaign** still names its channel sponsor in the
  attribution (before, the sponsor came out empty). ([#89](https://github.com/vio-live/vio-web-sdk/pull/89))

## 0.26.0 — 2026-10-20

### Added
- **The order is born attributed** (ADR-0035 B): every `AddItem` / quantity increase
  carries the line's `origin` (`campaign_id`, slot, `component_kind`, `content_url`,
  `content_title`), and `CreateCheckout` / the last `UpdateCheckout` carry the checkout's
  `attribution`. See [README → Attribution on the order](README.md#attribution-on-the-order--what-commerce-receives-026).

### Changed
- `content_url` is sent **without query string or fragment**.
- Privacy mode `minimal` sends neither the page nor the slot.
- The surface's privacy mode is preloaded, so the first events already respect it.
- `vio:payment-success` never waits longer than the page stays open; one reference
  request per checkout.
- The landing `referrer` has no query and is dropped when it is a self-referral;
  `buyer_id` only with consent.

### ⚠️ Upgrade notes
- **Against a gateway without the new fields** (`origin` on `LineItemInput` / `UpdateItem`,
  `attribution` on the checkout) the SDK resends the operation without them once per page
  load and says so in the console: the cart works as in 0.25, **but the order is not
  attributed**. Deploy the backend for the attribution to reach Commerce.
- Hosts that add to the cart with their own button should pass
  `origin: Vio.attribution(slot)` (or `e.detail.origin`) to `Vio.cart.addProduct`.

## 0.25.0 — 2026-10-19

### Added
- The checkout asks the gateway for **`buyer_ref`** (a keyed hash of the buyer's email)
  and puts it on `vio:payment-success` → analytics `buyer_id`.
- Every event carries a **`client`** block: language, the landing's referrer and utm
  parameters, screen size and time zone (see [README → The visit and the buyer](README.md#the-visit-and-the-buyer--client-and-buyer_id-025)).
- Slot manifests carry `kind`; every element carries `component_template_id`.

### Changed
- A slot assigned `page` counts as the page's campaign when its sponsor is known.

### ⚠️ Upgrade notes
- Never store an email from the events: `buyerRef` is the reference to keep.
- With `requireConsent`, nothing is written (landing memory, ids) until `setConsent(true)`,
  and `buyer_id` is not sent.

## 0.24.0 — 2026-10-16

### Added
- **The page says which campaign it belongs to** (ADR-0034, amendment 3):
  `Vio.init({ campaignId })`, `<body data-vio-campaign="…">`, or `vio-campaign` on one
  element. See [README → Page campaign](README.md#page-campaign--an-editorial-page-that-belongs-to-one-campaign).

### Fixed
- The cart's reconcile skips the mutation that is answering; card context per product;
  title and URL capped to the collector's limits.

### ⚠️ Upgrade notes
- The attributes are read **when an element mounts**: in an SPA, update `data-vio-campaign`
  (or call `Vio.init` again) before mounting the next article's blocks.
- A paused, unknown or non-numeric campaign falls through to the next level.

## 0.23.1 — 2026-10-16

### Added
- **Automatic slot identity**: with `data-vio-scope` (and `data-vio-scope-name`) on an
  ancestor, every element registers itself (`article-123-carousel-1`); `Vio.attribution()`.
- The cart remembers the origin of each unit; a purchase is split per campaign.

### Fixed
- Collector limits respected; a one-campaign purchase is one slice; stable origins.

## 0.23.0 — 2026-10-16

### Added
- **Slots**: the page declares its slots and each one resolves its campaign from the
  dashboard (ADR-0027 / 0034). See [README → Slots](README.md#slots--where-things-happen-on-a-page).

### Fixed
- The checkout waits for pending cart mutations before creating a checkout or a payment link.
- GraphQL cart calls time out after 15 s.

### ⚠️ Upgrade notes
- `Vio.init({ platform: 'web' | 'custom-web' | 'vev' })` — default `'web'`. Only that
  platform's assignments come back.

## 0.22.0 — 2026-10-16
Version bump only; same code as 0.21.1.

## 0.21.1 — 2026-10-16

### Fixed
- Quantity changes are serialized and coalesced per cart line: quick taps on + / − end on
  the quantity the shopper sees, with one request in flight at a time.

## 0.21.0 — 2026-10-15

### Fixed
- Analytics: `order_id` only with Vio ids, the cart's `value`, and `checkout_id` on
  payment returns.

## 0.20.5 — 2026-10-15

### Fixed
- Analytics: the real `campaign_id`, a consistent `order_id` on `purchase`, and
  `X-Api-Key` on the events request.

## 0.20.4 — 2026-10-14

### Fixed
- A bootstrap request started before a re-init no longer lands in the new configuration.

## 0.20.3 — 2026-10-12

### Changed
- A cart already paid in another tab reads «already paid», not «failed».

## 0.20.1 / 0.20.2 — 2026-10-12

### Fixed
- The dialogs' focus trap keeps keyboard focus inside in Safari, and pulls it back when the
  browser walks out of the dialog.

## 0.20.0 — 2026-10-09

### Added
- Keyboard and focus in the detail, cart and checkout: focus moves in on open, Tab stays
  inside, Esc closes, focus returns on close.

### Changed
- The detail and the cart read the corner radius from the theme (`--vio-radius-*`).
- When a payment cannot start, the shopper is told what to do (empty cart, cart changed in
  another tab, already paid) instead of a raw error.

## 0.19.0 — 2026-10-08

### Changed
- The product detail's header shows the seller's **Company name** (Vio Commerce →
  Settings → Company), the brand when there is none. *(Superseded in 0.27.0 by the
  sponsor's name and logo.)*

### ⚠️ Upgrade notes
- The name is read with its own query outside the product cache (`useCache: false`): a
  narrow query written to the gateway's product cache would hand the next product query a
  product without price or images.

## 0.18.0 — 2026-10-08

### Added
- Vipps' **official button** in the detail, the cart and the checkout; **Vipps Express**
  from the product and the cart (the app collects address and delivery).
- Stripe Connect in the embedded payment and Apple Pay (ADR-0022).

### Changed
- Back from a payment page the drawer shows **only** «Bekrefter betalingen…» until it
  knows the outcome — never the checkout behind it.
- The receipt's «Ordrenummer» is **Vio's order number** (`#4497`), never the checkout's uuid.

### ⚠️ Upgrade notes
- Payment returns come back to **the same URL** with `vio_payment`, `vio_method`,
  `vio_sponsor`, `checkout_id`: keep `<vio-checkout>` mounted on every route and do not
  strip the query string on load.
- The Vipps button loads `cdn.vippsmobilepay.com`: allow it in a CSP.

## 0.17.0 and earlier
Not recorded here — see the git history and the [releases](https://github.com/vio-live/vio-web-sdk/commits/main).
Highlights: Stripe on our own page (0.16), payment method first (0.15), Kustom (0.14),
Adyen (0.13), Nexi (0.12), analytics with consent (0.6 → 0.11).
