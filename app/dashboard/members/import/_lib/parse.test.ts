/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/parse.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import ExcelJS from "exceljs";

import {
  applyColumnMapping,
  suggestColumnMapping,
} from "./column-mapping";
import { splitCroatianFullName } from "./name-split";
import {
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MAX_ROWS,
  isAllowedImportMime,
  parseImportDate,
  parseImportFile,
} from "./parse";
import { detectCsvDelimiter, parseCsvBuffer } from "./parse-csv";
import { DEFAULT_COLUMN_MAPPING } from "./types";
import { validateMappedRow } from "./validate";

const FIXTURE = join(
  process.cwd(),
  "app/dashboard/members/import/_lib/__fixtures__/synthetic-members.csv"
);

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`PASS ${label}`));
}

async function main() {
  await pass("constants document 2MiB / 2000 row limits", () => {
    assert.equal(IMPORT_MAX_FILE_BYTES, 2 * 1024 * 1024);
    assert.equal(IMPORT_MAX_ROWS, 2000);
  });

  await pass("detectCsvDelimiter prefers comma for synthetic fixture header", () => {
    const header =
      "Šifra,Prezime i ime,Ime i prezime roditelja,Datum Rođenja,Spol,OIB,Telefon,Adresa,E-mail";
    assert.equal(detectCsvDelimiter(header), ",");
  });

  await pass("detectCsvDelimiter picks semicolon when dominant", () => {
    assert.equal(
      detectCsvDelimiter("Šifra;Prezime i ime;OIB;E-mail"),
      ";"
    );
  });

  await pass("parse CSV fixture preserves diacritics and OIB as string", async () => {
    const buf = readFileSync(FIXTURE);
    const sheet = await parseImportFile(buf, "synthetic-members.csv");
    assert.equal(sheet.format, "csv");
    assert.equal(sheet.rowCount, 5);
    assert.ok(sheet.headers.includes("Šifra"));
    assert.ok(sheet.headers.includes("Prezime i ime"));
    assert.ok(sheet.headers.includes("Datum Rođenja"));

    const row0 = sheet.rows[0]!;
    assert.equal(typeof row0["OIB"], "string");
    assert.equal(row0["OIB"], "00000000000");
    assert.equal(typeof row0["Šifra"], "string");
    assert.equal(row0["Šifra"], "1001");
    assert.equal(row0["Prezime i ime"], "Horvat Ana");
    assert.equal(row0["Spol"], "Ž");

    const row2 = sheet.rows[2]!;
    assert.equal(row2["Prezime i ime"], "Kovač Ivan");
    assert.equal(row2["OIB"], "11111111116");
  });

  await pass("semicolon CSV round-trip preserves Croatian letters", () => {
    const csv =
      "Šifra;Prezime i ime;OIB\n" +
      "9;Kovač Ana;00000000000\n";
    const sheet = parseCsvBuffer(Buffer.from(csv, "utf8"));
    assert.equal(sheet.warnings.some((w) => w.includes("semicolon")), true);
    assert.equal(sheet.rows[0]!["Prezime i ime"], "Kovač Ana");
    assert.equal(sheet.rows[0]!["OIB"], "00000000000");
  });

  await pass("splitCroatianFullName: two tokens → last/first unambiguous", () => {
    const r = splitCroatianFullName("Horvat Ana");
    assert.equal(r.ambiguous, false);
    assert.equal(r.lastName, "Horvat");
    assert.equal(r.firstName, "Ana");
  });

  await pass("splitCroatianFullName: diacritics preserved", () => {
    const r = splitCroatianFullName("Kovač Ivan");
    assert.equal(r.ambiguous, false);
    assert.equal(r.lastName, "Kovač");
    assert.equal(r.firstName, "Ivan");
  });

  await pass("splitCroatianFullName: single token is ambiguous", () => {
    const r = splitCroatianFullName("Ambiguous");
    assert.equal(r.ambiguous, true);
    assert.equal(r.firstName, null);
    assert.equal(r.lastName, "Ambiguous");
    assert.equal(r.reason, "single_token");
  });

  await pass("splitCroatianFullName: 3+ tokens heuristic + ambiguous", () => {
    const r = splitCroatianFullName("Ambiguous Name Only");
    assert.equal(r.ambiguous, true);
    assert.equal(r.firstName, "Only");
    assert.equal(r.lastName, "Ambiguous Name");
    assert.equal(r.reason, "multi_token");
  });

  await pass("splitCroatianFullName: empty is ambiguous", () => {
    const r = splitCroatianFullName("   ");
    assert.equal(r.ambiguous, true);
    assert.equal(r.reason, "empty_name");
  });

  await pass("parseImportDate: ISO and DD.MM.YYYY", () => {
    assert.equal(parseImportDate("2012-03-15"), "2012-03-15");
    assert.equal(parseImportDate("15.05.2011"), "2011-05-15");
    assert.equal(parseImportDate("1.2.2010"), "2010-02-01");
    assert.equal(parseImportDate(""), null);
    assert.equal(parseImportDate("not-a-date"), null);
    assert.equal(parseImportDate("32.01.2010"), null);
  });

  await pass("parseImportDate: Excel serial without TZ shift", () => {
    // 2012-03-15 ≈ Excel serial 40983 (1899-12-30 epoch)
    assert.equal(parseImportDate(40983), "2012-03-15");
    assert.equal(parseImportDate("40983"), "2012-03-15");
    // UTC Date object
    assert.equal(
      parseImportDate(new Date(Date.UTC(2011, 4, 15, 12, 0, 0))),
      "2011-05-15"
    );
  });

  await pass("suggestColumnMapping matches DEFAULT headers", () => {
    const headers = [
      "Šifra",
      "Prezime i ime",
      "Ime i prezime roditelja",
      "Datum Rođenja",
      "Spol",
      "OIB",
      "Telefon",
      "Adresa",
      "E-mail",
    ];
    const mapping = suggestColumnMapping(headers);
    assert.equal(mapping.external_code, DEFAULT_COLUMN_MAPPING.external_code);
    assert.equal(mapping.oib, "OIB");
    assert.equal(mapping.last_name, "Prezime i ime");
    assert.equal(mapping.first_name, "Prezime i ime");
    assert.equal(mapping.date_of_birth, "Datum Rođenja");
  });

  await pass("suggestColumnMapping maps a lowercase Croatian date header", () => {
    const mapping = suggestColumnMapping([
      "Datum rođenja",
      "Ime",
      "Prezime",
      "Sifra",
    ]);
    assert.equal(mapping.date_of_birth, "Datum rođenja");
    assert.equal(mapping.first_name, "Ime");
    assert.equal(mapping.last_name, "Prezime");
    assert.equal(mapping.external_code, "Sifra");
  });

  await pass("applyColumnMapping splits name and normalizes dates", async () => {
    const buf = readFileSync(FIXTURE);
    const sheet = await parseImportFile(buf, "synthetic-members.csv");
    const mapping = suggestColumnMapping(sheet.headers);

    const m0 = applyColumnMapping(sheet.rows[0]!, mapping);
    assert.equal(m0.first_name, "Ana");
    assert.equal(m0.last_name, "Horvat");
    assert.equal(m0.nameParse?.ambiguous, false);
    assert.equal(m0.oib, "00000000000");
    assert.equal(typeof m0.oib, "string");
    assert.equal(m0.date_of_birth, "2012-03-15");
    assert.equal(m0.external_code, "1001");

    const m3 = applyColumnMapping(sheet.rows[3]!, mapping);
    assert.equal(m3.nameParse?.ambiguous, true);
    assert.equal(m3.first_name, "Only");
    assert.equal(m3.last_name, "Ambiguous Name");

    const m4 = applyColumnMapping(sheet.rows[4]!, mapping);
    assert.equal(m4.date_of_birth, "2011-05-15"); // 15.05.2011
    assert.equal(m4.first_name, "Marija");
    assert.equal(m4.last_name, "Novak");
  });

  await pass("applyColumnMapping allows remapping override", () => {
    const row = {
      Code: "42",
      Name: "Horvat Ana",
      DOB: "15.03.2012",
      OIB: "00000000000",
    };
    const mapped = applyColumnMapping(row, {
      external_code: "Code",
      last_name: "Name",
      first_name: "Name",
      date_of_birth: "DOB",
      oib: "OIB",
    });
    assert.equal(mapped.external_code, "42");
    assert.equal(mapped.first_name, "Ana");
    assert.equal(mapped.last_name, "Horvat");
    assert.equal(mapped.date_of_birth, "2012-03-15");
    assert.equal(mapped.oib, "00000000000");
  });

  await pass("reject bad extension and oversized buffer", async () => {
    await assert.rejects(
      () => parseImportFile(Buffer.from("x"), "members.pdf"),
      /Unsupported file type/
    );
    const big = Buffer.alloc(IMPORT_MAX_FILE_BYTES + 1, 0x61);
    await assert.rejects(
      () => parseImportFile(big, "members.csv"),
      /maximum size/
    );
  });

  await pass("isAllowedImportMime rejects unknown types", () => {
    assert.equal(isAllowedImportMime("application/pdf"), false);
    assert.equal(isAllowedImportMime("text/csv"), true);
    assert.equal(
      isAllowedImportMime(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      ),
      true
    );
  });

  await pass("XLSX: OIB as text, serial date → ISO, formula uses cached result", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Members");
    ws.addRow([
      "Šifra",
      "Prezime i ime",
      "Datum Rođenja",
      "OIB",
      "E-mail",
    ]);

    const data = ws.addRow([
      "1001",
      "Horvat Ana",
      40983, // Excel serial for 2012-03-15
      "00000000000",
      "parent.ana@example.test",
    ]);
    // Force OIB + Šifra as text.
    data.getCell(1).value = "1001";
    data.getCell(1).numFmt = "@";
    data.getCell(3).numFmt = "yyyy-mm-dd";
    data.getCell(4).value = "00000000000";
    data.getCell(4).numFmt = "@";

    // Formula cell with cached result only (never evaluated by us).
    const formulaRow = ws.addRow([
      "1002",
      "Kovač Ivan",
      "2010-07-01",
      "11111111116",
      { formula: "A2", result: "cached@example.test" },
    ]);
    formulaRow.getCell(1).value = "1002";
    formulaRow.getCell(4).value = "11111111116";
    formulaRow.getCell(4).numFmt = "@";

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const sheet = await parseImportFile(buf, "synthetic.xlsx");
    assert.equal(sheet.format, "xlsx");
    assert.ok(sheet.rowCount >= 2);

    const r0 = sheet.rows[0]!;
    assert.equal(typeof r0["OIB"], "string");
    assert.equal(r0["OIB"], "00000000000");
    assert.equal(typeof r0["Šifra"], "string");
    assert.equal(r0["Šifra"], "1001");
    assert.equal(r0["Datum Rođenja"], "2012-03-15");

    const r1 = sheet.rows[1]!;
    assert.equal(r1["E-mail"], "cached@example.test");
    assert.equal(r1["Prezime i ime"], "Kovač Ivan");
  });

  await pass("XLSX empty workbook rejected", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Empty");
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    await assert.rejects(
      () => parseImportFile(buf, "empty.xlsx"),
      /empty|no usable|no header/i
    );
  });

  await pass("parseImportDate accepts slash/dash textual dates", () => {
    assert.equal(parseImportDate("15/05/2011"), "2011-05-15");
    assert.equal(parseImportDate("15-05-2011"), "2011-05-15");
    assert.equal(parseImportDate("2011/05/15"), "2011-05-15");
  });

  await pass("unparseable DOB is kept as raw text for validation", () => {
    const mapped = applyColumnMapping(
      { DOB: "not-a-date", Name: "Horvat Ana" },
      { date_of_birth: "DOB", last_name: "Name", first_name: "Name" }
    );
    assert.equal(mapped.date_of_birth, "not-a-date");
  });

  await pass("ime i prezime is not auto-mapped as surname-first combined", () => {
    const mapping = suggestColumnMapping(["Ime i prezime", "OIB"]);
    assert.equal(mapping.last_name, undefined);
    assert.equal(mapping.first_name, undefined);
  });

  await pass("separate Prezime/Ime columns do not run combined splitter", () => {
    const mapped = applyColumnMapping(
      { Prezime: "Horvat", Ime: "Ana" },
      { last_name: "Prezime", first_name: "Ime" }
    );
    assert.equal(mapped.last_name, "Horvat");
    assert.equal(mapped.first_name, "Ana");
    assert.equal(mapped.nameParse, null);
  });

  await pass("CSV leading blank line still finds header", () => {
    const csv = "\nŠifra,Prezime i ime\n1001,Horvat Ana\n";
    const sheet = parseCsvBuffer(Buffer.from(csv, "utf8"));
    assert.deepEqual(sheet.headers, ["Šifra", "Prezime i ime"]);
    assert.equal(sheet.rowCount, 1);
    assert.equal(sheet.rows[0]!["Prezime i ime"], "Horvat Ana");
    // Leading blank is record 1; header 2; data 3 — not dense index+2.
    assert.deepEqual(sheet.sourceRowNumbers, [3]);
  });

  await pass("CSV blank data rows keep original source row numbers", () => {
    const csv = "Šifra,Prezime i ime\n1001,Horvat Ana\n\n1002,Kovač Ivan\n";
    const sheet = parseCsvBuffer(Buffer.from(csv, "utf8"));
    assert.equal(sheet.rowCount, 2);
    assert.deepEqual(sheet.sourceRowNumbers, [2, 4]);
  });

  await pass("CSV quoted newlines stay in one record", () => {
    const csv =
      'Šifra,Adresa,Prezime i ime\n1001,"Ulica 1\nZagreb",Horvat Ana\n';
    const sheet = parseCsvBuffer(Buffer.from(csv, "utf8"));
    assert.equal(sheet.rowCount, 1);
    assert.equal(sheet.rows[0]!["Adresa"], "Ulica 1\nZagreb");
    assert.equal(sheet.rows[0]!["Prezime i ime"], "Horvat Ana");
  });

  await pass("unquoted mid-field quote does not merge following rows", () => {
    const csv =
      'Šifra,Prezime i ime\n1001,Horvat "Junior" Ana\n1002,Kovač Ivan\n';
    const sheet = parseCsvBuffer(Buffer.from(csv, "utf8"));
    assert.equal(sheet.rowCount, 2);
    assert.equal(sheet.rows[0]!["Prezime i ime"], 'Horvat "Junior" Ana');
    assert.equal(sheet.rows[1]!["Šifra"], "1002");
  });

  await pass("XLSX loads from Uint8Array without Node Buffer.from", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Members");
    ws.addRow(["Šifra", "Prezime i ime"]);
    ws.addRow(["1001", "Horvat Ana"]);
    const ab = await wb.xlsx.writeBuffer();
    const u8 = new Uint8Array(ab as ArrayBuffer);
    const sheet = await parseImportFile(u8, "members.xlsx");
    assert.equal(sheet.format, "xlsx");
    assert.equal(sheet.rows[0]!["Šifra"], "1001");
    assert.deepEqual(sheet.sourceRowNumbers, [2]);
  });

  await pass("XLSX skipped blank rows keep real worksheet row numbers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Members");
    ws.getRow(1).values = [undefined, "Šifra", "Prezime i ime"];
    ws.getRow(2).values = [undefined, "1001", "Horvat Ana"];
    // Leave row 3 empty; put next member on Excel row 4.
    ws.getRow(4).values = [undefined, "1002", "Kovač Ivan"];
    const ab = await wb.xlsx.writeBuffer();
    const sheet = await parseImportFile(
      new Uint8Array(ab as ArrayBuffer),
      "members.xlsx"
    );
    assert.equal(sheet.rowCount, 2);
    assert.deepEqual(sheet.sourceRowNumbers, [2, 4]);
  });

  await pass("live candidate workbook has the two approved identities and no invented OIB", async () => {
    const buf = readFileSync(
      join(
        process.cwd(),
        "app/dashboard/members/import/_lib/__fixtures__/wiz2-live-candidates.xlsx"
      )
    );
    const sheet = await parseImportFile(buf, "wiz2-live-candidates.xlsx");
    assert.equal(sheet.rowCount, 2);
    assert.deepEqual(sheet.headers, ["Prezime", "Ime", "Sifra"]);
    const mapping = suggestColumnMapping(sheet.headers);
    assert.equal(mapping.last_name, "Prezime");
    assert.equal(mapping.first_name, "Ime");
    assert.equal(mapping.external_code, "Sifra");
    assert.equal(mapping.oib, undefined);
    assert.equal(mapping.email, undefined);
    const mapped = sheet.rows.map((row) => applyColumnMapping(row, mapping));
    assert.deepEqual(
      mapped.map((row) => ({
        first_name: row.first_name,
        last_name: row.last_name,
        external_code: row.external_code,
        oib: row.oib ?? null,
        email: row.email ?? null,
      })),
      [
        {
          first_name: "Lara",
          last_name: "Izmislic",
          external_code: "WIZ2-TEST-003",
          oib: null,
          email: null,
        },
        {
          first_name: "Niko",
          last_name: "Probic",
          external_code: "WIZ2-TEST-004",
          oib: null,
          email: null,
        },
      ]
    );
    for (const row of mapped) {
      assert.equal(
        validateMappedRow(row).issues.some((issue) => issue.severity === "error"),
        false
      );
    }
  });

  console.log("\nAll parse tests passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
