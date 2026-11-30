// DEBOUNCE de un valor: devuelve el último `value` que lleva `delayMs` sin cambiar.
//
//   value     a  ab  abc ............ abcd ..........
//   debounced a .................abc ............abcd
//
// ❌ Pedir la vista previa en cada tecla: "Ana Pérez" = 9 peticiones, 8 inútiles.
// ✅ Esperar a una pausa: 1 petición.
// (Java/Python: es el `debounce` de siempre; aquí el temporizador vive en un efecto.)
import { useEffect, useState } from 'react'

export function useDebouncedValue<T>(value: T, delayMs = 400): T {
  const [debounced, setDebounced] = useState(value) // 1er render: sin esperar

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    // 🔑 El CLEANUP es el debounce: si `value` cambia antes de `delayMs`, React limpia el
    //    efecto anterior (cancela su temporizador) y arranca otro.
    return () => clearTimeout(timer)
  }, [value, delayMs])

  // ⚠️ El efecto compara `value` por identidad (Object.is). Con un objeto nuevo en cada
  //    render el temporizador se reiniciaría siempre: pasar un string/número o algo estable.
  return debounced
}
