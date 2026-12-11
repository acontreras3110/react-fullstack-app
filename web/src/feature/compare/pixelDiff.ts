// Comparación de píxeles entre dos páginas ya dibujadas (RGBA). Módulo PURO: no toca canvas
// ni pdf.js, solo arrays; se prueba aparte.
import pixelmatch from 'pixelmatch'

export type Raster = { data: Uint8ClampedArray; width: number; height: number }

export type PixelDiff = {
  /** Imagen de diferencias: lo igual atenuado, lo distinto en rojo. */
  diff: Raster
  /** Versiones de A y B sobre el lienzo común (mismo tamaño). */
  a: Raster
  b: Raster
  changedPixels: number
  /** 0..100 sobre el total de píxeles del lienzo común. */
  percent: number
  sizeDiffers: boolean
}

/** Copia `src` en la esquina superior izquierda de un lienzo blanco de width x height. */
export function padToCanvas(src: Raster, width: number, height: number): Raster {
  if (src.width === width && src.height === height) return src
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let y = 0; y < src.height; y++) {
    const from = y * src.width * 4
    data.set(src.data.subarray(from, from + src.width * 4), y * width * 4)
  }
  return { data, width, height }
}

/** Página en blanco (cuando un PDF tiene menos páginas que el otro). */
export function blankRaster(width: number, height: number): Raster {
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height }
}

export function diffRasters(a: Raster, b: Raster): PixelDiff {
  const width = Math.max(a.width, b.width)
  const height = Math.max(a.height, b.height)
  const pa = padToCanvas(a, width, height)
  const pb = padToCanvas(b, width, height)
  const out = new Uint8ClampedArray(width * height * 4)
  const changedPixels = pixelmatch(pa.data, pb.data, out, width, height, {
    threshold: 0.1,
    alpha: 0.25,
    diffColor: [255, 0, 0],
    aaColor: [255, 200, 0],
  })
  return {
    diff: { data: out, width, height },
    a: pa,
    b: pb,
    changedPixels,
    percent: width * height === 0 ? 0 : (changedPixels / (width * height)) * 100,
    sizeDiffers: a.width !== b.width || a.height !== b.height,
  }
}
