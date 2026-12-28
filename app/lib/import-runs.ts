import { formatDate } from "./format";

/** The latest successful import of a dataset (an `import_runs` row, docs/schema.md). Safe to use in the browser. */
export interface ImportRun {
  /** The extract the run read, e.g. `geofabrik:europe/united-kingdom`. */
  source: string;
  /** When the extract's data was cut, if known. */
  sourceTimestamp: string | null;
  finishedAt: string;
}

const GEOFABRIK_PREFIX = "geofabrik:";

function extractName(source: string): string {
  return source.startsWith(GEOFABRIK_PREFIX)
    ? `the Geofabrik ${source.slice(GEOFABRIK_PREFIX.length)} extract`
    : `the ${source} extract`;
}

/** "built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026". */
export function describeImportRun(run: ImportRun): string {
  const dated = run.sourceTimestamp ? ` dated ${formatDate(run.sourceTimestamp)}` : "";
  return `built from ${extractName(run.source)}${dated}, imported ${formatDate(run.finishedAt)}`;
}
