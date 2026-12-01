import type { jsPDF as JsPDF } from 'jspdf';
import { parseLocalDate } from './format';
import { dayDetails, type Report } from './report';

/** Imagen lista para incrustar en el PDF (JPEG). */
export interface PdfImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export type ImageLoader = (photoId: string) => Promise<PdfImage | null>;

// ─── Utilidades de texto ─────────────────────────────────────────────────────

// Las fuentes estándar de PDF usan WinAnsi: se conservan los caracteres latinos
// y la tipografía habitual; el resto (emojis, símbolos) se elimina.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
export function pdfSafe(text: string): string {
  return Array.from(text.normalize('NFC'))
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return (
        (c >= 0x20 && c <= 0x7e) ||
        (c >= 0xa0 && c <= 0xff) ||
        WIN_ANSI_EXTRA.has(ch) ||
        ch === '\n'
      );
    })
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const longFmt = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const shortFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const num1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function periodLabel(from: string, to: string): string {
  const a = parseLocalDate(from);
  const b = parseLocalDate(to);
  if (from === to) return longFmt.format(a);
  return `${shortFmt.format(a)} – ${longFmt.format(b)}`;
}

// ─── Maquetación ─────────────────────────────────────────────────────────────

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15;
const BOTTOM = PAGE_H - 16;
const CONTENT_W = PAGE_W - 2 * M;
const PHOTO_W = 42;
const PHOTO_MAX_H = 32;
const TIME_COL = 14;

export const INK: [number, number, number] = [31, 30, 29];
export const MUTED: [number, number, number] = [107, 106, 101];
export const LINE: [number, number, number] = [229, 227, 220];
export const BAND: [number, number, number] = [239, 237, 230];
export const OK: [number, number, number] = [59, 109, 17];
export const WARN: [number, number, number] = [133, 79, 11];

export const lineH = (pt: number) => pt * 0.3528 * 1.3;

/** Genera el PDF del informe. jsPDF se carga bajo demanda para no engordar la app. */
export async function renderReportPdf(report: Report, loadImage: ImageLoader): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc: JsPDF = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `Diario de comidas ${report.from} a ${report.to}`,
    creator: 'Diario de comidas',
  });

  let y = M;
  /** Día en curso, para repetir su cabecera si continúa en otra página. */
  let currentDay: string | null = null;
  const ensure = (h: number) => {
    if (y + h <= BOTTOM) return;
    doc.addPage();
    y = M;
    if (currentDay) {
      text(`${currentDay} (continuación)`, M + 2, { size: 9.5, bold: true, color: MUTED });
      y += 6;
    }
  };
  const text = (
    s: string,
    x: number,
    opts: {
      size?: number;
      bold?: boolean;
      italic?: boolean;
      color?: [number, number, number];
    } = {},
  ) => {
    const style = opts.bold ? 'bold' : opts.italic ? 'italic' : 'normal';
    doc.setFont('helvetica', style);
    doc.setFontSize(opts.size ?? 10);
    doc.setTextColor(...(opts.color ?? INK));
    doc.text(s, x, y, { baseline: 'top' });
  };
  const wrap = (s: string, width: number, size: number): string[] => {
    doc.setFontSize(size);
    return doc.splitTextToSize(pdfSafe(s), width) as string[];
  };

  // Cabecera
  text('Diario de comidas', M, { size: 18, bold: true });
  y += 9;
  text(capitalize(periodLabel(report.from, report.to)), M, { size: 11, color: MUTED });
  y += 8;

  const t = report.totals;
  const summary = [
    `Comidas registradas: ${t.meals} de ${t.expected}`,
    `Días completos: ${t.completeDays} de ${report.days.length}`,
    ...(t.ateOut ? [`Fuera de casa: ${t.ateOut} ${t.ateOut === 1 ? 'comida' : 'comidas'}`] : []),
    ...(report.options.exercise
      ? [`Actividad física: ${t.activeDays} ${t.activeDays === 1 ? 'día' : 'días'}`]
      : []),
    ...(report.options.wellbeing && t.avgStress
      ? [`Estrés medio: ${num1.format(t.avgStress)}/5`]
      : []),
    ...(report.options.wellbeing && t.avgWorkload
      ? [`Trabajo medio: ${num1.format(t.avgWorkload)}/5`]
      : []),
  ].join('   ·   ');
  const summaryLines = wrap(summary, CONTENT_W - 8, 9.5);
  const boxH = summaryLines.length * lineH(9.5) + 6;
  doc.setFillColor(...BAND);
  doc.roundedRect(M, y, CONTENT_W, boxH, 2, 2, 'F');
  y += 3;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  doc.text(summaryLines, M + 4, y, { baseline: 'top', lineHeightFactor: 1.3 });
  y += boxH + 3;

  // Días
  for (const day of report.days) {
    const details = dayDetails(day);
    const detailLines = details.length ? wrap(details.join('  ·  '), CONTENT_W - 4, 9) : [];

    const nothingLogged = !day.meals.some((m) => m.logged);
    // Prepara las filas (con sus fotos) antes de dibujar, para conocer su altura.
    const rows = await Promise.all(
      (nothingLogged ? [] : day.meals).map(async (meal) => {
        const img = meal.photoId ? await loadImage(meal.photoId) : null;
        const textW = CONTENT_W - TIME_COL - (img ? PHOTO_W + 4 : 2);
        const desc = wrap(
          meal.logged ? meal.description || 'Solo foto' : 'Sin registrar',
          textW,
          10,
        );
        const scale = img ? Math.min(PHOTO_W / img.width, PHOTO_MAX_H / img.height) : 0;
        const photoW = img ? img.width * scale : 0;
        const photoH = img ? img.height * scale : 0;
        const rowH = Math.max(lineH(10) + desc.length * lineH(10), photoH) + 3;
        return { meal, img, desc, photoW, photoH, rowH };
      }),
    );

    // Mantiene la cabecera del día junto a su primera comida.
    currentDay = null;
    ensure(13.5 + detailLines.length * lineH(9) + (rows[0]?.rowH ?? 8) + 1.5);
    y += 4;

    const dayTitle = capitalize(dayFmt.format(parseLocalDate(day.date)));
    doc.setFillColor(...BAND);
    doc.rect(M, y, CONTENT_W, 8, 'F');
    y += 2;
    text(dayTitle, M + 2, { size: 11, bold: true });
    currentDay = dayTitle;
    const progress = `${day.done}/${day.total}`;
    doc.setFontSize(10);
    const color = day.total && day.done === day.total ? OK : day.done ? WARN : MUTED;
    text(progress, M + CONTENT_W - 2 - doc.getTextWidth(progress), { size: 10, bold: true, color });
    y += 6 + 1.5;

    if (detailLines.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(detailLines, M + 2, y, { baseline: 'top', lineHeightFactor: 1.3 });
      y += detailLines.length * lineH(9) + 1;
    }

    // Un día sin nada registrado ocupa una sola línea.
    if (nothingLogged) {
      y += 1.5;
      text('Sin comidas registradas', M + TIME_COL, { size: 10, italic: true, color: MUTED });
      y += lineH(10) + 1.5;
    }

    for (const { meal, img, desc, photoW, photoH, rowH } of rows) {
      ensure(rowH + 1.5);
      y += 1.5;

      const top = y;
      text(meal.time, M + 2, { size: 9, color: MUTED });
      const name = pdfSafe(meal.extra ? `${meal.slotName} (fuera de horario)` : meal.slotName);
      text(name, M + TIME_COL, { size: 10, bold: true });
      if (meal.ateOut) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        text('  ·  Fuera de casa', M + TIME_COL + doc.getTextWidth(name), {
          size: 9,
          color: MUTED,
        });
      }
      y += lineH(10);
      doc.setFont('helvetica', meal.logged && meal.description ? 'normal' : 'italic');
      doc.setFontSize(10);
      doc.setTextColor(...(meal.logged && meal.description ? INK : MUTED));
      doc.text(desc, M + TIME_COL, y, { baseline: 'top', lineHeightFactor: 1.3 });

      if (img) {
        doc.addImage(img.data, 'JPEG', M + CONTENT_W - photoW, top, photoW, photoH);
      }
      y = top + rowH;
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.2);
      doc.line(M + TIME_COL, y - 1, M + CONTENT_W, y - 1);
    }

    if (day.notes) {
      const lines = wrap(`Notas: ${day.notes}`, CONTENT_W - 4, 9.5);
      ensure(lines.length * lineH(9.5) + 3);
      y += 1;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(lines, M + 2, y, { baseline: 'top', lineHeightFactor: 1.3 });
      y += lines.length * lineH(9.5) + 1;
    }
  }

  drawFooters(doc, report);
  return doc.output('blob');
}

/** Pie con el periodo y "Página X de N" en todas las páginas. */
export function drawFooters(doc: JsPDF, report: Pick<Report, 'from' | 'to'>) {
  const pages = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const landscape = w > h;
  const margin = landscape ? 10 : M;
  const footerY = landscape ? h - 6 : h - 9;
  const footer = `Diario de comidas · ${periodLabel(report.from, report.to)}`;
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafe(footer), margin, footerY);
    const p = `Página ${i} de ${pages}`;
    doc.text(p, w - margin - doc.getTextWidth(p), footerY);
  }
}

/** Convierte una foto guardada (WebP) en JPEG reducido para el PDF. */
export async function photoToPdfImage(blob: Blob, maxPx = 900): Promise<PdfImage | null> {
  if (!blob.size) return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.78));
    if (!jpeg) return null;
    return { data: new Uint8Array(await jpeg.arrayBuffer()), width: w, height: h };
  } finally {
    bitmap.close();
  }
}
