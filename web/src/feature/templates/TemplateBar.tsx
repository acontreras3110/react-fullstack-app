// Barra de plantilla: abrir una guardada (árbol de secciones), sección, nombre, guardar, borrar, "● sin guardar".
//
// Casi todo llega por PROPS (lo decide el workspace, que tiene el borrador). Lo único que
// pide por su cuenta es la LISTA de plantillas: solo esta barra la usa -> la query vive
// aquí (colocation). Si otro componente la necesitara, useTemplates() devuelve la MISMA
// caché: no se duplica la petición.
import { allPaths, buildTree, toText } from './folders'
import { useTemplates } from './queries'
import { TemplatePicker } from './TemplatePicker'

type TemplateBarProps = {
  templateId: number | null // null = nueva (aún no existe en la API)
  name: string
  onNameChange: (name: string) => void
  folder: string // tal como se escribe: "poliza > endoso"
  onFolderChange: (folder: string) => void
  isDirty: boolean
  canSave: boolean
  isSaving: boolean
  saveError: string | null
  onSave: () => void
  onOpen: (id: number | null) => void
  onDelete: () => void
  isDeleting: boolean
}

export function TemplateBar({
  templateId,
  name,
  onNameChange,
  folder,
  onFolderChange,
  isDirty,
  canSave,
  isSaving,
  saveError,
  onSave,
  onOpen,
  onDelete,
  isDeleting,
}: TemplateBarProps) {
  const templates = useTemplates()
  const tree = buildTree(templates.data ?? []) // DERIVADO de la lista

  return (
    <div className="template-bar">
      <TemplatePicker
        tree={tree}
        current={templates.data?.find((t) => t.id === templateId)}
        disabled={templates.isPending}
        onOpen={onOpen}
      />
      {templates.isError && <span className="error">⚠️ {templates.error.message}</span>}

      {/* <datalist>: sugiere las secciones que ya existen, pero deja escribir una nueva. */}
      <input
        className="template-folder"
        aria-label="Sección"
        placeholder="Sección > subsección (opcional)"
        title="Anida niveles separándolos con > (los que quieras). Vacío = sin sección."
        list="template-folders"
        value={folder}
        maxLength={300}
        onChange={(e) => onFolderChange(e.target.value)}
      />
      <datalist id="template-folders">
        {allPaths(tree).map((path) => (
          <option key={path} value={toText(path)} />
        ))}
      </datalist>
      <input
        className="template-name"
        aria-label="Nombre de la plantilla"
        placeholder="Nombre de la plantilla"
        value={name}
        maxLength={150}
        onChange={(e) => onNameChange(e.target.value)}
      />

      {/* Estado DERIVADO (nadie hace setIsDirty): se calcula comparando con lo guardado. */}
      <span className={`save-status ${isDirty ? 'dirty' : ''}`}>
        {isSaving ? 'Guardando…' : isDirty ? '● Sin guardar' : templateId === null ? '' : '✓ Guardado'}
      </span>

      <button type="button" className="primary" onClick={onSave} disabled={!canSave || isSaving}>
        {templateId === null ? 'Crear' : 'Guardar'}
      </button>
      {templateId !== null && (
        <button type="button" onClick={onDelete} disabled={isDeleting || isSaving}>
          Borrar
        </button>
      )}
      {saveError && <span className="error">⚠️ {saveError}</span>}
    </div>
  )
}
