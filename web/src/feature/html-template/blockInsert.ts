// Insertar un BLOQUE (tabla, viñetas) donde está el cursor, sin React.
//
// ❌ Meterlo tal cual dentro de un párrafo: <p>Hola <table>…</table></p> no es HTML válido. Al
//    volver a leerlo, el parser cierra el <p> antes de la tabla y sobra un </p>.
// ✅ Diseño: se parte el párrafo por el cursor. Código: se inserta detrás del párrafo.

export const isBlockSnippet = (snippet: string) => /^\s*<(table|ul|ol)\b/i.test(snippet)

const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre'
// Con el cursor directamente aquí (entre filas o entre viñetas) no cabe otro bloque.
const STRUCTURE = /^(TABLE|CAPTION|COLGROUP|THEAD|TBODY|TFOOT|TR|UL|OL)$/

/** Vista Diseño: mueve `range` (sin selección) a un sitio del DOM donde sí cabe un bloque. */
export function makeRoomForBlock(doc: Document, range: Range) {
  const node = range.startContainer
  // nodeType y no `instanceof`: el iframe tiene sus propios constructores.
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  if (!element) return

  const textBlock = element.closest(TEXT_BLOCKS)
  if (textBlock) {
    const rest = doc.createRange()
    rest.setStart(range.startContainer, range.startOffset)
    rest.setEndAfter(textBlock)
    const tail = rest.extractContents() // copia del párrafo con lo que había tras el cursor
    const after = tail.firstElementChild!
    textBlock.after(tail)
    range.setStartBefore(after) // entre las dos mitades
    range.collapse(true)
    if (isEmptyBlock(textBlock)) textBlock.remove() // el cursor estaba al principio
    if (isEmptyBlock(after)) after.append(doc.createElement('br')) // para poder escribir debajo
  } else if (STRUCTURE.test(element.tagName)) {
    range.setStartAfter(element.closest('table, ul, ol') ?? element)
    range.collapse(true)
  }
}

// Un comentario (<!--hb:...-->) no tiene texto, pero es Handlebars: ese bloque no está vacío.
function isEmptyBlock(el: Element) {
  return !el.textContent?.trim() && !el.querySelector('img, br') && !el.innerHTML.includes('<!--')
}

/** Vista Código: si `position` está dentro de un párrafo o título, dónde termina; si no, null. */
export function endOfTextBlock(html: string, position: number): number | null {
  for (const match of html.matchAll(/<(p|h[1-6]|pre)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)) {
    const end = match.index + match[0].length
    if (match.index < position && position < end) return end
  }
  return null
}
