// El formulario (React Hook Form) de UNA versión de la plantilla.
//
// 🔑 "Lifting state up", pero con RHF (paso 7).
//   Antes: useForm vivía dentro de DynamicForm y solo él veía los valores.
//   Ahora la vista previa (columna derecha, HERMANA del formulario) también los necesita.
//   ✅ useForm sube al padre común, que pasa `form` al formulario y `form.control` a la preview.
//   ❌ Copiar los valores a un useState del padre en cada tecla: dos fuentes de verdad y
//      todo el árbol re-renderizado por tecla.
//   Subir useForm NO sube los valores a estado de React: siguen en el DOM / en RHF.
import { useForm, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { buildDefaults, buildSchema, type FormField, type FormValues } from './formModel'

export function useTemplateForm(fields: FormField[]) {
  // useForm lee defaultValues y resolver SOLO al montar. Si la plantilla cambia, el padre
  // pone otra `key` y se monta un formulario nuevo (mismo truco que el paso 4).
  return useForm<FormValues>({
    defaultValues: buildDefaults(fields),
    // El esquema es dinámico (su tipo TS no se conoce al compilar): se tipa a mano.
    resolver: zodResolver(buildSchema(fields)) as Resolver<FormValues>,
    mode: 'onTouched',
  })
}
