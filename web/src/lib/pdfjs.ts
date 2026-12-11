// Carga única de pdf.js con la configuración común (comparar PDF e importar PDF).
// Todo local: worker empaquetado por Vite y recursos (fuentes, CMaps, ICC, wasm) servidos por
// nuestro propio origen (ver `pdfjsAssets` en vite.config.ts). Sin CDN.
export type Pdfjs = typeof import('pdfjs-dist')

export async function loadPdfjs(): Promise<Pdfjs> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  return pdfjs
}

// URL ABSOLUTA con barra final: el worker las resuelve desde su propio origen/ruta.
const assets = new URL(`${import.meta.env.BASE_URL}pdfjs/`, location.origin).href

/** Opciones de getDocument (salvo `data`). */
export const PDF_OPTIONS = {
  wasmUrl: `${assets}wasm/`,
  cMapUrl: `${assets}cmaps/`,
  cMapPacked: true,
  iccUrl: `${assets}iccs/`,
  standardFontDataUrl: `${assets}standard_fonts/`,
  // Bomba de imagen: una imagen incrustada de más de 16 M píxeles se ignora en vez de agotar la memoria.
  maxImageSize: 4096 * 4096,
}
