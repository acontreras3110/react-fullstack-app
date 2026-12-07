// Márgenes de la hoja (funciones sobre el HTML, sin React).
//
// Son un <style data-pdf-margins> dentro de la plantilla; los valores (cm) van en data-*.
//   - `@page`: el margen del PDF, igual en TODAS las páginas. ❌ El `padding` de `.page` solo deja
//     margen arriba en la primera hoja y abajo en la última.
//   - `@media screen`: Diseño y Vista previa no paginan; el margen se imita con padding en <body>.

export type Margins = { top: number; right: number; bottom: number; left: number }

export const DEFAULT_MARGINS: Margins = { top: 1.9, right: 1.9, bottom: 1.9, left: 1.9 } // 0.75 in

const BLOCK = /<style\b[^>]*\bdata-pdf-margins\b[^>]*>[\s\S]*?<\/style>[ \t]*\n?/i

function toHtml({ top, right, bottom, left }: Margins): string {
  const all = `${top}cm ${right}cm ${bottom}cm ${left}cm`
  return `<style data-pdf-margins data-top="${top}" data-right="${right}" data-bottom="${bottom}" data-left="${left}">
  @page { margin: ${all} !important; }
  body { margin: 0 !important; }
  .page { width: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }
  @media screen {
    body { padding: ${all} !important; }
    [data-pdf-header], [data-pdf-footer] { padding-left: 0 !important; padding-right: 0 !important; }
  }
  @media print {
    [data-pdf-header], [data-pdf-footer] { padding-left: ${left}cm !important; padding-right: ${right}cm !important; }
  }
</style>`
}

export function readMargins(html: string): Margins | null {
  const open = html.match(BLOCK)?.[0].match(/^<style\b[^>]*>/i)?.[0]
  if (!open) return null
  const value = (side: keyof Margins) => {
    const found = open.match(new RegExp(`data-${side}="([\\d.]+)"`))
    return found ? Number(found[1]) : DEFAULT_MARGINS[side]
  }
  return { top: value('top'), right: value('right'), bottom: value('bottom'), left: value('left') }
}

/** Pone, cambia o quita (null) los márgenes. Van al final del <head> para ganar a los estilos propios. */
export function writeMargins(html: string, margins: Margins | null): string {
  const block = margins ? `${toHtml(margins)}\n` : ''
  if (BLOCK.test(html)) return html.replace(BLOCK, () => block)
  if (!margins) return html
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${block}</head>`) : block + html
}
