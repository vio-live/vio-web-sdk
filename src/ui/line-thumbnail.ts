/**
 * The thumbnail of a cart line, in the cart and in the checkout: the 150 px
 * WebP variant of its image when the line carries them (`imageSizes`, kept
 * from the product it was added from), else `imageUrl` as before — the
 * 1024 px file for a picture painted at 64-80 px.
 */
import { html } from 'lit'
import { imageSources } from '../core/images.js'
import type { CartLineItem } from '../core/cart/types.js'

export function lineThumbnail(item: Pick<CartLineItem, 'imageUrl' | 'imageSizes'>, alt: string) {
  const sources = imageSources({ url: item.imageUrl, sizes: item.imageSizes }, 'thumb')
  return html`<img src=${sources?.src ?? item.imageUrl} alt=${alt} />`
}
