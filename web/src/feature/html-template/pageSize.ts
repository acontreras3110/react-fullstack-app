// Tamaño de la hoja (funciones sobre el HTML, sin React).
//
// Va en un <style data-pdf-size="..."> al final del <head>. La API imprime con `preferCSSPageSize`,
// así que basta con `@page { size }`: no hay que tocar el servidor.

export type PageSize = 'letter' | 'a4' | 'oficio'

export const PAGE_SIZES: Record<PageSize, { label: string; detail: string; width: string; height: string }> = {
  letter: { label: 'Carta', detail: '21,6 × 27,9 cm', width: '8.5in', height: '11in' },
  a4: { label: 'A4', detail: '21 × 29,7 cm', width: '210mm', height: '297mm' },
  oficio: { label: 'Oficio', detail: '21,6 × 33 cm', width: '8.5in', height: '13in' },
}

const BLOCK = /<style\b[^>]*\bdata-pdf-size="(letter|a4|oficio)"[^>]*>[\s\S]*?<\/style>[ \t]*\n?/i

function toHtml(size: PageSize): string {
  const { width, height } = PAGE_SIZES[size]
  // `.page`: hoja de la plantilla base. `.sheet`: páginas de un PDF importado como imagen.
  return `<style data-pdf-size="${size}">
  @page { size: ${width} ${height}; }
  .page { width: ${width}; min-height: ${height}; }
  .sheet { width: ${width}; height: calc(${height} - 0.02in); }
</style>`
}

/** El elegido; si no se ha elegido, el del `@page` del documento; si no, Carta (el de la API). */
export function readPageSize(html: string): PageSize {
  const chosen = html.match(BLOCK)?.[1]
  if (chosen) return chosen.toLowerCase() as PageSize
  return /@page[^{]*\{[^}]*\bsize\s*:\s*A4\b/i.test(html) ? 'a4' : 'letter'
}

export function writePageSize(html: string, size: PageSize): string {
  const block = `${toHtml(size)}\n`
  if (BLOCK.test(html)) return html.replace(BLOCK, () => block)
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${block}</head>`) : block + html
}

/** Alto real del contenido de un iframe (se encoge un instante: si no, nunca baja del alto actual). */
export function contentHeight(iframe: HTMLIFrameElement): number {
  const doc = iframe.contentDocument
  if (!doc?.body) return 0
  const previous = iframe.style.height
  const minimum = iframe.style.minHeight
  iframe.style.height = iframe.style.minHeight = '0px'
  const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight)
  iframe.style.height = previous
  iframe.style.minHeight = minimum
  return height
}
