// Genera el Handlebars de una condición (función pura, sin React):
//   {{#ifEquals nota 1}}A{{else ifEquals nota 2}}B{{else}}C{{/ifEquals}}

export type ConditionCase = { value: string; text: string }

/** Un valor no puede llevar comillas, llaves, "\" ni "<>": romperían la expresión. */
export const isValidValue = (value: string) => value.trim() !== '' && !/["{}\\<>]/.test(value)

// Número escrito tal cual -> sin comillas (como en las plantillas existentes). "01" o "1.50"
// van entre comillas: como número se convertirían en "1" y "1.5" y no coincidirían.
const literal = (value: string) => (String(Number(value)) === value ? value : `"${value}"`)

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function conditionSnippet(key: string, cases: ConditionCase[], otherwise: string): string {
  const branches = cases.map(
    (c, i) => `{{${i === 0 ? '#' : 'else '}ifEquals ${key} ${literal(c.value.trim())}}}${escapeText(c.text)}`,
  )
  const fallback = otherwise === '' ? '' : `{{else}}${escapeText(otherwise)}`
  return `${branches.join('')}${fallback}{{/ifEquals}}`
}
