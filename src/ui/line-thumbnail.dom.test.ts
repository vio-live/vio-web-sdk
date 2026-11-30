// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from 'lit'
import { lineThumbnail } from './line-thumbnail.js'

/**
 * The thumbnail of a cart line, in the cart and in the checkout: 64-80 px
 * painted from the 1024 px file until now.
 */
const BASE = 'https://container.vio.live/reachu-uploads-production/product-images/ab12'

function img(item: Parameters<typeof lineThumbnail>[0]): HTMLImageElement {
  const host = document.createElement('div')
  render(lineThumbnail(item, 'No7'), host)
  return host.querySelector('img')!
}

describe('lineThumbnail', () => {
  it('a line with image sizes: the 150 px WebP, the 500 px one for a dense screen', () => {
    const el = img({
      imageUrl: `${BASE}large.jpg`,
      imageSizes: { thumbnail_webp: `${BASE}thumbnail.webp`, medium_webp: `${BASE}medium.webp`, large_webp: `${BASE}large.webp` },
    })
    expect(el.getAttribute('src')).toBe(`${BASE}thumbnail.webp`)
    expect(el.getAttribute('srcset')).toBe(`${BASE}thumbnail.webp 150w, ${BASE}medium.webp 500w`)
    expect(el.getAttribute('sizes')).toBe('80px')
    expect(el.getAttribute('alt')).toBe('No7')
  })

  it('a line without them (a cart from before, an image on the merchant host): imageUrl, as before', () => {
    const el = img({ imageUrl: 'https://www.boots.no/media/no7.jpg?size=large' })
    expect(el.getAttribute('src')).toBe('https://www.boots.no/media/no7.jpg?size=large')
    expect(el.hasAttribute('srcset')).toBe(false)
    expect(el.hasAttribute('sizes')).toBe(false)
  })
})
