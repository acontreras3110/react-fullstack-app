// Diff de texto entre una página de A y la misma de B. Módulo PURO (sin React ni pdf.js):
// se prueba aparte con cualquier par de strings.
import { diffWordsWithSpace } from 'diff'

export type Segment = { type: 'same' | 'add' | 'del'; text: string }

export type TextDiff = {
  segments: Segment[]
  /** Nº de bloques cambiados (un borrado seguido de un añadido cuenta como 1). */
  changes: number
  /** El diff tardó demasiado: se muestra la página entera como cambiada. */
  gaveUp: boolean
}

// Una página normal se resuelve en milisegundos; el tope evita que una página
// patológica (miles de palabras distintas) congele la pestaña.
const TIMEOUT_MS = 1500

/** Espacios y saltos de línea "de maquetación" -> forma estable para comparar. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFC') // "é" como e + tilde = "é" compuesta
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim()
}

export function diffText(a: string, b: string): TextDiff {
  const oldText = normalizeText(a)
  const newText = normalizeText(b)
  if (oldText === newText) {
    return { segments: oldText ? [{ type: 'same', text: oldText }] : [], changes: 0, gaveUp: false }
  }
  const parts = diffWordsWithSpace(oldText, newText, { timeout: TIMEOUT_MS })
  if (!parts) {
    const segments: Segment[] = []
    if (oldText) segments.push({ type: 'del', text: oldText })
    if (newText) segments.push({ type: 'add', text: newText })
    return { segments, changes: 1, gaveUp: true }
  }
  const segments: Segment[] = parts.map((p) => ({
    type: p.added ? 'add' : p.removed ? 'del' : 'same',
    text: p.value,
  }))
  return { segments, changes: countChanges(segments), gaveUp: false }
}

/** Bloques consecutivos de add/del = una diferencia. Un cambio solo de espacios no cuenta. */
export function countChanges(segments: Segment[]): number {
  let changes = 0
  let inside = false
  let real = false
  for (const s of segments) {
    if (s.type === 'same') {
      if (inside && real) changes++
      inside = false
      real = false
    } else {
      inside = true
      if (s.text.trim() !== '') real = true
    }
  }
  if (inside && real) changes++
  return changes
}

/** Lado A = igual + borrado; lado B = igual + añadido (para «Lado a lado»). */
export function sideSegments(segments: Segment[], side: 'a' | 'b'): Segment[] {
  const skip = side === 'a' ? 'add' : 'del'
  return segments.filter((s) => s.type !== skip)
}
