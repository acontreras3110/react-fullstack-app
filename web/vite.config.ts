import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Recursos de pdf.js (fuentes estándar, CMaps, perfiles ICC, wasm de JPEG2000/JBIG2) servidos
// desde NUESTRO origen en /pdfjs/<carpeta>/<archivo>. Sin ellos, los PDF escaneados o con fuentes
// no incrustadas salen en blanco o mal. Nombres FIJOS (sin hash): pdf.js los pide por nombre.
//   dev   -> middleware que lee de node_modules
//   build -> se emiten como assets en dist/pdfjs/
const PDFJS_DIRS = ['wasm', 'cmaps', 'iccs', 'standard_fonts']
const PDFJS_ROOT = fileURLToPath(new URL('./node_modules/pdfjs-dist', import.meta.url))

function pdfjsAssets(): Plugin {
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const rel = path.normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^[\\/]+/, '')
        const file = path.join(PDFJS_ROOT, rel)
        const dir = rel.split(/[\\/]/)[0]
        // Solo las 4 carpetas, y sin salirse de ellas (../).
        if (!PDFJS_DIRS.includes(dir) || !file.startsWith(PDFJS_ROOT + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
          return next()
        }
        res.setHeader('Content-Type', 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const dir of PDFJS_DIRS) {
        for (const name of readdirSync(path.join(PDFJS_ROOT, dir))) {
          const file = path.join(PDFJS_ROOT, dir, name)
          if (statSync(file).isFile()) {
            this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${name}`, source: readFileSync(file) })
          }
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pdfjsAssets()],
})
