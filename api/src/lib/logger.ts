/**
 * Logger propio. El resto del código SOLO usa `log.*`: cambiar a Pino toca este archivo.
 *
 * Una línea por evento:
 *   2026-11-30T14:32:05.123Z [ERROR][pdf.htmlToPdf][req=a1b2c3] Timeout generando PDF templateId=2 ms=20004
 *
 * Defensas (los logs no deben filtrar datos ni poder falsificarse):
 *  - saltos de línea y caracteres de control escapados en mensaje y valores;
 *  - claves sensibles, HTML, Base64 y credenciales en URLs: omitidos;
 *  - de un Error solo salen nombre, código y la pila SIN el mensaje (el de Handlebars, Zod,
 *    pg/Drizzle o Playwright puede llevar trozos del HTML o los parámetros de la consulta).
 *
 * Variables: LOG_LEVEL (debug|info|warn|error|fatal|silent) y LOG_FILE (opcional).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Level = "debug" | "info" | "warn" | "error" | "fatal";
/** `err` es especial: se resume con nombre/código (+ pila en ERROR y FATAL). */
export type Fields = Record<string, unknown>;

const WEIGHT: Record<Level | "silent", number> = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50, silent: 99 };
const MAX_VALUE = 200;
const MAX_MESSAGE = 300;
const MAX_FRAMES = 15;

// En globalThis: Next compila instrumentation y las rutas en bundles separados.
const g = globalThis as unknown as { logContext?: AsyncLocalStorage<string>; logFileFailed?: boolean };
const context = (g.logContext ??= new AsyncLocalStorage<string>());

export const newRequestId = () => randomBytes(3).toString("hex");
/** Todo lo que se registre dentro de `fn` (también tras sus `await`) lleva [req=id]. */
export const withRequestId = <T>(id: string, fn: () => T): T => context.run(id, fn);
/** Para eventos globales (pool, navegador): que no hereden el id de la petición que los creó. */
export const outsideRequest = <T>(fn: () => T): T => context.exit(fn);

/** Nivel mínimo activo. Sin LOG_LEVEL: debug en desarrollo, info en producción, nada en tests. */
export function currentLevel(): Level | "silent" {
  const wanted = process.env.LOG_LEVEL?.trim().toLowerCase() ?? "";
  if (Object.hasOwn(WEIGHT, wanted)) return wanted as Level | "silent";
  if (process.env.NODE_ENV === "test") return "silent";
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

// Controles (incl. \r \n y ANSI), separadores de línea Unicode y marcas que invierten el texto.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const SHORT: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };

function clean(text: string, max: number): string {
  const cut = text.length > max ? `${text.slice(0, max)}…` : text;
  return cut
    .replace(/\/\/[^/\s:@]*:[^/\s@]*@/g, "//***@") // usuario:contraseña@ en cualquier URL
    .replace(UNSAFE_CHARS, (c) => SHORT[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

const SENSITIVE_KEY = /passw|secret|token|authorization|cookie|html|base64|database_?url|^(data|name|filename|body|values|params|url)$/i;
const LOOKS_LIKE_CONTENT = /<[a-z!/][^>]*>|[A-Za-z0-9+/]{120,}/i; // HTML o Base64

function formatValue(key: string, value: unknown): string {
  if (SENSITIVE_KEY.test(key)) return "[omitido]";
  if (typeof value === "number" || typeof value === "boolean" || value === null) return String(value);
  // Objetos y arrays no: así no se vuelca por descuido una fila o el cuerpo de una petición.
  if (typeof value !== "string") return "[objeto]";
  if (LOOKS_LIKE_CONTENT.test(value)) return "[omitido]";
  const out = clean(value, MAX_VALUE);
  // Entre comillas si podría confundirse con otro campo (espacios, "=", comillas).
  return out === "" || /[\s="]/.test(out) ? `"${out.replace(/"/g, '\\"')}"` : out;
}

const identifier = (v: unknown) => (typeof v === "string" && /^[\w$.-]{1,63}$/.test(v) ? v : undefined);
function errorName(e: Error): string {
  const found = identifier(e.name !== "Error" ? e.name : e.constructor?.name);
  // El build minifica las clases (DrizzleQueryError sale como "e"): no aporta nada.
  return found && found.length > 2 ? found : "Error";
}

/** Solo datos sin contenido del usuario: nombre, código y objetos de la BD (tabla, restricción). */
function describeError(err: unknown): Fields {
  if (!(err instanceof Error)) return { errName: typeof err };
  const info = (e: Error, prefix: string) => {
    const extra = e as Error & { code?: unknown; table?: unknown; column?: unknown; constraint?: unknown };
    return {
      [`${prefix}Name`]: errorName(e),
      [`${prefix}Code`]: identifier(extra.code),
      [`${prefix}Table`]: identifier(extra.table),
      [`${prefix}Column`]: identifier(extra.column),
      [`${prefix}Constraint`]: identifier(extra.constraint),
    };
  };
  return { ...info(err, "err"), ...(err.cause instanceof Error ? info(err.cause, "cause") : {}) };
}

const FRAME = /^\s+at .*(:\d+:\d+\)?|\(<anonymous>\)|\(native\))\r?$/;

/** Líneas "at ..." de la pila. La cabecera (nombre + mensaje) se descarta entera. */
function stackFrames(err: Error): string[] {
  const stack = typeof err.stack === "string" ? err.stack : "";
  let rest = stack;
  if (err.message) {
    const at = stack.indexOf(err.message);
    if (at < 0) return []; // no se sabe dónde acaba el mensaje: mejor sin pila
    rest = stack.slice(at + err.message.length);
  }
  return rest
    .split("\n")
    .filter((line) => FRAME.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => `    ${clean(line.trim(), 300)}`);
}

export function formatEntry(level: Level, fn: string, message: string, fields: Fields = {}, now = new Date()): string {
  const { err, ...rest } = fields;
  const requestId = context.getStore();
  const all: Fields = err === undefined ? rest : { ...rest, ...describeError(err) };
  const pairs = Object.entries(all)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}=${formatValue(k, v)}`)
    .join("");
  const head = `${now.toISOString()} [${level.toUpperCase()}][${clean(fn, 60)}]${requestId ? `[req=${requestId}]` : ""}`;
  const lines = [`${head} ${clean(message, MAX_MESSAGE)}${pairs}`];

  if (err instanceof Error && WEIGHT[level] >= WEIGHT.error) {
    lines.push(...stackFrames(err));
    if (err.cause instanceof Error) lines.push(`    causado por ${errorName(err.cause)}`, ...stackFrames(err.cause));
  }
  return lines.join("\n");
}

function writeToFile(path: string, text: string) {
  try {
    mkdirSync(/* turbopackIgnore: true */ dirname(path), { recursive: true });
    appendFileSync(/* turbopackIgnore: true */ path, `${text}\n`);
  } catch (err) {
    if (g.logFileFailed) return; // avisar UNA vez; la app sigue con la consola
    g.logFileFailed = true;
    console.error(formatEntry("warn", "logger.file", "No se puede escribir en LOG_FILE", { err }));
  }
}

function emit(level: Level, fn: string, message: string, fields?: Fields) {
  if (WEIGHT[level] < WEIGHT[currentLevel()]) return;
  try {
    const text = formatEntry(level, fn, message, fields);
    (WEIGHT[level] >= WEIGHT.warn ? console.error : console.log)(text);
    if (process.env.LOG_FILE) writeToFile(process.env.LOG_FILE, text);
  } catch {
    // Registrar nunca debe romper la petición.
  }
}

export const log = {
  debug: (fn: string, message: string, fields?: Fields) => emit("debug", fn, message, fields),
  info: (fn: string, message: string, fields?: Fields) => emit("info", fn, message, fields),
  warn: (fn: string, message: string, fields?: Fields) => emit("warn", fn, message, fields),
  error: (fn: string, message: string, fields?: Fields) => emit("error", fn, message, fields),
  fatal: (fn: string, message: string, fields?: Fields) => emit("fatal", fn, message, fields),
};
