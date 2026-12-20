/**
 * Shared column bounds for the file parser and the server envelope.
 * A column the parser keeps must still be present when the server rebuilds
 * mapped values. A column past these bounds is skipped on both sides.
 */

export const IMPORT_MAX_COLUMNS = 64;
export const IMPORT_MAX_HEADER_LENGTH = 80;

export function boundImportHeaders(rawHeaders: readonly string[]): {
  headers: string[];
  kept: boolean[];
  warnings: string[];
} {
  const headers: string[] = [];
  const kept: boolean[] = [];
  const warnings: string[] = [];
  let longHeaders = 0;
  let overflow = 0;
  for (const raw of rawHeaders) {
    const header = raw.trim();
    if (!header) {
      kept.push(false);
      continue;
    }
    if (header.length > IMPORT_MAX_HEADER_LENGTH) {
      longHeaders += 1;
      kept.push(false);
      continue;
    }
    if (headers.length >= IMPORT_MAX_COLUMNS) {
      overflow += 1;
      kept.push(false);
      continue;
    }
    headers.push(header);
    kept.push(true);
  }
  if (longHeaders > 0) {
    warnings.push(
      `Skipped ${longHeaders} column header(s) longer than ${IMPORT_MAX_HEADER_LENGTH} characters.`
    );
  }
  if (overflow > 0) {
    warnings.push(
      `Column limit of ${IMPORT_MAX_COLUMNS} exceeded; remaining columns were skipped.`
    );
  }
  return { headers, kept, warnings };
}
