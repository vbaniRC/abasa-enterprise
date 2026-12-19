import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const ROOT = path.join(
  process.cwd(),
  "app/dashboard/members/import-prototype"
);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const fullPath = path.join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      return sourceFiles(fullPath);
    }

    if (/\.test\.tsx?$/.test(entry)) {
      return [];
    }

    return /\.(ts|tsx)$/.test(entry) ? [fullPath] : [];
  });
}

describe("import prototype isolation", () => {
  it("does not connect to Supabase or the members import engine", () => {
    const files = sourceFiles(ROOT);
    assert.ok(files.length >= 5);

    const forbidden = [
      /@supabase/,
      /supabase/,
      /exceljs/,
      /import_members/,
      /persist-members/,
      /IMPORT_PRODUCTION_WRITES_ENABLED/,
      /ABASA_TEST_LIVE_IMPORT/,
      /from\s+["'][^"']*members\/import\//,
      /next\/headers/,
    ];

    for (const file of files) {
      const source = readFileSync(file, "utf8");

      for (const pattern of forbidden) {
        assert.doesNotMatch(source, pattern, `${file} matches ${pattern}`);
      }
    }
  });
});
