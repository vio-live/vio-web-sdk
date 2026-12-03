/**
 * Artículo de publisher en QA — las tarjetas las pinta la página (como Replit),
 * y la SDK solo les añade lo de la marca (ADR-0047):
 *
 *   npm run dev   →   http://127.0.0.1:5173/publisher.html?campaignId=36&sponsorId=1340
 *
 * Cada tarjeta lleva `data-vio-product-id`, `data-vio-sponsor-id` y un
 * `[data-vio-price]`; el contenedor del artículo, `data-vio-campaign`. Sin la SDK
 * (o sin promoción) se queda lo que pintó la página.
 *
 * Parámetros: los de `main.ts` (apiKey, env, campaignId) y, además,
 *   sponsorId   la marca de las tarjetas (por defecto 1340, la tienda de QA)
 *   productIds  las tarjetas (por defecto, los cuatro productos de prueba de la copia de Villoid)
 */
import { Vio } from '../src/index'
import '../src/ui/index' // registra los <vio-*> y arranca la decoración de las tarjetas
import type { VioCart } from '../src/ui/components/vio-cart'
import type { VioCheckout } from '../src/ui/components/vio-checkout'
import type { PaymentMethod } from '../src/core/checkout/types'
import { readQaConfig } from './qa-config'

const env = import.meta.env as Record<string, string | undefined>
const search = new URLSearchParams(location.search)
const qa = readQaConfig(location.search, {
  VITE_VIO_API_KEY: env.VITE_VIO_API_KEY,
  VITE_VIO_API_BASE: env.VITE_VIO_API_BASE,
  VITE_VIO_GRAPHQL_BASE: env.VITE_VIO_GRAPHQL_BASE,
  VITE_VIO_STRIPE_PK: env.VITE_VIO_STRIPE_PK,
})
const campaignId = qa.campaignId ?? 36
const sponsorId = Number(search.get('sponsorId')) || 1340

/** Lo que el servidor del publisher sabe de cada producto (texto e imagen); el precio, el de la tienda. */
interface HostCard { id: number; brand: string; title: string; price: number; image: string }
const burst = (name: string) => `https://burst.shopifycdn.com/photos/${name}.jpg?width=600&format=pjpg&exif=0&iptc=0`
const DEFAULT_CARDS: HostCard[] = [
  { id: 420302, brand: 'Vio Promo Test', title: 'Hedvig minikjole', price: 1199, image: burst('a-woman-in-a-red-dress-sits-and-ponders-a-wall-of-mirrors') },
  { id: 420304, brand: 'Vio Promo Test', title: 'Ullgenser krem', price: 599, image: burst('close-up-of-model-wearing-cream-sweater') },
  { id: 420303, brand: 'Vio Promo Test', title: 'Silkeskjerf', price: 349, image: burst('blue-and-orange-scarf-product') },
  { id: 420301, brand: 'Vio Promo Test', title: 'T-skjorte hvit', price: 299, image: burst('back-of-mens-white-shirt') },
]

const kr = (n: number) => `${new Intl.NumberFormat('nb-NO').format(n)} kr`
const statusEl = document.getElementById('qa-status')!
const hintEl = document.getElementById('qa-hint')!
const say = (el: HTMLElement, text: string) => {
  el.textContent = text
  el.hidden = !text
}

/** Las tarjetas, como las pintaría el servidor del publisher (sin SDK). */
function paintHostCards(): void {
  const wanted = qa.productIds.length ? qa.productIds : DEFAULT_CARDS.map((c) => c.id)
  const cards = wanted.map((id) => DEFAULT_CARDS.find((c) => c.id === id) ?? { id, brand: '', title: `Produkt ${id}`, price: 0, image: '' })
  document.getElementById('qa-article')!.setAttribute('data-vio-campaign', String(campaignId))
  const grid = document.getElementById('qa-cards')!
  grid.replaceChildren(
    ...cards.map((c) => {
      const el = document.createElement('div')
      el.className = 'seo-product-card'
      el.dataset.vioProductId = String(c.id)
      el.dataset.vioSponsorId = String(sponsorId)
      el.innerHTML = `
        ${c.image ? `<img alt="" src="${c.image}">` : '<img alt="">'}
        <p class="brand"></p><p class="title"></p>
        <p class="price" data-vio-price></p>
        <button type="button">Se produkt</button>`
      el.querySelector('.brand')!.textContent = c.brand
      el.querySelector('.title')!.textContent = c.title
      el.querySelector('.price')!.textContent = c.price ? kr(c.price) : ''
      el.querySelector('button')!.addEventListener('click', () =>
        el.dispatchEvent(
          new CustomEvent('vio:product-click', {
            bubbles: true,
            composed: true,
            detail: { productId: String(c.id), brand: c.brand, name: c.title, sponsorId: String(sponsorId), campaignId },
          }),
        ),
      )
      return el
    }),
  )
}

paintHostCards()
if (!qa.init) {
  say(hintEl, 'Falta la key: ?apiKey=<key pública de la surface>, o VITE_VIO_API_KEY en .env.local.')
  say(statusEl, 'Sin SDK: lo que pintó la página.')
} else {
  Vio.init({ ...qa.init, campaignId })
  say(statusEl, `QA · campaña ${campaignId} · marca ${sponsorId}`)
  wireCartAndCheckout()
  Vio.bootstrap().catch((err) => say(hintEl, `El bootstrap falló: ${err instanceof Error ? err.message : String(err)}`))
}

/** El carrito y el checkout, como en `main.ts`. */
function wireCartAndCheckout(): void {
  const cart = document.getElementById('cart') as VioCart
  const checkout = document.getElementById('checkout') as VioCheckout
  const countEl = document.getElementById('cart-count')!
  document.getElementById('open-cart')!.addEventListener('click', () => cart.show())
  document.getElementById('clear-cart')!.addEventListener('click', () => Vio.cart.clearAllCarts())
  const syncBadge = () => {
    countEl.textContent = String(Vio.cart.itemCount)
  }
  Vio.cart.addEventListener('change', syncBadge)
  syncBadge()
  document.addEventListener('vio:checkout-open', (e: Event) => {
    const detail = (e as CustomEvent<{ sponsorId: number; paymentMethod?: string; express?: boolean }>).detail
    cart.close()
    try {
      Vio.checkout.open(detail.sponsorId)
      if (detail.paymentMethod) Vio.checkout.selectPaymentMethod(detail.paymentMethod as PaymentMethod)
    } catch (err) {
      console.warn('[qa] checkout.open falló:', err)
      return
    }
    checkout.express = detail.express === true
    setTimeout(() => checkout.show(), 200)
  })
}
