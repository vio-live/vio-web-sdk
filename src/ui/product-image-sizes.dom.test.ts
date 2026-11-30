// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mount, unmountAll } from './test-harness.js'
import type { VioProduct } from './components/vio-product.js'

/**
 * The card paints the 500 px WebP (`image-src`, from `imageSources(image,
 * 'card').src`) instead of `image-url`, the 1024 px file.
 */
const BASE = 'https://container.vio.live/reachu-uploads-production/product-images/ab12'

afterEach(() => unmountAll())

async function card(props: Partial<VioProduct>): Promise<HTMLImageElement | null> {
  const el = await mount<VioProduct>('vio-product', props)
  return el.shadowRoot!.querySelector<HTMLImageElement>('.image img')
}

describe('<vio-product> image sizes', () => {
  it('with image-src: the card paints that file, and nothing for the browser to choose from', async () => {
    const img = await card({ imageUrl: `${BASE}large.jpg`, imageSrc: `${BASE}medium.webp`, name: 'No7' })
    expect(img?.getAttribute('src')).toBe(`${BASE}medium.webp`)
    expect(img?.hasAttribute('srcset')).toBe(false)
    expect(img?.hasAttribute('sizes')).toBe(false)
    expect(img?.getAttribute('loading')).toBe('lazy')
  })

  it('without it: image-url, as before', async () => {
    const img = await card({ imageUrl: 'https://www.boots.no/media/no7.jpg?size=large', name: 'No7' })
    expect(img?.getAttribute('src')).toBe('https://www.boots.no/media/no7.jpg?size=large')
    expect(img?.hasAttribute('srcset')).toBe(false)
  })

  it('a host may still give a srcset and sizes of its own', async () => {
    const img = await card({
      imageUrl: `${BASE}large.jpg`,
      imageSrcset: `${BASE}medium.webp 500w, ${BASE}large.webp 1024w`,
      imageSizes: '240px',
      name: 'No7',
    })
    expect(img?.getAttribute('srcset')).toBe(`${BASE}medium.webp 500w, ${BASE}large.webp 1024w`)
    expect(img?.getAttribute('sizes')).toBe('240px')
  })

  it('sizes alone, without a srcset, is not written', async () => {
    const img = await card({ imageUrl: `${BASE}large.jpg`, imageSizes: '320px', name: 'No7' })
    expect(img?.hasAttribute('sizes')).toBe(false)
  })
})
