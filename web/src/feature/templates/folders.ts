// Secciones por niveles (funciones puras, sin React).
//
// Cada plantilla guarda SU ruta ("poliza/renovacion/cliente 1"); el árbol no se guarda en ningún
// sitio: se DERIVA de la lista. Una sección existe mientras tenga alguna plantilla.
import type { TemplateSummary } from './api'

export type FolderNode = {
  name: string
  path: string
  folders: FolderNode[]
  templates: TemplateSummary[]
}

/** Lo que se escribe ("a > b" o "a/b") -> ruta. La misma normalización que hace la API. */
export const toPath = (text: string) =>
  text
    .split(/[>/]/)
    .map((level) => level.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('/')

export const toText = (path: string) => path.split('/').join(' > ')

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es', { numeric: true })

export function buildTree(templates: TemplateSummary[]): FolderNode {
  const root: FolderNode = { name: '', path: '', folders: [], templates: [] }
  for (const template of templates) {
    let node = root
    for (const level of template.folder.split('/').filter(Boolean)) {
      let child = node.folders.find((f) => f.name === level)
      if (!child) {
        child = { name: level, path: node.path ? `${node.path}/${level}` : level, folders: [], templates: [] }
        node.folders.push(child)
      }
      node = child
    }
    node.templates.push(template)
  }
  const sort = (node: FolderNode) => {
    node.folders.sort(byName).forEach(sort)
    node.templates.sort(byName)
  }
  sort(root)
  return root
}

/** Todas las rutas usadas, incluidos los niveles intermedios (para sugerir al escribir). */
export function allPaths(node: FolderNode): string[] {
  return node.folders.flatMap((f) => [f.path, ...allPaths(f)])
}

export const countTemplates = (node: FolderNode): number =>
  node.templates.length + node.folders.reduce((total, f) => total + countTemplates(f), 0)
