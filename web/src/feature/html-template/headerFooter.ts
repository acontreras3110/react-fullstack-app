// Encabezado y pie de la plantilla (funciones puras sobre el HTML).
// La API reconoce estos atributos y los repite en cada página del PDF.

export type Part = 'header' | 'footer'

// `class="pageNumber"` / `"totalPages"`: Chromium escribe ahí los números (aquí se ven como #).
const number = (name: string) => `<span class="${name}" contenteditable="false">#</span>`

const BOX = 'padding: 0 0.75in; font-size: 11px; color: #555'

const SNIPPETS: Record<Part, string> = {
  header: `<header data-pdf-header style="${BOX}; text-align: right">Encabezado del documento</header>`,
  footer: `<footer data-pdf-footer style="${BOX}; text-align: center">Página ${number('pageNumber')} de ${number('totalPages')}</footer>`,
}

const pattern = (part: Part) => new RegExp(`<${part}\\b[^>]*\\bdata-pdf-${part}\\b[\\s\\S]*?</${part}>[ \\t]*\\n?`, 'i')

export const hasPart = (html: string, part: Part) => pattern(part).test(html)

export const removePart = (html: string, part: Part) => html.replace(pattern(part), '')

/** El encabezado va al principio del <body> y el pie al final. */
export function addPart(html: string, part: Part): string {
  if (hasPart(html, part)) return html
  const snippet = `${SNIPPETS[part]}\n`
  if (part === 'header') {
    return /<body\b[^>]*>/i.test(html)
      ? html.replace(/<body\b[^>]*>\n?/i, (open) => `${open.trimEnd()}\n${snippet}`)
      : snippet + html
  }
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, () => `${snippet}</body>`) : `${html}\n${snippet}`
}
