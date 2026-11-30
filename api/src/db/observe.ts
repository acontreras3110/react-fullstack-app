import type { Pool } from "pg";
import { log, outsideRequest } from "@/lib/logger";

export const SLOW_QUERY_MS = 500;
const OBSERVED = Symbol.for("db.observed");

/** Operación y tabla de la consulta: lo único del SQL que se registra (nunca los parámetros). */
function describeQuery(query: unknown) {
  const text = typeof query === "string" ? query : ((query as { text?: string } | undefined)?.text ?? "");
  return {
    op: /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase(),
    tabla: /\b(?:from|into|update)\s+"?(\w+)/i.exec(text)?.[1],
  };
}

/**
 * Añade registros al pool sin tocar las consultas de la app (Drizzle usa `pool.query`):
 * conexiones nuevas, conexión perdida y consultas lentas. Idempotente (HMR).
 */
export function observePool(pool: Pool): Pool {
  const marked = pool as Pool & { [OBSERVED]?: boolean };
  if (marked[OBSERVED]) return pool;
  marked[OBSERVED] = true;

  pool.on("connect", () => outsideRequest(() => log.debug("db.pool", "Conexión a la BD abierta")));
  // Sin este listener, perder una conexión inactiva emite un 'error' sin manejar.
  pool.on("error", (err) => outsideRequest(() => log.error("db.pool", "Conexión con la BD perdida", { err })));

  const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
  pool.query = ((...args: unknown[]) => {
    const start = Date.now();
    const result = query(...args);
    if (result instanceof Promise) {
      const done = () => {
        const ms = Date.now() - start;
        if (ms > SLOW_QUERY_MS) log.warn("db.query", "Consulta lenta", { ...describeQuery(args[0]), ms });
      };
      void result.then(done, done); // el error lo recibe (y registra) quien hizo la consulta
    }
    return result;
  }) as Pool["query"];
  return pool;
}
