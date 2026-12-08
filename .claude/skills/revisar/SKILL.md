---
name: revisar
description: Revisión final bajo demanda (pruebas + agente revisor adversarial). Cargar solo si el usuario escribe /revisar o pide revisar o probar lo desarrollado ("pasa el revisor"). No activar por iniciativa propia.
---

# Revisar

Informas; **no corriges nada** hasta que el usuario elija qué.

## 1. Alcance

Por defecto, lo de hoy: `git log --since=midnight` más lo que esté sin commit. Si el usuario indica otro
alcance (un commit, una función, «todo lo de la semana»), usa ese. Si no hay cambios, dilo y pregunta qué revisar.

## 2. Pruebas (las ejecutas tú)

| Qué | Comando |
|---|---|
| Tipos del front | `cd web; npx tsc -b` |
| Lint del front | `cd web; npm run lint` |
| Tipos de la API | `cd api; npm run typecheck` |
| Tests de la API | `cd api; npm test` |

Sin Node en el equipo, córrelos dentro de un contenedor con Node, sobre una copia temporal que borras al final.
Los tests de PDF real necesitan Chromium: si falla solo por eso, dilo como «no ejecutado», no como error.

## 3. Revisión adversarial

Guarda el diff en un archivo temporal fuera del repo y lanza el agente `revisor` con esa ruta, la lista de
archivos y qué se pretendía hacer. Si la sesión no tiene registrado `revisor`, lanza un agente genérico con
modelo `opus` y las instrucciones de `.claude/agents/revisor.md`.

## 4. Comprobar

- No des por bueno ningún hallazgo: reprodúcelo o léelo en el código. Descarta los que no se sostengan.
- Prueba en el navegador los flujos que cambiaron. Usa plantillas de prueba `ZZ … (borrar)`, bórralas al
  terminar y **no guardes ni borres las plantillas del usuario**.

## 5. Informe

- Resultado de cada prueba (pasó, falló o no se ejecutó).
- Hallazgos confirmados, de mayor a menor gravedad, con cómo reproducirlos.
- Lo que no se pudo comprobar.
- Pregunta cuáles corregir. La corrección va a `implementador`, según la skill `orquestar`.
