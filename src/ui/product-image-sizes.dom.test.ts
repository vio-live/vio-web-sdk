// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mount, unmountAll } from './test-harness.js'
import type { VioProduct } from './components/vio-product.js'

/**
 * The card loads the size variant that fits (`image-srcset` + `image-sizes`,
 * from `imageSources(image, 'card')`) instead of `image-url`, the 1024 px file.
 */
const BASE = 'https://container.vio.live/reachu-uploads-production/product-images/ab12'

afterEach(() => unmountAll())

async function card(props: Partial<VioProduct>): Promise<HTMLImageElement | null> {
  const el = await mount<VioProduct>('vio-product', props)
  return el.shadowRoot!.querySelector<HTMLImageElement>('.image img')
}

describe('<vio-product> image sizes', () => {
  it('with image-srcset: srcset and sizes on the img, image-url as the fallback', async () => {
    const img = await card({
      imageUrl: `${BASE}large.jpg`,
      imageSrcset: `${BASE}medium.webp 500w, ${BASE}large.webp 1024w`,
      imageSizes: 'auto, (max-width: 640px) 50vw, 320px',
      name: 'No7',
    })
    expect(img?.getAttribute('srcset')).toBe(`${BASE}medium.webp 500w, ${BASE}large.webp 1024w`)
    expect(img?.getAttribute('sizes')).toBe('auto, (max-width: 640px) 50vw, 320px')
    expect(img?.getAttribute('src')).toBe(`${BASE}large.jpg`)
    expect(img?.getAttribute('loading')).toBe('lazy')
  })

  it('without it: only src, as before', async () => {
    const img = await card({ imageUrl: 'https://www.boots.no/media/no7.jpg?size=large', name: 'No7' })
    expect(img?.getAttribute('src')).toBe('https://www.boots.no/media/no7.jpg?size=large')
    expect(img?.hasAttribute('srcset')).toBe(false)
    expect(img?.hasAttribute('sizes')).toBe(false)
  })

  it('sizes alone, without a srcset, is not written', async () => {
    const img = await card({ imageUrl: `${BASE}large.jpg`, imageSizes: '320px', name: 'No7' })
    expect(img?.hasAttribute('sizes')).toBe(false)
  })
})
