// Tema claro / oscuro de la INTERFAZ (la hoja del documento sigue siendo blanca, como el PDF).
//
// La fuente de verdad vive fuera de React: `<html data-theme="...">` (lo lee el CSS) y
// localStorage (para recordarlo). `useSyncExternalStore` suscribe a quien lo necesite en JS
// (el botón y CodeMirror) sin pasar props por toda la app.
import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'tema'
const listeners = new Set<() => void>()

// localStorage puede fallar (modo privado, bloqueado): el tema funciona igual, sin recordarse.
function stored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

// Sin elección previa: el tema claro.
let theme: Theme = stored() ?? 'light'
document.documentElement.dataset.theme = theme // antes del primer render: sin parpadeo

export function setTheme(next: Theme) {
  theme = next
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // sin almacenamiento: solo dura hasta recargar
  }
  listeners.forEach((notify) => notify())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useTheme = () => useSyncExternalStore(subscribe, () => theme)
