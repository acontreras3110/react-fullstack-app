// Logger pequeño de consola, con el MISMO formato que la API:
//   2026-11-30T14:32:05.123Z [ERROR][api.apiFetch][req=a1b2c3] Petición fallida method=GET path=/api/templates status=500
//
// ❌ console.log('error', err, body) repartido por los componentes: formato distinto en cada sitio
//    y es fácil volcar datos del usuario (el cuerpo lleva los valores del formulario).
// ✅ Un solo módulo y solo campos simples (método, ruta, estado, ms): nunca cuerpos ni mensajes
//    del servidor, que pueden citar etiquetas o trozos de la plantilla.
//
// 🔑 No es un hook ni estado: registrar no afecta a lo que se pinta, así que vive fuera de React.
type Level = 'info' | 'warn' | 'error'
// ❌ unknown/object: se acabaría pasando `data` o la respuesta entera.
// ✅ El tipo solo admite primitivos: TypeScript impide volcar un objeto.
type Fields = Record<string, string | number | undefined>

function emit(level: Level, fn: string, message: string, fields: Fields, requestId?: string) {
  const pairs = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    // Sin espacios ni saltos de línea en los valores (y cortados): una línea por evento.
    .map(([key, value]) => ` ${key}=${String(value).replace(/\s+/g, '_').slice(0, 200)}`)
    .join('')
  const req = requestId ? `[req=${requestId}]` : ''
  console[level](`${new Date().toISOString()} [${level.toUpperCase()}][${fn}]${req} ${message}${pairs}`)
}

export const log = {
  info: (fn: string, message: string, fields: Fields = {}, requestId?: string) =>
    emit('info', fn, message, fields, requestId),
  warn: (fn: string, message: string, fields: Fields = {}, requestId?: string) =>
    emit('warn', fn, message, fields, requestId),
  error: (fn: string, message: string, fields: Fields = {}, requestId?: string) =>
    emit('error', fn, message, fields, requestId),
}
