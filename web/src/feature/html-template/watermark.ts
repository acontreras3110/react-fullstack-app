// Marca de agua (funciones sobre el HTML, sin React).
//
// Es un bloque `position: fixed` que ocupa la hoja: al imprimir, Chromium repite los elementos
// fijos en TODAS las páginas, así que la API no necesita hacer nada especial.
// La configuración viaja en atributos data-*: el HTML es la única fuente de verdad.

export type Vertical = 'top' | 'middle' | 'bottom'
export type Horizontal = 'left' | 'center' | 'right'

export type Watermark = {
  src: string
  vertical: Vertical
  horizontal: Horizontal
  size: number // ancho en % de la hoja
  opacity: number // %
}

export const DEFAULT_WATERMARK = { vertical: 'middle', horizontal: 'center', size: 50, opacity: 15 } as const

const FLEX = { top: 'flex-start', middle: 'center', bottom: 'flex-end', left: 'flex-start', center: 'center', right: 'flex-end' }

const BLOCK = /<div\b[^>]*\bdata-pdf-watermark\b[^>]*>\s*<img\b[^>]*>\s*<\/div>[ \t]*\n?/i

// pointer-events: none -> en Diseño no estorba: los clics llegan al texto de debajo.
function toHtml(w: Watermark): string {
  const box =
    'position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 9999; pointer-events: none; ' +
    `display: flex; box-sizing: border-box; padding: 32px; align-items: ${FLEX[w.vertical]}; justify-content: ${FLEX[w.horizontal]}`
  return (
    `<div data-pdf-watermark data-vertical="${w.vertical}" data-horizontal="${w.horizontal}" ` +
    `data-size="${w.size}" data-opacity="${w.opacity}" contenteditable="false" style="${box}">` +
    `<img src="${w.src}" alt="" style="width: ${w.size}%; max-height: 100%; object-fit: contain; opacity: ${w.opacity / 100}"></div>`
  )
}

export function readWatermark(html: string): Watermark | null {
  const block = html.match(BLOCK)?.[0]
  if (!block) return null
  const el = new DOMParser().parseFromString(block, 'text/html').querySelector<HTMLElement>('[data-pdf-watermark]')
  if (!el) return null
  return {
    src: el.querySelector('img')?.getAttribute('src') ?? '',
    vertical: (el.dataset.vertical as Vertical) || DEFAULT_WATERMARK.vertical,
    horizontal: (el.dataset.horizontal as Horizontal) || DEFAULT_WATERMARK.horizontal,
    size: Number(el.dataset.size) || DEFAULT_WATERMARK.size,
    opacity: Number(el.dataset.opacity) || DEFAULT_WATERMARK.opacity,
  }
}

/** Pone, cambia o quita (null) la marca de agua. */
export function writeWatermark(html: string, watermark: Watermark | null): string {
  const block = watermark ? `${toHtml(watermark)}\n` : ''
  if (BLOCK.test(html)) return html.replace(BLOCK, () => block)
  if (!watermark) return html
  return /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>\n?/i, (open) => `${open.trimEnd()}\n${block}`) : block + html
}
