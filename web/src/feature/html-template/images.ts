// Imágenes de la plantilla. El PDF se genera SIN RED, así que una imagen por URL no sale:
// la imagen tiene que viajar DENTRO del HTML, como `data:image/...;base64,...`.
//
// Funciones sin React: leer + reducir un archivo, y detectar/reemplazar imágenes externas.

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'

// La API limita el HTML completo (schemas.ts): cada imagen debe ser razonablemente pequeña.
export const MAX_TEMPLATE_CHARS = 3_000_000 // el mismo límite que la API
const MAX_SIDE = 1600 // px: de sobra para el ancho de una hoja Carta
const MAX_DATA_URL = 700_000 // caracteres (~500 KB de imagen)

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
    reader.readAsDataURL(blob)
  })
}

/** Archivo -> data URL. Si es grande, se reduce con un <canvas> antes de incrustarlo. */
export async function fileToDataUrl(file: File): Promise<string> {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) {
    throw new Error('Formato no admitido. Usa PNG, JPG, WebP, GIF o SVG.')
  }
  const original = await readAsDataUrl(file)
  if (original.length <= MAX_DATA_URL) return original // pequeña: byte a byte
  if (file.type === 'image/svg+xml') throw new Error('El SVG es demasiado grande (máx. ~500 KB).')

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('El archivo no es una imagen válida.')
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  // JPG sigue como JPG. El resto puede tener transparencia: PNG y, si no cabe, WebP.
  const types = file.type === 'image/jpeg' ? ['image/jpeg'] : ['image/png', 'image/webp']
  for (const type of types) {
    const out = canvas.toDataURL(type, 0.85)
    if (out.length <= MAX_DATA_URL) return out
  }
  throw new Error('La imagen sigue siendo demasiado grande. Redúcela antes de subirla.')
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Etiqueta <img> lista para insertar en el cursor. */
export function imageTag(dataUrl: string, fileName: string): string {
  const alt = fileName.replace(/\.[^.]+$/, '').replace(/[{}]/g, '') // sin {{ }}: no crear comodines
  return `<img src="${dataUrl}" alt="${escapeAttr(alt)}" style="max-width: 100%">`
}

// `data:` ya va dentro; `#id` es del propio documento; `{{x}}` se decide al rellenar.
const isExternal = (url: string) => url !== '' && !/^(data:|#)/i.test(url) && !url.includes('{{')

const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi

/** Imágenes que la plantilla pide por URL o ruta (en <img> o en CSS): no saldrán en el PDF. */
export function findExternalImages(html: string): string[] {
  // DOMParser crea un documento inerte: no descarga nada ni ejecuta nada.
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const found = new Set<string>()
  doc.querySelectorAll('img[src]').forEach((img) => found.add(img.getAttribute('src')?.trim() ?? ''))
  const css = [
    ...[...doc.querySelectorAll('style')].map((el) => el.textContent ?? ''),
    ...[...doc.querySelectorAll('[style]')].map((el) => el.getAttribute('style') ?? ''),
  ]
  for (const text of css) {
    // Las fuentes (@font-face) también usan url(), pero no son imágenes.
    for (const match of text.replace(/@font-face\s*\{[^}]*\}/gi, '').matchAll(CSS_URL)) found.add(match[2].trim())
  }
  return [...found].filter(isExternal)
}

/** Cambia una URL por la imagen incrustada en todos los sitios del HTML donde aparece. */
export function replaceImageUrl(html: string, url: string, dataUrl: string): string {
  // En el código fuente un "&" puede estar escrito como "&amp;".
  const variants = [...new Set([url, url.replace(/&/g, '&amp;')])]
  return variants.reduce((out, variant) => {
    const literal = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Delimitada: así "logo.png" no reemplaza también parte de "mi-logo.png?v=2".
    const delimited = new RegExp(`(?<=["'(=]\\s*)${literal}(?=\\s*["')>\\s])`, 'g')
    return out.replace(delimited, () => dataUrl)
  }, html)
}
