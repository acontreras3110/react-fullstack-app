// Genera el HTML de una lista nueva y valida sus nombres (funciones puras, sin React):
//   tabla:   <table> … <tbody>{{#each cuotas}}<tr><td>{{this.monto}}</td></tr>{{/each}}</tbody></table>
//   viñetas: <ul>{{#each cuotas}}<li>{{this.monto}}</li>{{/each}}</ul>

export type ListDisplay = 'table' | 'bullets'

const KEY = /^[A-Za-z][\w-]{0,49}$/

// Con estos nombres Handlebars no lee un dato: `this` es el propio elemento y los otros son
// literales ({{this.true}} ni siquiera compila).
const RESERVED = new Set(['this', 'true', 'false', 'null', 'undefined'])

/** Motivo por el que el nombre (de lista o de columna) no sirve, o null si es válido. */
export function keyError(key: string): string | null {
  if (!KEY.test(key)) return 'Letras, números, "_" o "-"; empieza por letra'
  // `in {}`: "constructor", "toString"... ya existen en todo objeto y se confundirían con un dato.
  if (RESERVED.has(key) || key in {}) return `"${key}" es una palabra reservada`
  return null
}

export function listNameError(name: string, existingKeys: string[]): string | null {
  const invalid = keyError(name)
  if (invalid) return invalid
  // "cliente" también choca con {{cliente.nombre}}.
  const taken = existingKeys.some((k) => k === name || k.startsWith(`${name}.`))
  return taken ? `Ya existe una variable "${name}"` : null
}

export function columnError(column: string, previous: string[]): string | null {
  if (column === '') return 'Escribe el nombre de la columna'
  return keyError(column) ?? (previous.includes(column) ? `La columna "${column}" está repetida` : null)
}

// Estilos EN LÍNEA: los bordes se ven aunque la plantilla no tenga CSS para tablas.
const CELL = 'border: 1px solid #333; padding: 4px 8px; text-align: left'

export function listSnippet(name: string, columns: string[], display: ListDisplay): string {
  if (display === 'bullets') {
    const item = columns.map((c) => `{{this.${c}}}`).join(' - ')
    return `<ul>
  {{#each ${name}}}
  <li>${item}</li>
  {{/each}}
</ul>`
  }
  const headers = columns.map((c) => `<th style="${CELL}">${c}</th>`).join('')
  const cells = columns.map((c) => `<td style="${CELL}">{{this.${c}}}</td>`).join('')
  return `<table style="width: 100%; border-collapse: collapse; margin: 12px 0">
  <thead>
    <tr>${headers}</tr>
  </thead>
  <tbody>
    {{#each ${name}}}
    <tr>${cells}</tr>
    {{/each}}
  </tbody>
</table>`
}
