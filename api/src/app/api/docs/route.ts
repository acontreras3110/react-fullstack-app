import { handler } from "@/lib/http";

// GET /api/docs -> Swagger UI: página para LEER y PROBAR la API desde el navegador.
//
// Es solo un HTML que carga Swagger UI desde un CDN y le pasa la URL de /api/openapi.json.
// - Sin dependencias npm nuevas (ni peso extra en la imagen Docker).
// - Lee el MISMO contrato que usa `npm run gen:api` -> docs y tipos del front nunca discrepan.
// - "Try it out" hace las peticiones de verdad contra esta API (mismo origen: sin CORS).
//
// Versión FIJADA (no @latest): un cambio del CDN no puede romper la página sin avisar.
const SWAGGER_UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14";

const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Templates API · Docs</title>
  <link rel="stylesheet" href="${SWAGGER_UI}/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${SWAGGER_UI}/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({
      url: "/api/openapi.json",   // ruta relativa: funciona en :3010 (dev) y :3000 (Docker)
      dom_id: "#swagger-ui",
      tryItOutEnabled: true,      // los formularios de prueba vienen abiertos
      displayRequestDuration: true,
      defaultModelsExpandDepth: 0 // modelos plegados: la lista de endpoints primero
    });
  </script>
</body>
</html>`;

export const dynamic = "force-dynamic";
export const GET = handler(
  async () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  { okLevel: "debug" },
);
