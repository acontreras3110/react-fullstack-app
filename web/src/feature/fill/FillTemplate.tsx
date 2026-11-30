// Pestaña "Rellenar": formulario de la plantilla GUARDADA -> vista previa en vivo y PDF.
//
//   FillTemplate      useGeneratePdf (mutación cancelable) + pestaña derecha elegida
//     └─ FillSession  useTemplateForm (un formulario por versión de la plantilla)
//          ├─ DynamicForm   inputs
//          ├─ LivePreview   observa el formulario -> useQuery
//          └─ PdfPanel      resultado de la mutación
//
// Flujo del PDF:  enviar (válido) ──▶ pdf.generate(id, data) y pasar a la pestaña «PDF»
//                                    ├ isPending   -> "Generando PDF…" + botón «Cancelar»
//                                    ├ isCancelled -> "Generación cancelada"
//                                    ├ error       -> mensaje (422 de la API, 504 timeout...)
//                                    └ data        -> <PdfViewer>
// Todo ese estado (cargando/error/resultado) lo lleva useMutation: aquí no hay ni un
// useState de "loading" ni de "error".
import { useMemo, useState } from 'react'
import type { Template } from '../templates/api'
import { useGeneratePdf } from '../templates/queries'
import { DynamicForm } from './DynamicForm'
import { buildFormFields, type FormField, type FormValues } from './formModel'
import { LivePreview } from './LivePreview'
import { PdfViewer } from './PdfViewer'
import { useTemplateForm } from './useTemplateForm'

type ResultView = 'preview' | 'pdf'
type PdfState = ReturnType<typeof useGeneratePdf>

export function FillTemplate({ template, active }: { template: Template; active: boolean }) {
  // Derivado y caro (analiza 100 KB de HTML): solo se recalcula si cambia la plantilla.
  const fields = useMemo(() => buildFormFields(template), [template])
  // La mutación y la pestaña viven AQUÍ, por encima de la `key`: guardar una versión nueva
  // de la plantilla reinicia el formulario pero no pierde el PDF ya generado.
  const pdf = useGeneratePdf()
  const [view, setView] = useState<ResultView>('preview')

  return (
    // key: al guardar una nueva versión (updatedAt cambia) el formulario se regenera.
    <FillSession
      key={template.updatedAt}
      template={template}
      fields={fields}
      pdf={pdf}
      view={view}
      onViewChange={setView}
      active={active}
    />
  )
}

type FillSessionProps = {
  template: Template
  fields: FormField[]
  pdf: PdfState
  view: ResultView
  onViewChange: (view: ResultView) => void
  active: boolean // la pestaña «Rellenar» está visible
}

function FillSession({ template, fields, pdf, view, onViewChange, active }: FillSessionProps) {
  const form = useTemplateForm(fields)

  // Llamado por handleSubmit SOLO con datos válidos.
  // Cambiar de pestaña va en el EVENTO que lo causa.
  // ❌ useEffect(() => { if (pdf.isPending) setView('pdf') }, [pdf.isPending])
  const handleValid = (values: FormValues) => {
    onViewChange('pdf')
    pdf.generate(template.id, values)
  }

  return (
    <div className="fill-layout">
      <section>
        <p className="muted">
          Formulario generado desde la versión <strong>guardada</strong> de «{template.name}» ({fields.length}{' '}
          comodines). Los cambios sin guardar del editor no aparecen aquí.
        </p>
        <DynamicForm
          form={form}
          fields={fields}
          onSubmit={handleValid}
          submitLabel={pdf.isPending ? 'Generando PDF…' : 'Generar PDF'}
          submitting={pdf.isPending}
          onCancel={pdf.cancel}
        />
      </section>

      <aside className="fill-result">
        <nav className="view-tabs result-tabs" aria-label="Resultado">
          <button type="button" aria-pressed={view === 'preview'} onClick={() => onViewChange('preview')}>
            👁 Vista previa
          </button>
          <button type="button" aria-pressed={view === 'pdf'} onClick={() => onViewChange('pdf')}>
            📄 PDF{pdf.isPending ? ' ⏳' : ''}
          </button>
        </nav>

        {/* Mismo truco que las pestañas de página: ambas montadas, la inactiva con `hidden`.
            ❌ Renderizado condicional: el visor se desmontaría (perdiendo zoom y scroll). */}
        <div hidden={view !== 'preview'}>
          <LivePreview
            control={form.control}
            templateId={template.id}
            updatedAt={template.updatedAt}
            visible={active && view === 'preview'}
          />
        </div>
        <div hidden={view !== 'pdf'}>
          <PdfPanel pdf={pdf} />
        </div>
      </aside>
    </div>
  )
}

function PdfPanel({ pdf }: { pdf: PdfState }) {
  if (pdf.isPending) return <p className="muted">⏳ Generando PDF en el servidor…</p>
  // Cancelar es una decisión del usuario, no un fallo: mensaje neutro, sin rojo.
  if (pdf.isCancelled) return <p className="muted">Generación cancelada.</p>
  if (pdf.error) return <p className="error">⚠️ {pdf.error.message}</p>
  if (pdf.data) return <PdfViewer base64={pdf.data.pdfBase64} filename={pdf.data.filename} />
  return <p className="muted">Rellena el formulario y pulsa «Generar PDF».</p>
}
