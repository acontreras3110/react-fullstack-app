// Vista DISEÑO: el documento real (iframe) se vuelve EDITABLE.
//
// 🔑 Igual que TipTap en el paso 2, es un editor NO CONTROLADO:
//   - Carga el HTML una vez (srcDoc). El navegador gestiona cursor, selección y deshacer.
//   - Cada cambio (evento `input`) se serializa y se AVISA al padre con onChange(html).
//   - ❌ Si recargáramos el iframe con cada cambio que nosotros mismos emitimos, el cursor
//     saltaría al inicio en cada tecla. Por eso recordamos lo último emitido
//     (`lastEmittedRef`) y SOLO recargamos ante cambios EXTERNOS (código, panel, importar).
//
// 🔑 El aviso al padre va con debounce, así que hay una ventana con texto "solo en el iframe":
//   - flush(): emitirlo YA (antes de un cambio externo, al guardar, al perder el foco, al desmontar).
//   - Iframe "viejo" (llegó un cambio externo y aún no recargó): no se edita ni se serializa.
//
// Edición: `body.contentEditable = 'true'` + document.execCommand (negrita, alinear,
// insertar HTML...). execCommand está "deprecated" pero sigue siendo la única API que
// integra los cambios con el deshacer nativo (Ctrl+Z) del navegador.
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { isBlockSnippet, makeRoomForBlock, UNSAFE_INSERT } from './blockInsert'
import {
  blockLabel,
  decodeHbComment,
  fromDesignDocument,
  isFullDocument,
  protectHandlebars,
  toDesignHtml,
} from './designDoc'
import { alignImage, moveImage, type Align } from './imagePosition'
import { insertPageBreak } from './pageBreak'
import { contentHeight, PAGE_SIZES, readPageSize } from './pageSize'

// Lo que el padre puede pedirle a este componente (vía ref).
export type DesignEditorHandle = {
  insert: (snippet: string) => string | null // en el cursor; devuelve por qué NO se insertó
  flush: () => string | null // emite YA lo pendiente (onChange) y lo devuelve; null = nada
  replace: (html: string) => void // documento NUEVO: descarta lo pendiente y recarga
}

type DesignEditorProps = {
  html: string
  onChange: (html: string) => void
  onPendingChange?: (pending: boolean) => void // hay texto escrito que aún no se ha emitido
  ref?: Ref<DesignEditorHandle> // React 19: `ref` es un prop normal (sin forwardRef)
  onFocus?: () => void
}

// Estilos SOLO de la vista Diseño (se quitan al serializar: data-design-ui).
const DESIGN_CSS = `<style data-design-ui>
  .__hb-chip { background: #ffe58a; color: #5a4300; border-radius: 3px; padding: 0 3px;
               outline: 1px dashed #c9a400; cursor: default; font: inherit; white-space: nowrap; }
  .__hb-block { display: inline-block; font: 10px/1.5 system-ui, sans-serif; background: #6b8afd;
                color: #fff; padding: 0 5px; border-radius: 3px; margin: 1px 2px; user-select: none;
                cursor: default; }
  [data-design-mark] > td, [data-design-mark] > th { outline: 1px dashed #6b8afd; outline-offset: -1px; }
  [no-print-layout] { display: none !important; }
  body[contenteditable] { outline: none; caret-color: #d0021b; }
  [data-pdf-header], [data-pdf-footer] { outline: 1px dashed #c9a400; outline-offset: -1px; min-height: 1.5em; }
  [data-pdf-header]::before, [data-pdf-footer]::before { float: left; font: 10px/1.5 system-ui, sans-serif;
    background: #c9a400; color: #fff; padding: 0 5px; border-radius: 3px; }
  [data-pdf-header]::before { content: "Encabezado"; }
  [data-pdf-footer]::before { content: "Pie de página"; }
  img { cursor: pointer; }
  img[data-design-selected] { outline: 3px solid #6b8afd; outline-offset: 1px; }
</style>`

const TABLE_PARENTS = new Set(['TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR', 'COLGROUP'])
const ZOOM_OPTIONS = [0.5, 0.75, 1, 1.25]

type Format = { bold: boolean; italic: boolean; underline: boolean }

export function DesignEditor({ html, onChange, onPendingChange, ref, onFocus }: DesignEditorProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  // HTML cargado en el iframe. `version` es la key: cada recarga crea un iframe nuevo.
  // ❌ Solo el string: si el cambio externo volvía al HTML cargado al principio, no recargaba.
  const [loaded, setLoaded] = useState({ html, version: 0 })
  // Último HTML que representa el iframe: el cargado o el que emitimos nosotros.
  const lastEmittedRef = useRef(html)
  const htmlRef = useRef(html) // último HTML del padre
  const readyRef = useRef(false) // ¿ya cargó el iframe actual?
  const fullDocumentRef = useRef(isFullDocument(html)) // del documento que hay en el iframe
  const syncTimerRef = useRef<number | undefined>(undefined) // definido = sincronización pendiente
  const queuedRef = useRef<string[]>([]) // inserciones pedidas con el iframe viejo
  const [zoom, setZoom] = useState(0.75)
  const [height, setHeight] = useState(1056)
  const [format, setFormat] = useState<Format>({ bold: false, italic: false, underline: false })

  // Imagen elegida con un clic. El nodo (del iframe) va en una ref; el estado guarda solo lo
  // que se PINTA en la barra: su ancho en % (null = no hay imagen elegida).
  const imageRef = useRef<HTMLImageElement | null>(null)
  const [imageWidth, setImageWidth] = useState<number | null>(null)

  // "Latest ref": los listeners del iframe se registran UNA vez por carga; si leyeran
  // `onChange` directamente, usarían la versión de ese render (stale closure). Con una
  // ref siempre llaman a la última. Se actualiza en un efecto (no durante el render).
  const onChangeRef = useRef(onChange)
  const onFocusRef = useRef(onFocus)
  const onPendingRef = useRef(onPendingChange)
  useEffect(() => {
    onChangeRef.current = onChange
    onFocusRef.current = onFocus
    onPendingRef.current = onPendingChange
  })

  // El iframe muestra algo que ya no es lo del padre (o aún está cargando).
  const isStale = () => !readyRef.current || htmlRef.current !== lastEmittedRef.current

  // Recargar el iframe con `next` (iframe nuevo).
  function reload(next: string) {
    lastEmittedRef.current = htmlRef.current = next
    readyRef.current = false
    setLoaded((l) => ({ html: next, version: l.version + 1 }))
  }

  // Cambios EXTERNOS (código, panel): recargar, pero con un pequeño retardo para no
  // recargar 100 KB en cada tecla escrita en el editor de código.
  // ❌ Dejar editable el iframe viejo durante esos 400 ms: lo tecleado ahí pisaba el cambio.
  // ✅ Se bloquea hasta recargar. useLayoutEffect: antes de que pueda llegar otra tecla.
  useLayoutEffect(() => {
    htmlRef.current = html
    const stale = html !== lastEmittedRef.current
    const body = readyRef.current ? getDoc()?.body : null
    if (body) body.contentEditable = String(!stale)
    if (!stale) return
    cancelSync()
    const timer = setTimeout(() => reload(html), 400)
    return () => clearTimeout(timer) // si llega otra tecla antes, se cancela
  }, [html])

  // Al desmontar (cambiar de vista) se emite lo pendiente.
  // ❌ useEffect: su cleanup corre cuando el iframe ya no existe.
  // ✅ useLayoutEffect: su cleanup corre antes de quitarlo del DOM.
  useLayoutEffect(
    () => () => {
      flush()
    },
    [],
  )

  const paper = PAGE_SIZES[readPageSize(html)] // DERIVADO: ancho y alto mínimo de la hoja
  const srcDoc = useMemo(() => {
    const design = toDesignHtml(loaded.html)
    return design.includes('</head>') ? design.replace('</head>', `${DESIGN_CSS}</head>`) : DESIGN_CSS + design
  }, [loaded.html])

  function getDoc() {
    return iframeRef.current?.contentDocument ?? null
  }

  function cancelSync() {
    if (syncTimerRef.current === undefined) return
    clearTimeout(syncTimerRef.current)
    syncTimerRef.current = undefined
    onPendingRef.current?.(false)
  }

  // Documento editado -> plantilla -> padre. Si no hay nada pendiente, no emite nada.
  // Solo lee refs: da igual de qué render sea la función que llaman los listeners.
  function flush(): string | null {
    if (syncTimerRef.current === undefined) return null
    cancelSync()
    const doc = getDoc()
    if (!doc?.body) return null
    const out = fromDesignDocument(doc, fullDocumentRef.current)
    lastEmittedRef.current = htmlRef.current = out
    onChangeRef.current(out)
    return out
  }

  // Con "debounce": serializar 100 KB en cada tecla sería caro; esperamos 300 ms de pausa.
  function scheduleSync() {
    if (isStale()) return
    clearTimeout(syncTimerRef.current)
    syncTimerRef.current = window.setTimeout(flush, 300)
    onPendingRef.current?.(true) // "sin guardar" desde la primera tecla, no 300 ms después
  }

  function updateFormat() {
    const doc = getDoc()
    if (!doc) return
    setFormat({
      bold: doc.queryCommandState('bold'),
      italic: doc.queryCommandState('italic'),
      underline: doc.queryCommandState('underline'),
    })
  }

  const fitHeight = (doc: Document) => setHeight(Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight))

  function selectImage(img: HTMLImageElement | null) {
    imageRef.current?.removeAttribute('data-design-selected')
    imageRef.current = img
    img?.setAttribute('data-design-selected', '')
    setImageWidth(img ? widthPercent(img) : null)
  }

  function resizeImage(percent: number) {
    const img = imageRef.current
    if (!img?.isConnected || isStale()) return selectImage(null)
    img.style.width = `${percent}%`
    img.style.height = 'auto' // mantiene la proporción
    img.removeAttribute('height')
    setImageWidth(percent)
    fitHeight(img.ownerDocument)
    scheduleSync() // cambiar un estilo no dispara `input`
  }

  // Alinear o mover: cambia el DOM del iframe (no el estado de React) y se avisa al padre.
  function placeImage(change: Align | -1 | 1) {
    const img = imageRef.current
    if (!img?.isConnected || isStale()) return selectImage(null)
    if (typeof change === 'string') alignImage(img, change)
    else moveImage(img, change)
    img.scrollIntoView({ block: 'nearest' })
    fitHeight(img.ownerDocument)
    scheduleSync()
  }

  function removeImage() {
    const img = imageRef.current
    selectImage(null)
    img?.remove()
    scheduleSync()
  }

  function addPageBreak() {
    const doc = getDoc()
    if (!doc || isStale()) return
    iframeRef.current?.contentWindow?.focus()
    insertPageBreak(doc)
    fitHeight(doc)
    scheduleSync() // cambiar el DOM a mano no dispara `input`
  }

  // Se ejecuta cada vez que el iframe termina de cargar (srcDoc nuevo).
  function handleLoad() {
    const doc = getDoc()
    if (!doc?.body) return
    decorateBlocks(doc)
    readyRef.current = true
    fullDocumentRef.current = isFullDocument(loaded.html)
    // Si el padre cambió mientras cargaba, este documento ya nace viejo.
    doc.body.contentEditable = String(!isStale())
    doc.body.spellcheck = false
    // El foco sale del iframe (pestaña, panel, Guardar, otro editor): emitir ya.
    doc.defaultView?.addEventListener('blur', () => flush())
    doc.addEventListener('input', scheduleSync)
    doc.addEventListener('beforeinput', keepContainers)
    selectImage(null) // documento nuevo: la imagen elegida ya no existe
    // nodeName y no `instanceof`: el iframe tiene sus propios constructores.
    doc.addEventListener('click', (e) => {
      const target = e.target as Element
      selectImage(target.nodeName === 'IMG' ? (target as HTMLImageElement) : null)
      const pageBreak = target.closest('[data-page-break]')
      if (pageBreak && !isStale() && window.confirm('¿Quitar este salto de página?')) {
        pageBreak.remove()
        fitHeight(doc)
        scheduleSync()
      }
    })
    // Borrada con el teclado: ocultar la barra.
    doc.addEventListener('input', () => {
      if (imageRef.current && !imageRef.current.isConnected) selectImage(null)
    })
    doc.addEventListener('selectionchange', updateFormat)
    doc.addEventListener('focusin', () => onFocusRef.current?.())
    setHeight(contentHeight(iframeRef.current!))
    if (!isStale()) queuedRef.current.splice(0).forEach(insertNow)
  }

  function exec(command: string, value?: string) {
    const doc = getDoc()
    if (!doc || isStale()) return
    iframeRef.current?.contentWindow?.focus() // recupera la selección que había en el iframe
    doc.execCommand(command, false, value)
    updateFormat()
    scheduleSync() // execCommand dispara `input` en la mayoría de casos; por si acaso
  }

  function insertNow(snippet: string): string | null {
    // ❌ execCommand('insertHTML'): Chrome saca el chip FUERA del párrafo si el cursor
    //    está al final de un bloque (comprobado). ✅ Range API: inserción exacta.
    //    Contra: esa inserción no entra en el Ctrl+Z nativo (el chip se borra con Retroceso).
    const doc = getDoc()
    const win = iframeRef.current?.contentWindow
    if (!doc || !win) return null
    win.focus() // recupera la selección que había en el iframe
    const selection = doc.getSelection()
    let range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    if (!range || !doc.body.contains(range.commonAncestorContainer)) {
      // Sin cursor en el documento: insertar al final.
      range = doc.createRange()
      range.selectNodeContents(doc.body)
      range.collapse(false)
      const footer = doc.querySelector('body > [data-pdf-footer]')
      if (footer) {
        range.setStartBefore(footer) // "al final" es antes del pie de página
        range.collapse(true)
      }
    }
    // Misma conversión que al cargar: {{a}} -> chip; {{#each}} -> comentarios + chips.
    const template = doc.createElement('template')
    template.innerHTML = protectHandlebars(snippet)
    const lastNode = template.content.lastChild
    // Una tabla no cabe dentro de un <p>, de otra tabla ni de un {{#each}}: se busca dónde.
    if (!isBlockSnippet(snippet)) range.deleteContents() // si había texto seleccionado, el comodín lo reemplaza
    else if (!makeRoomForBlock(doc, range)) return UNSAFE_INSERT
    // Una imagen cambia el alto del documento cuando termina de decodificarse: ajustar el iframe.
    template.content.querySelectorAll('img').forEach((img) =>
      img.addEventListener('load', () => setHeight(Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight)), {
        once: true,
      }),
    )
    range.insertNode(template.content)
    if (lastNode) {
      range.setStartAfter(lastNode) // cursor justo detrás de lo insertado
      range.collapse(true)
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    decorateBlocks(doc) // etiquetas para bloques nuevos ({{#each}} insertado)
    scheduleSync()
    return null
  }

  // API imperativa para el padre.
  useImperativeHandle(ref, () => ({
    insert(snippet: string) {
      // Con el iframe viejo se encola: se inserta al terminar de recargar.
      if (!isStale()) return insertNow(snippet)
      // Un bloque puede ser rechazado y quien llama necesita saberlo ahora: no se encola.
      if (isBlockSnippet(snippet)) return 'La vista Diseño se está actualizando: vuelve a insertar en un momento.'
      queuedRef.current.push(snippet)
      return null
    },
    flush,
    replace(next: string) {
      cancelSync() // lo pendiente era del documento anterior: no debe pisar al nuevo
      queuedRef.current = []
      reload(next)
    },
  }))

  return (
    <div className="preview design-editor">
      <div className="preview-toolbar design-toolbar">
        <div className="design-format" role="toolbar" aria-label="Formato">
          <FormatButton label="Deshacer" text="↶" onClick={() => exec('undo')} />
          <FormatButton label="Rehacer" text="↷" onClick={() => exec('redo')} />
          <span className="toolbar-sep" />
          <FormatButton label="Negrita" text="B" active={format.bold} onClick={() => exec('bold')} />
          <FormatButton label="Cursiva" text="I" active={format.italic} onClick={() => exec('italic')} />
          <FormatButton label="Subrayado" text="U" active={format.underline} onClick={() => exec('underline')} />
          <span className="toolbar-sep" />
          <FormatButton label="Alinear a la izquierda" text="⯇" onClick={() => exec('justifyLeft')} />
          <FormatButton label="Centrar" text="≡" onClick={() => exec('justifyCenter')} />
          <FormatButton label="Alinear a la derecha" text="⯈" onClick={() => exec('justifyRight')} />
          <FormatButton label="Justificar" text="☰" onClick={() => exec('justifyFull')} />
          <span className="toolbar-sep" />
          <FormatButton label="Insertar salto de página" text="⤓ Salto de página" onClick={addPageBreak} />
        </div>
        <label>
          Zoom{' '}
          <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
            {ZOOM_OPTIONS.map((z) => (
              <option key={z} value={z}>
                {Math.round(z * 100)}%
              </option>
            ))}
          </select>
        </label>
      </div>

      {imageWidth !== null && (
        <div className="image-size" role="toolbar" aria-label="Tamaño de la imagen">
          <label>
            Ancho de la imagen
            <input type="range" min={5} max={100} value={imageWidth} onChange={(e) => resizeImage(Number(e.target.value))} />
          </label>
          <output>{imageWidth}%</output>
          {[25, 50, 75, 100].map((p) => (
            <button key={p} type="button" onClick={() => resizeImage(p)}>
              {p}%
            </button>
          ))}
          <span className="toolbar-sep" />
          <button type="button" onClick={() => placeImage('left')}>Izquierda</button>
          <button type="button" onClick={() => placeImage('center')}>Centro</button>
          <button type="button" onClick={() => placeImage('right')}>Derecha</button>
          <button type="button" onClick={() => placeImage(-1)}>↑ Subir</button>
          <button type="button" onClick={() => placeImage(1)}>↓ Bajar</button>
          <span className="toolbar-sep" />
          <button type="button" onClick={removeImage}>
            Quitar imagen
          </button>
        </div>
      )}

      <div className="preview-desk">
        <div className="preview-sheet" style={{ zoom, width: paper.width }}>
          {/* Sin "allow-scripts": los <script> de la plantilla no corren. allow-same-origin:
              necesario para que NOSOTROS (el padre) podamos editar y leer su documento. */}
          <iframe
            key={loaded.version}
            ref={iframeRef}
            title="Documento editable"
            sandbox="allow-same-origin"
            srcDoc={srcDoc}
            onLoad={handleLoad}
            style={{ height, minHeight: paper.height }}
          />
        </div>
      </div>
    </div>
  )
}

// Bloques de TEXTO: ahí Enter puede partir el elemento sin riesgo.
const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, pre'

// ❌ Con texto suelto dentro de <div class="page"> (o del encabezado/pie), el Enter nativo parte
//    ESE contenedor: aparece otra hoja entera (o un segundo encabezado).
// ✅ Fuera de un bloque de texto, Enter solo baja de línea (<br>).
function keepContainers(e: Event) {
  if ((e as InputEvent).inputType !== 'insertParagraph') return
  const doc = (e.target as Node).ownerDocument!
  const node = doc.getSelection()?.anchorNode
  // nodeType y no `instanceof`: el iframe tiene sus propios constructores.
  const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement
  if (element?.closest(TEXT_BLOCKS)) return
  e.preventDefault()
  doc.execCommand('insertLineBreak') // entra en el Ctrl+Z y dispara `input`
}

/** Ancho actual de la imagen respecto al bloque que la contiene (1-100). */
function widthPercent(img: HTMLImageElement) {
  let box = img.parentElement
  while (box && box.clientWidth === 0) box = box.parentElement // un <span> en línea mide 0
  if (!box) return 100
  const style = img.ownerDocument.defaultView!.getComputedStyle(box)
  const available = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  return Math.min(100, Math.max(5, Math.round((img.offsetWidth / available) * 100)))
}

// Marca visualmente los bloques Handlebars (que en el DOM son comentarios invisibles).
// Todo lo añadido lleva data-design-ui / data-design-mark y se quita al serializar.
function decorateBlocks(doc: Document) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  const comments: Comment[] = []
  while (walker.nextNode()) comments.push(walker.currentNode as Comment)

  for (const comment of comments) {
    const mustache = decodeHbComment(comment)
    if (!mustache) continue
    // Idempotente: si ya tiene etiqueta (se llamó antes), no duplicarla.
    // (nodeType y no `instanceof Element`: el iframe tiene sus PROPIOS constructores,
    //  así que instanceof con el Element de la app daría siempre false.)
    const prev = comment.previousSibling
    if (prev?.nodeType === Node.ELEMENT_NODE && (prev as Element).hasAttribute('data-design-ui')) continue
    const parent = comment.parentElement
    if (parent && TABLE_PARENTS.has(parent.tagName)) {
      // Dentro de una tabla no puede ir un <span>: marcamos la fila siguiente.
      const next = comment.nextElementSibling
      if (next && !mustache.startsWith('{{/')) next.setAttribute('data-design-mark', blockLabel(mustache))
      continue
    }
    const label = doc.createElement('span')
    label.className = '__hb-block'
    label.contentEditable = 'false'
    label.setAttribute('data-design-ui', '')
    label.title = mustache
    label.textContent = blockLabel(mustache)
    comment.before(label)
  }
}

type FormatButtonProps = { label: string; text: string; onClick: () => void; active?: boolean }

function FormatButton({ label, text, onClick, active = false }: FormatButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      // mousedown + preventDefault: el clic NO quita el foco/selección del iframe.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {text}
    </button>
  )
}
