import { env } from "cloudflare:workers";

/**
 * Counts real D1 rows read (`D1Result.meta.rows_read`) against `env.PLACES_GB_DB` while `act` runs, via a thin
 * test-only wrapper around `prepare` and `batch`. This tests actual D1 read budgets rather than log-message schemas.
 */
export async function countPlacesDbReadsDuring<T>(
  act: () => Promise<T>,
): Promise<{ result: T; rowsRead: number; queries: number }> {
  const realDb = env.PLACES_GB_DB;
  const unwrap = new WeakMap<object, D1PreparedStatement>();
  let rowsRead = 0;
  let queries = 0;

  function record(result: D1Result): void {
    queries += 1;
    rowsRead += result.meta.rows_read ?? 0;
  }

  function wrapStatement(realStmt: D1PreparedStatement): D1PreparedStatement {
    const wrapped = {
      bind(...values: unknown[]) {
        return wrapStatement(realStmt.bind(...values));
      },
      async first<Row = Record<string, unknown>>(colName?: string): Promise<Row | null> {
        const res = await realStmt.all<Record<string, unknown>>();
        record(res);
        const firstRow = res.results[0];
        if (!firstRow) return null;
        return (colName !== undefined ? firstRow[colName] : firstRow) as Row;
      },
      async run<Row = Record<string, unknown>>(): Promise<D1Result<Row>> {
        const res = await realStmt.run<Row>();
        record(res);
        return res;
      },
      async all<Row = Record<string, unknown>>(): Promise<D1Result<Row>> {
        const res = await realStmt.all<Row>();
        record(res);
        return res;
      },
      raw(options?: { columnNames?: boolean }) {
        queries += 1;
        return options ? realStmt.raw(options as { columnNames: true }) : realStmt.raw();
      },
    } as unknown as D1PreparedStatement;
    unwrap.set(wrapped, realStmt);
    return wrapped;
  }

  const wrappedDb = {
    prepare(sql: string) {
      return wrapStatement(realDb.prepare(sql));
    },
    async batch<Row = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<Row>[]> {
      const realStatements = statements.map((stmt) => unwrap.get(stmt) ?? stmt);
      const results = await realDb.batch<Row>(realStatements);
      for (const res of results) record(res);
      return results;
    },
    exec(sql: string) {
      return realDb.exec(sql);
    },
    withSession(constraintOrBookmark?: string) {
      return realDb.withSession(constraintOrBookmark);
    },
    dump() {
      return realDb.dump();
    },
  } as unknown as D1Database;

  Object.assign(env, { PLACES_GB_DB: wrappedDb });
  try {
    const result = await act();
    return { result, rowsRead, queries };
  } finally {
    Object.assign(env, { PLACES_GB_DB: realDb });
  }
}
