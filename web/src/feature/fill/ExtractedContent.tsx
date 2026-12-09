// Un formato del contenido extraído del PDF: texto plano + «Copiar» y «Descargar».
//
// 🔒 El contenido sale de lo que escribió el usuario: se pinta como TEXTO.
//   ❌ dangerouslySetInnerHTML (o convertir el Markdown a HTML): un `<img onerror=…>` se ejecutaría.
//   ✅ {content} dentro de <pre>: React lo escapa.
//
// 🔑 «Copiar» es async y puede fallar (permiso denegado, página sin HTTPS): useMutation da
//   isSuccess / isError sin useState propios. Su estado MUERE con el componente: al regenerar,
//   el padre pasa por «Generando PDF…», esto se desmonta y no queda un «Copiado» viejo.
import { useMutation } from '@tanstack/react-query'
import type { ExtractFormat } from './extractFormats'
import { useObjectUrl } from './useObjectUrl'

type ExtractedContentProps = {
  format: ExtractFormat
  content: string | undefined // undefined = la extracción falló; '' = el PDF no tiene texto
  pdfName: string
}

export function ExtractedContent({ format, content, pdfName }: ExtractedContentProps) {
  if (content === undefined) {
    return <p className="muted">No hay contenido en {format.label} para este PDF.</p>
  }
  if (content === '') return <p className="muted">El PDF no tiene texto que extraer.</p>

  const filename = `${pdfName.replace(/\.pdf$/i, '')}.${format.extension}`
  return <ContentView format={format} content={content} filename={filename} />
}

// Componente aparte: los hooks no pueden ir después de los `return` de arriba.
function ContentView({ format, content, filename }: { format: ExtractFormat; content: string; filename: string }) {
  const url = useObjectUrl(content, format.toBlob)
  const copy = useMutation({
    // async: si navigator.clipboard no existe, el TypeError también llega como `isError`.
    mutationFn: async (text: string) => navigator.clipboard.writeText(text),
    // Por defecto una mutación se PAUSA sin conexión; el portapapeles no usa la red.
    networkMode: 'always',
  })

  return (
    <div className="extracted">
      <div className="extracted-actions">
        <button type="button" onClick={() => copy.mutate(content)} disabled={copy.isPending}>
          Copiar
        </button>
        {url && (
          <a href={url} download={filename} className="download">
            ⬇ Descargar {filename}
          </a>
        )}
        <span role="status" className={copy.isError ? 'error' : 'muted'}>
          {copy.isSuccess && 'Copiado'}
          {copy.isError && 'No se pudo copiar: selecciona el texto y usa Ctrl+C.'}
        </span>
      </div>
      {/* tabIndex: permite hacer scroll con el teclado. */}
      <pre className={format.id === 'markdown' ? 'wrap' : undefined} tabIndex={0}>
        {content}
      </pre>
    </div>
  )
}
