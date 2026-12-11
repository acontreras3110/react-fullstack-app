// Botón «copiar al portapapeles» con su aviso. Lo usan el contenido extraído y la pestaña «Postman».
//
// 🔑 Copiar es async y puede fallar (permiso denegado, página sin HTTPS): useMutation da
//   isSuccess / isError sin useState propios.
//   El aviso solo vale si lo copiado sigue siendo lo que se ve (`copy.variables === text`):
//   ❌ useEffect(() => copy.reset(), [text])
//   ✅ Derivarlo en el render: si el texto cambia, el «Copiado» viejo desaparece solo.
import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'

type CopyButtonProps = {
  text: string
  label: string
  children?: ReactNode // acciones que van entre el botón y el aviso (p. ej. «Descargar»)
}

export function CopyButton({ text, label, children }: CopyButtonProps) {
  const copy = useMutation({
    // async: si navigator.clipboard no existe, el TypeError también llega como `isError`.
    mutationFn: async (value: string) => navigator.clipboard.writeText(value),
    // Por defecto una mutación se PAUSA sin conexión; el portapapeles no usa la red.
    networkMode: 'always',
  })
  const current = copy.variables === text

  return (
    <>
      <button type="button" onClick={() => copy.mutate(text)} disabled={copy.isPending}>
        {label}
      </button>
      {children}
      <span role="status" className={current && copy.isError ? 'error' : 'muted'}>
        {current && copy.isSuccess && 'Copiado'}
        {current && copy.isError && 'No se pudo copiar: selecciona el texto y usa Ctrl+C.'}
      </span>
    </>
  )
}
