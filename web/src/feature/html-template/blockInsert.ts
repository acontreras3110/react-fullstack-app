// Insertar un BLOQUE (tabla, viñetas) donde está el cursor, sin React.
//
// No cabe en cualquier sitio:
//   - Dentro de {{#each}} (o {{#with}}): la lista nueva se leería como CAMPO de la exterior y
//     nunca se pintaría.
//   - Dentro de <table>/<ul>/<ol>: el parser HTML mueve el bloque a otro lado, sin avisar.
//   - Dentro de un párrafo: <p>Hola <table>…</table></p> no es HTML válido.
//
// ✅ Se sale del each y de la tabla/lista MÁS EXTERNOS que contengan el cursor (se inserta
//    después). El párrafo se parte (Diseño) o se salta (Código).
// ✅ Si la estructura no está bien cerrada y no hay sitio seguro, no se inserta y se avisa.
import { decodeHbComment } from './designDoc'

export const isBlockSnippet = (snippet: string) => /^\s*<(table|ul|ol)\b/i.test(snippet)

export const UNSAFE_INSERT =
  'No se pudo insertar: no hay un sitio seguro en el cursor. Pon el cursor dentro del documento, fuera de tablas y listas, y revisa que las etiquetas y los {{#each}} estén cerrados.'

// Bloques Handlebars que cambian el contexto de los datos.
const SCOPE_BLOCK = /^\{\{~?\s*([#/])\s*(each|with)\b/

// ---------- Vista Código (sobre el texto) ----------

// En orden: comentario Handlebars, comentario HTML, elementos de texto crudo, {{…}} y etiquetas
// (con los ">" que haya entre comillas).
const TOKENS =
  /\{\{!--[\s\S]*?--\}\}|<!--[\s\S]*?-->|<(script|style|title|textarea)\b[\s\S]*?<\/\1\s*>|\{\{\{[\s\S]*?\}\}\}|\{\{[\s\S]*?\}\}|<\/?[A-Za-z][^\s/>]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi

const CONTAINER_TAG = /^<(\/?)(p|h[1-6]|pre|table|ul|ol|head)(?=[\s/>])/i
// El navegador cierra solo un <p> o un título; estos, si quedan abiertos, no se sabe dónde acaban.
const MUST_CLOSE = new Set(['table', 'ul', 'ol', 'head', '#each', '#with'])

/** Primer sitio, desde `position` hacia delante, donde cabe un bloque; null si no es seguro. */
export function findBlockPosition(html: string, position: number): number | null {
  const ranges: [start: number, end: number][] = [] // dentro de ellos no se inserta
  const open = new Map<string, number[]>() // pila de aperturas por nombre

  const track = (name: string, closing: boolean, start: number, end: number) => {
    const stack = open.get(name) ?? []
    open.set(name, stack)
    if (!closing) stack.push(start)
    else {
      const from = stack.pop()
      if (from !== undefined) ranges.push([from, end])
    }
  }

  for (const match of html.matchAll(TOKENS)) {
    const token = match[0]
    const start = match.index
    const end = start + token.length
    ranges.push([start, end]) // nunca partir una etiqueta, un {{…}} ni un comentario
    const scope = SCOPE_BLOCK.exec(token)
    if (scope) track(`#${scope[2]}`, scope[1] === '/', start, end)
    const tag = CONTAINER_TAG.exec(token)
    if (tag) track(tag[2].toLowerCase(), tag[1] === '/', start, end)
  }

  // Salir de todo lo que lo contenga. Se repite: al salir de uno se puede caer dentro de otro.
  let result = position
  for (;;) {
    const ends = ranges.filter(([start, end]) => start < result && result < end).map(([, end]) => end)
    if (ends.length === 0) break
    result = Math.max(...ends)
  }

  for (const [name, stack] of open) {
    if (MUST_CLOSE.has(name) && stack.some((start) => start < result)) return null
  }
  // Documento completo: antes de <body> o después de </body> el parser recolocaría el bloque.
  const bodyOpen = /<body\b[^>]*>/i.exec(html) ?? /<html\b[^>]*>/i.exec(html)
  if (bodyOpen && result < bodyOpen.index + bodyOpen[0].length) return null
  const bodyClose = html.search(/<\/(body|html)\s*>/i)
  if (bodyClose !== -1 && result > bodyClose) return null
  return result
}

/** Qué trozo del código reemplazar por el bloque (from === to: solo insertar); null = no insertar. */
export function findCodeTarget(html: string, from: number, to: number): { from: number; to: number } | null {
  const end = findBlockPosition(html, to)
  if (end === null) return null
  // La selección solo se reemplaza si sus dos extremos ya eran sitios válidos: si no, borrarla
  // se llevaría media tabla o medio {{#each}}.
  if (end === to && findBlockPosition(html, from) === from) return { from, to }
  return { from: end, to: end }
}

// ---------- Vista Diseño (sobre el DOM del iframe) ----------

const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre'
const STRUCTURES = 'table, ul, ol'

/**
 * Prepara `range` para insertar un bloque: lo mueve a un sitio seguro (y parte el párrafo).
 * false = no hay sitio seguro; el documento no se toca.
 */
export function makeRoomForBlock(doc: Document, range: Range): boolean {
  const scopes = scopeComments(doc)
  const end = escapeContainers(doc, scopes, range.endContainer, range.endOffset)
  if (!end) return false
  const start = escapeContainers(doc, scopes, range.startContainer, range.startOffset)
  // Igual que en Código: la selección solo se reemplaza si no hubo que moverse y no se lleva
  // por delante un bloque Handlebars.
  const holder = doc.createElement('div')
  holder.append(range.cloneContents())
  if (start && !start.moved && !end.moved && !holder.innerHTML.includes('<!--hb:')) {
    range.deleteContents()
  } else {
    range.setStart(end.point.startContainer, end.point.startOffset)
  }
  range.collapse(true)
  splitTextBlock(doc, range)
  return true
}

type Scopes = { pairs: [open: Comment, close: Comment][]; unclosed: Comment[] }

// En el DOM, {{#each}} y {{/each}} son comentarios: se emparejan en orden de documento.
function scopeComments(doc: Document): Scopes {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  const pairs: Scopes['pairs'] = []
  const unclosed: Comment[] = []
  while (walker.nextNode()) {
    const comment = walker.currentNode as Comment
    const scope = SCOPE_BLOCK.exec(decodeHbComment(comment) ?? '')
    if (!scope) continue
    if (scope[1] === '#') unclosed.push(comment)
    else {
      const opening = unclosed.pop()
      if (opening) pairs.push([opening, comment])
    }
  }
  return { pairs, unclosed }
}

/** Sale de las tablas/listas y de los each que contengan el punto. null = hay un each sin cerrar. */
function escapeContainers(doc: Document, { pairs, unclosed }: Scopes, node: Node, offset: number) {
  const point = doc.createRange()
  point.setStart(node, offset)
  point.collapse(true)
  let moved = false

  for (;;) {
    const structure = outermostStructure(point.startContainer)
    const after =
      structure ??
      pairs.find(([open, close]) => {
        const inside = doc.createRange()
        inside.setStartAfter(open)
        inside.setEndBefore(close)
        return inside.comparePoint(point.startContainer, point.startOffset) === 0
      })?.[1]
    if (!after) break
    point.setStartAfter(after)
    point.collapse(true)
    moved = true
  }

  // comparePoint > 0: el punto está DESPUÉS de esa apertura sin cierre.
  const insideUnclosed = unclosed.some((comment) => {
    const opening = doc.createRange()
    opening.selectNode(comment)
    return opening.comparePoint(point.startContainer, point.startOffset) > 0
  })
  return insideUnclosed ? null : { point, moved }
}

// nodeType y no `instanceof`: el iframe tiene sus propios constructores.
const elementOf = (node: Node) => (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)

function outermostStructure(node: Node): Element | null {
  let found: Element | null = null
  let next = elementOf(node)?.closest(STRUCTURES)
  while (next) {
    found = next
    next = next.parentElement?.closest(STRUCTURES)
  }
  return found
}

function splitTextBlock(doc: Document, range: Range) {
  const textBlock = elementOf(range.startContainer)?.closest(TEXT_BLOCKS)
  if (!textBlock) return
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
}

// Un comentario (<!--hb:...-->) no tiene texto, pero es Handlebars: ese bloque no está vacío.
function isEmptyBlock(el: Element) {
  return !el.textContent?.trim() && !el.querySelector('img, br') && !el.innerHTML.includes('<!--')
}
