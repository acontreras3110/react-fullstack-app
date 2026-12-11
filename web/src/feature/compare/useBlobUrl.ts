// Blob -> URL "blob:..." para un <img>. Mismo patrón que fill/useObjectUrl.ts (que recibe un
// string): aquí la fuente ya es un Blob. El cleanup REVOCA la URL: sin él, el navegador
// guarda cada imagen en memoria hasta cerrar la pestaña.
import { useEffect, useState } from 'react'

export function useBlobUrl(blob: Blob): string | null {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob)
    // Recurso externo que nace y muere con el efecto (ver useObjectUrl).
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])

  return url
}
