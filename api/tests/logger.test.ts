import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as list from "@/app/api/templates/route";
import { observePool } from "@/db/observe";
import { describeDatabase } from "@/instrumentation-node";
import { handler } from "@/lib/http";
import { currentLevel, formatEntry, log, withRequestId } from "@/lib/logger";
import { proxy } from "@/proxy";

const NOW = new Date("2026-11-30T14:32:05.123Z");
const SECRET = "Juan Perez 12.345.678-9";
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const ESCAPE = String.fromCharCode(0x1b);

let lines: string[] = [];
const output = () => lines.join("\n");

beforeEach(() => {
  lines = [];
  vi.stubEnv("LOG_LEVEL", "debug");
  const capture = (text: unknown) => void lines.push(String(text));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const post = (body: unknown) => new Request("http://test/api/templates", { method: "POST", body: JSON.stringify(body) });

describe("formato", () => {
  it("fecha ISO, [TIPO][FUNCION][req=id] mensaje clave=valor", () => {
    const line = withRequestId("a1b2c3", () =>
      formatEntry("error", "pdf.htmlToPdf", "Timeout generando PDF", { templateId: 2, ms: 20004 }, NOW),
    );
    expect(line).toBe("2026-11-30T14:32:05.123Z [ERROR][pdf.htmlToPdf][req=a1b2c3] Timeout generando PDF templateId=2 ms=20004");
    expect(formatEntry("info", "a.b", "Hola", { x: undefined }, NOW)).toBe("2026-11-30T14:32:05.123Z [INFO][a.b] Hola");
  });

  it("el id de petición sobrevive a los await y no se mezcla entre peticiones", async () => {
    const run = (id: string, ms: number) =>
      withRequestId(id, async () => {
        await new Promise((r) => setTimeout(r, ms));
        log.info("t", id);
      });
    await Promise.all([run("aaaaaa", 30), run("bbbbbb", 1)]);
    expect(lines.map((l) => l.split("[t]")[1])).toEqual(["[req=bbbbbb] bbbbbb", "[req=aaaaaa] aaaaaa"]);
  });

  it("niveles: respeta LOG_LEVEL; por defecto debug en desarrollo, info en producción y silencio en tests", () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    log.info("t", "no");
    log.warn("t", "sí");
    expect(lines).toHaveLength(1);
    vi.stubEnv("LOG_LEVEL", "toString"); // inválido: valor por defecto
    expect(currentLevel()).toBe("silent");
    vi.stubEnv("NODE_ENV", "production");
    expect(currentLevel()).toBe("info");
    vi.stubEnv("NODE_ENV", "development");
    expect(currentLevel()).toBe("debug");
  });

  it("LOG_FILE que no se puede escribir: no rompe y sigue en consola", () => {
    vi.stubEnv("LOG_FILE", "package.json/no-es-carpeta.log");
    expect(() => {
      log.info("t", "uno");
      log.info("t", "dos");
    }).not.toThrow();
    expect(output()).toContain("uno");
    expect(output()).toContain("dos");
    expect(lines.filter((l) => l.includes("[logger.file]"))).toHaveLength(1);
  });
});

describe("escape (no se pueden falsificar líneas)", () => {
  it("saltos de línea y controles en mensaje y valores quedan en UNA línea", () => {
    const evil = `x\r\n2026-01-01T00:00:00.000Z [FATAL][falso] hackeado${LINE_SEPARATOR}${ESCAPE}[31m`;
    const line = formatEntry("warn", "t", evil, { origin: evil }, NOW);
    expect(line).not.toContain("\n");
    expect(line).not.toContain("\r");
    expect(line).not.toContain(LINE_SEPARATOR);
    expect(line).not.toContain(ESCAPE);
    expect(line).toContain("x\\r\\n2026");
  });

  it("un valor con espacios o = va entre comillas: no puede inventar otros campos", () => {
    expect(formatEntry("info", "t", "m", { origin: 'a" status=200' }, NOW)).toContain('origin="a\\" status=200"');
  });
});

describe("no se filtran datos", () => {
  it("claves sensibles, HTML, Base64, objetos y credenciales de URL", () => {
    const line = formatEntry("info", "t", "m postgres://app:s3creta@db:5432/app", {
      password: "s3creta",
      DATABASE_URL: "postgres://x",
      html: "hola",
      pdfBase64: "JVBERi0=",
      name: SECRET,
      filename: `${SECRET}.pdf`,
      data: SECRET,
      otro: `<p>${SECRET}</p>`,
      largo: "QUJD".repeat(50),
      fila: { cliente: SECRET },
    });
    expect(line).not.toMatch(/s3creta|Juan|JVBER|QUJD|hola/);
  });

  it("de un Error: nombre, código y pila; nunca su mensaje (ni el de la causa)", () => {
    class DrizzleQueryError extends Error {}
    const cause = Object.assign(new Error(`valor "${SECRET}" duplicado`), { code: "23505", table: "templates" });
    const err = new DrizzleQueryError(`Failed query: insert\nparams: ${SECRET}\n    at ${SECRET} (x:1:1)`, { cause });
    const text = formatEntry("error", "t", "m", { err });
    expect(text).not.toContain("Juan");
    expect(text).toContain("errName=DrizzleQueryError");
    expect(text).toContain("causeCode=23505 causeTable=templates");
    expect(text).toMatch(/\n {4}at /); // pila indentada
    expect(formatEntry("warn", "t", "m", { err })).not.toContain("\n"); // sin pila por debajo de ERROR
  });

  it("422 de Handlebars, de variables y de validación: motivo sí, contenido no", async () => {
    const bad = [
      { name: SECRET, html: `<p>${SECRET} {{#if a}}</p>`, variables: [] },
      { name: SECRET, html: "{{secreto_usuario}}", variables: [] },
      { name: "  ", html: SECRET },
    ];
    for (const body of bad) expect((await list.POST(post(body))).status).toBe(422);
    expect(lines).toHaveLength(3);
    expect(lines.every((l) => l.includes("[WARN][http.request]"))).toBe(true);
    expect(output()).not.toMatch(/Juan|secreto/);
    expect(output()).toContain("motivo=handlebars_invalido");
    expect(output()).toContain("motivo=variables_sin_definir:1");
    expect(output()).toContain("motivo=validacion:name");
  });

  it("al guardar: WARN con cuántos se quitaron e INFO con el id, sin nombre ni HTML", async () => {
    const res = await list.POST(post({ name: SECRET, html: `<script>x()</script><p onclick="y()">${SECRET}</p>` }));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(output()).toContain("elementos=1 atributos=1 etiquetas=script");
    expect(output()).toContain(`[templates.create][req=${res.headers.get("x-request-id")}] Plantilla creada id=${id}`);
    expect(output()).not.toMatch(/Juan|x\(\)|y\(\)/);
  });

  it("describeDatabase quita usuario, contraseña y parámetros", () => {
    expect(describeDatabase("postgres://app:s3creta@db:5432/app?sslpassword=x")).toBe("db:5432/app");
    expect(describeDatabase("basura s3creta")).toBe("no_interpretable");
  });
});

describe("handler y proxy", () => {
  it("500: ERROR con pila, X-Request-Id y respuesta sin detalles", async () => {
    const boom = handler(async (_req: Request) => {
      throw new TypeError(`fallo con ${SECRET}`);
    });
    const res = await boom(new Request("http://test/api/x?token=1"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ detail: "Error interno" });
    const id = res.headers.get("x-request-id")!;
    expect(id).toMatch(/^[0-9a-f]{6}$/);
    expect(output()).toContain(`[ERROR][http.request][req=${id}] Petición con error method=GET path=/api/x status=500`);
    expect(output()).toMatch(/errName=TypeError\n {4}at /);
    expect(output()).not.toMatch(/Juan|token/);
  });

  it("CORS: expone X-Request-Id y avisa solo de orígenes ajenos", () => {
    const call = (origin: string) =>
      proxy(new NextRequest("http://localhost:3010/api/templates", { headers: { origin, host: "localhost:3010" } }));
    expect(call("http://localhost:5173").headers.get("access-control-expose-headers")).toBe("X-Request-Id");
    call("http://localhost:3010"); // mismo origen (Swagger UI)
    expect(lines).toHaveLength(0);
    call("http://malo.example");
    expect(output()).toContain("[WARN][proxy.cors] Origen rechazado por CORS origin=http://malo.example");
  });
});

describe("BD", () => {
  it("consulta lenta: operación y tabla, sin parámetros", async () => {
    let clock = 0;
    vi.spyOn(Date, "now").mockImplementation(() => (clock += 600));
    const pool = { on: vi.fn(), query: async (..._args: unknown[]) => ({ rows: [] }) };
    observePool(pool as never);
    await pool.query({ text: 'select * from "templates" where name = $1' }, [SECRET]);
    expect(output()).toContain("[WARN][db.query] Consulta lenta op=SELECT tabla=templates ms=600");
    expect(output()).not.toContain("Juan");
  });
});
