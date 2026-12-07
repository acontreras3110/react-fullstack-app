// Salto de página (funciones sobre el DOM del iframe, sin React).
//
// El bloque lleva su propio <style>, así se ve igual en Diseño y en las vistas previas:
//   - `break-after: page`: en el PDF, lo siguiente empieza en una hoja nueva.
//   - `@media screen`: en pantalla (que no pagina) se dibuja como la separación entre dos hojas.
//   - `box-decoration-break: clone`: la hoja nueva conserva el margen (padding) de `.page`.

const PAGE_BREAK = `<style>
  [data-page-break] { break-after: page; }
  .page { -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  @media screen {
    [data-page-break] { display: flex; align-items: center; justify-content: center; height: 36px; margin: 32px 0;
      background: #c3c9d6; box-shadow: 0 0 0 100vmax #c3c9d6; clip-path: inset(0 -100vmax); cursor: pointer; }
    [data-page-break]::after { content: "Salto de página"; font: 12px system-ui, sans-serif; color: #333; }
  }
</style>`

// Se parten por el cursor; el resto (tablas, listas...) queda entero y el salto va detrás.
const SPLITTABLE = /^(P|H[1-6])$/
const CONTAINERS = /^(BODY|DIV|SECTION|ARTICLE|MAIN)$/

/** Inserta el salto donde está el cursor (o al final) y deja el cursor en la hoja nueva. */
export function insertPageBreak(doc: Document) {
  const selection = doc.getSelection()
  let range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
  if (!range || !doc.body.contains(range.commonAncestorContainer)) {
    range = doc.createRange()
    const footer = doc.querySelector('body > [data-pdf-footer]')
    if (footer) range.setStartBefore(footer)
    else range.setStart(doc.body, doc.body.childNodes.length)
  }
  range.collapse(true)

  const mark = doc.createElement('div')
  mark.setAttribute('data-page-break', '')
  mark.setAttribute('contenteditable', 'false')
  mark.innerHTML = PAGE_BREAK

  // El bloque donde está el cursor: el antepasado que cuelga directamente de un contenedor.
  let block: Node = range.startContainer
  while (block !== doc.body && block.parentNode && !CONTAINERS.test(block.parentNode.nodeName)) {
    block = block.parentNode
  }

  if (block.nodeType !== Node.ELEMENT_NODE || CONTAINERS.test(block.nodeName)) {
    range.insertNode(mark) // el cursor ya estaba entre bloques
  } else if (SPLITTABLE.test(block.nodeName)) {
    const rest = doc.createRange()
    rest.setStart(range.startContainer, range.startOffset)
    rest.setEndAfter(block)
    const tail = rest.extractContents() // copia del párrafo con lo que había tras el cursor
    ;(block as Element).after(mark, tail)
  } else {
    ;(block as Element).after(mark)
  }

  // Siempre debe haber dónde escribir en la hoja nueva.
  let next = mark.nextElementSibling
  if (!next || !SPLITTABLE.test(next.nodeName)) {
    next = doc.createElement('p')
    mark.after(next)
  }
  if (!next.textContent && !next.querySelector('br, img')) next.append(doc.createElement('br'))
  selection?.removeAllRanges()
  const cursor = doc.createRange()
  cursor.setStart(next, 0)
  selection?.addRange(cursor)
  mark.scrollIntoView({ block: 'center' })
}
