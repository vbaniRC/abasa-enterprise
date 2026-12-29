/**
 * C6 PDF export. The document is drawn from the shared report model with an
 * embedded DejaVu font so Croatian characters remain readable.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import type { CoachReportDocument } from "@/app/dashboard/coaches/_lib/coach-reports";
import { coachReportMessages } from "@/app/dashboard/coaches/_lib/coach-reports-i18n";

const MARGIN = 36;
const FONT_SIZE = 8;
const HEADER_SIZE = 14;
const ROW_GAP = 3;

function fontBytes(fileName: string) {
  return readFileSync(
    join(process.cwd(), "app/dashboard/coaches/_lib/fonts", fileName)
  );
}

function wrapText(text: string, font: PDFFont, size: number, width: number) {
  const words = (text || "—").split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    if (font.widthOfTextAtSize(word, size) <= width) {
      current = word;
      continue;
    }
    let chunk = "";
    for (const char of word) {
      const candidate = chunk + char;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        chunk = candidate;
      } else {
        if (chunk) lines.push(chunk);
        chunk = char;
      }
    }
    current = chunk;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ["—"];
}

export async function buildCoachReportPdf(
  document: CoachReportDocument,
  locale?: string | null,
  terminology?: string | null
): Promise<Uint8Array> {
  const copy = coachReportMessages(locale, terminology);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(fontBytes("DejaVuSans.ttf"), { subset: true });
  const bold = await pdf.embedFont(fontBytes("DejaVuSans-Bold.ttf"), { subset: true });
  pdf.setTitle(`${document.clubName} — ${document.title}`);
  pdf.setCreator("ABASA");

  const pageSize: [number, number] = document.landscape ? [841.89, 595.28] : [595.28, 841.89];
  let page = pdf.addPage(pageSize);
  let y = pageSize[1] - MARGIN;
  const contentWidth = pageSize[0] - MARGIN * 2;

  const addPage = () => {
    page = pdf.addPage(pageSize);
    y = pageSize[1] - MARGIN;
  };

  const ensure = (height: number) => {
    if (y - height < MARGIN + 18) addPage();
  };

  const drawLine = (text: string, font: PDFFont, size: number, color = rgb(0.08, 0.13, 0.11)) => {
    const lines = wrapText(text, font, size, contentWidth);
    for (const line of lines) {
      ensure(size + 4);
      page.drawText(line, { x: MARGIN, y: y - size, size, font, color });
      y -= size + 4;
    }
  };

  drawLine("ABASA", bold, 10, rgb(0.04, 0.29, 0.2));
  drawLine(document.title, bold, HEADER_SIZE, rgb(0.04, 0.29, 0.2));
  if (document.banner) drawLine(document.banner, bold, 11, rgb(0.45, 0.2, 0.05));
  drawLine(`${copy.organization}: ${document.clubName}`, regular, 9);
  drawLine(`${copy.period}: ${document.periodLabel}`, regular, 9);
  drawLine(`${copy.timeZone}: ${document.timeZone}`, regular, 9);
  drawLine(`${copy.generatedAt}: ${document.generatedAt}`, regular, 9);
  for (const item of document.summary) {
    drawLine(`${item.label}: ${item.value}`, regular, 9);
  }
  for (const note of document.notes) drawLine(note, regular, 9);
  if (document.emptyMessage) drawLine(document.emptyMessage, regular, 9);
  y -= 6;

  for (const table of document.tables) {
    drawLine(table.name, bold, 11, rgb(0.04, 0.29, 0.2));
    const columnWidth = contentWidth / Math.max(table.columns.length, 1);
    const headerLines = table.columns.map((column) =>
      wrapText(column.label, bold, FONT_SIZE, columnWidth - 6)
    );
    const headerLineCount = Math.max(...headerLines.map((lines) => lines.length), 1);
    const headerHeight = headerLineCount * (FONT_SIZE + ROW_GAP) + 8;
    const drawHeader = (target: PDFPage) => {
      let x = MARGIN;
      target.drawRectangle({
        x: MARGIN,
        y: y - headerHeight,
        width: contentWidth,
        height: headerHeight,
        color: rgb(0.93, 0.96, 0.94),
      });
      headerLines.forEach((lines) => {
        lines.forEach((line, index) => {
          target.drawText(line, {
            x: x + 3,
            y: y - FONT_SIZE - 2 - index * (FONT_SIZE + ROW_GAP),
            size: FONT_SIZE,
            font: bold,
            color: rgb(0.04, 0.29, 0.2),
          });
        });
        x += columnWidth;
      });
      y -= headerHeight + 2;
    };

    ensure(28);
    drawHeader(page);

    const rows = table.rows.length > 0 ? table.rows : [];
    if (rows.length === 0) {
      drawLine(document.emptyMessage || copy.empty, regular, FONT_SIZE);
    }
    for (const row of rows) {
      const wrapped = table.columns.map((column) =>
        wrapText(row[column.key]?.text || "—", regular, FONT_SIZE, columnWidth - 6)
      );
      const lineCount = Math.max(...wrapped.map((lines) => lines.length), 1);
      const rowHeight = lineCount * (FONT_SIZE + ROW_GAP) + 4;
      if (y - rowHeight < MARGIN + 18) {
        addPage();
        drawHeader(page);
      }
      let x = MARGIN;
      wrapped.forEach((lines) => {
        lines.forEach((line, index) => {
          page.drawText(line, {
            x: x + 3,
            y: y - FONT_SIZE - index * (FONT_SIZE + ROW_GAP),
            size: FONT_SIZE,
            font: regular,
            color: rgb(0.08, 0.13, 0.11),
          });
        });
        x += columnWidth;
      });
      y -= rowHeight;
    }
    y -= 8;
  }

  const pages = pdf.getPages();
  pages.forEach((item, index) => {
    const label = `${document.classification}  ·  ${copy.page} ${index + 1}/${pages.length}`;
    item.drawText(label, {
      x: MARGIN,
      y: 18,
      size: 8,
      font: regular,
      color: rgb(0.25, 0.29, 0.27),
    });
  });

  return pdf.save();
}
