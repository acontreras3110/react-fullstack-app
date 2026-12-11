// Selector de un PDF: botón nativo (<input type=file>) + arrastrar y soltar encima.
// La validación real (tipo, tamaño, cabecera) la hace comparePdfs; aquí solo se elige.
import { useId, useState } from 'react'

type FilePickerProps = {
  label: string
  file: File | null
  disabled: boolean
  onChange: (file: File | null) => void
}

export function FilePicker({ label, file, disabled, onChange }: FilePickerProps) {
  const id = useId()
  const [over, setOver] = useState(false)

  return (
    <div
      className="compare-drop"
      data-over={over}
      onDragOver={(e) => {
        e.preventDefault() // sin esto el navegador no permite soltar
        if (!disabled) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const dropped = e.dataTransfer.files[0]
        if (!disabled && dropped) onChange(dropped)
      }}
    >
      <label htmlFor={id}>
        <strong>{label}</strong>
      </label>
      <input
        id={id}
        type="file"
        accept="application/pdf,.pdf"
        disabled={disabled}
        // Misma ruta/archivo dos veces seguidas no dispara onChange: se reinicia el valor.
        onChange={(e) => {
          onChange(e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
      <span className="muted">
        {file ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB` : 'o arrastra aquí un PDF'}
      </span>
    </div>
  )
}
