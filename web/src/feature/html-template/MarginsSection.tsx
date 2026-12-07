// Tarjeta «Márgenes de la hoja». Componente CONTROLADO y sin estado propio: pinta los márgenes
// que hay en el HTML y avisa de cada cambio.
import { DEFAULT_MARGINS, type Margins } from './margins'

const SIDES: [keyof Margins, string][] = [['top', 'Arriba'], ['bottom', 'Abajo'], ['left', 'Izquierda'], ['right', 'Derecha']]

type MarginsSectionProps = {
  margins: Margins | null // null = la plantilla usa sus propios estilos
  onChange: (next: Margins | null) => void
}

export function MarginsSection({ margins, onChange }: MarginsSectionProps) {
  return (
    <details className="panel-card">
      <summary>📐 Márgenes de la hoja</summary>
      <div className="variable-form">
        {!margins ? (
          <>
            <p className="muted">Se usan los del propio documento.</p>
            <button type="button" onClick={() => onChange(DEFAULT_MARGINS)}>
              Ajustar márgenes
            </button>
          </>
        ) : (
          <>
            {SIDES.map(([side, label]) => (
              <label key={side}>
                {label}: {margins[side]} cm
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.1}
                  value={margins[side]}
                  onChange={(e) => onChange({ ...margins, [side]: Number(e.target.value) })}
                />
              </label>
            ))}
            <button type="button" onClick={() => onChange(null)}>
              Volver a los originales
            </button>
          </>
        )}
      </div>
    </details>
  )
}
