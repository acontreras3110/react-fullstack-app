// Los tres formatos del contenido extraído: rótulo de la pestaña y archivo que se descarga.
// Archivo aparte (no en el componente): constantes + componentes juntos rompen el Fast Refresh.
import type { PdfFormat } from '../templates/api'

export const blobOf = (type: string) => (content: string) => new Blob([content], { type: `${type};charset=utf-8` })

export type ExtractFormat = {
  id: PdfFormat
  label: string
  extension: string
  toBlob: (content: string) => Blob // estable: se crea una vez, al cargar el módulo
}

export const EXTRACT_FORMATS: ExtractFormat[] = [
  { id: 'markdown', label: 'Markdown', extension: 'md', toBlob: blobOf('text/markdown') },
  { id: 'text', label: 'Texto', extension: 'txt', toBlob: blobOf('text/plain') },
  { id: 'json', label: 'JSON', extension: 'json', toBlob: blobOf('application/json') },
]
