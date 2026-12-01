import { activityNames, formatMinutes, isExtraSlotId } from '@diet/shared';
import type { jsPDF as JsPDF } from 'jspdf';
import { parseLocalDate } from './format';
import {
  BAND,
  capitalize,
  drawFooters,
  INK,
  LINE,
  lineH,
  MUTED,
  pdfSafe,
  periodLabel,
  WARN,
} from './pdf';
import type { Report, ReportDay, ReportMeal } from './report';

// A4 apaisado: caben unas tres semanas por página.
const M = 10;
const SIZE = 7;
const PAD = 1.2;
/** Líneas máximas por celda; lo que sobra se corta con "…". */
const MAX_LINES = 4;
/** Líneas máximas de los registros fuera de horario dentro de una celda, y de la nota del día. */
const MAX_EXTRA_LINES = 3;
const HEADER_H = 6;
const WEEKEND: [number, number, number] = [248, 247, 243];
const MISSING: [number, number, number] = [243, 241, 236];

type Rgb = [number, number, number];

interface Cell {
  lines: string[];
  color?: Rgb;
  italic?: boolean;
  bold?: boolean;
  fill?: Rgb;
  /** Líneas adicionales debajo, con su propio estilo. */
  more?: { lines: string[]; color: Rgb; bold?: boolean };
}

interface Column {
  title: string;
  /** Ancho fijo (mm) o, si no, peso para repartir el sobrante. */
  width?: number;
  weight?: number;
  cell: (day: ReportDay, w: number) => Cell;
}

const dayFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/**
 * Tabla compacta: una fila por día y una columna por comida, con varias
 * semanas por página. Sin fotos: solo se indica si la toma tenía.
 */
export async function renderTablePdf(report: Report): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc: JsPDF = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: 'landscape',
    compress: true,
  });
  doc.setProperties({
    title: `Diario de comidas ${report.from} a ${report.to} (tabla)`,
    creator: 'Diario de comidas',
  });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const bottom = pageH - 11;
  const contentW = pageW - 2 * M;

  /** Corta el texto en líneas del ancho dado, con "…" si no cabe en `max`. */
  const wrap = (s: string, width: number, max = MAX_LINES): string[] => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(SIZE);
    const lines = doc.splitTextToSize(pdfSafe(s), width) as string[];
    if (lines.length <= max) return lines;
    const kept = lines.slice(0, max);
    let last = `${kept[max - 1]}…`;
    while (last.length > 1 && doc.getTextWidth(last) > width) last = `${last.slice(0, -2)}…`;
    kept[max - 1] = last;
    return kept;
  };

  const columns = buildColumns(report, wrap);
  const fixed = columns.reduce((n, c) => n + (c.width ?? 0), 0);
  const weights = columns.reduce((n, c) => n + (c.width ? 0 : (c.weight ?? 1)), 0);
  const widths = columns.map((c) => c.width ?? ((contentW - fixed) * (c.weight ?? 1)) / weights);

  // Cabecera de la primera página
  let y = M;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text('Diario de comidas', M, y, { baseline: 'top' });
  const titleW = doc.getTextWidth('Diario de comidas');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(capitalize(periodLabel(report.from, report.to)), M + titleW + 4, y + 1, {
    baseline: 'top',
  });
  y += 6.5;
  doc.setFontSize(8.5);
  doc.text(pdfSafe(summaryLine(report)), M, y, { baseline: 'top' });
  y += 6;

  const drawHeader = () => {
    doc.setFillColor(...BAND);
    doc.rect(M, y, contentW, HEADER_H, 'F');
    let x = M;
    columns.forEach((c, i) => {
      const w = widths[i] ?? 0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...INK);
      doc.text(pdfSafe(c.title), x + PAD, y + 1.4, { baseline: 'top', maxWidth: w - 2 * PAD });
      x += w;
    });
    y += HEADER_H;
  };
  drawHeader();

  let prevWeekday: number | null = null;
  for (const day of report.days) {
    const cells = columns.map((c, i) => c.cell(day, (widths[i] ?? 0) - 2 * PAD));
    const lines = Math.max(1, ...cells.map((c) => c.lines.length + (c.more?.lines.length ?? 0)));
    const rowH = lines * lineH(SIZE) + 2 * PAD;
    // La nota del día, si la hay, va en una línea a todo lo ancho bajo la fila.
    const noteX = M + (widths[0] ?? 0);
    const noteLines =
      report.options.notes && day.notes
        ? wrap(`Nota: ${day.notes}`, M + contentW - noteX - 2 * PAD, MAX_EXTRA_LINES)
        : [];
    const noteH = noteLines.length ? noteLines.length * lineH(SIZE) + 2 * PAD : 0;

    let newPage = false;
    if (y + rowH + noteH > bottom) {
      doc.addPage();
      y = M;
      drawHeader();
      newPage = true;
    }

    const weekday = parseLocalDate(day.date).getDay();
    const weekend = weekday === 0 || weekday === 6;
    let x = M;
    cells.forEach((cell, i) => {
      const w = widths[i] ?? 0;
      const fill = cell.fill ?? (weekend ? WEEKEND : undefined);
      if (fill) {
        doc.setFillColor(...fill);
        doc.rect(x, y, w, rowH, 'F');
      }
      if (cell.lines.length) {
        doc.setFont('helvetica', cell.bold ? 'bold' : cell.italic ? 'italic' : 'normal');
        doc.setFontSize(SIZE);
        doc.setTextColor(...(cell.color ?? INK));
        doc.text(cell.lines, x + PAD, y + PAD, { baseline: 'top', lineHeightFactor: 1.3 });
      }
      if (cell.more?.lines.length) {
        doc.setFont('helvetica', cell.more.bold ? 'bold' : 'normal');
        doc.setFontSize(SIZE);
        doc.setTextColor(...cell.more.color);
        doc.text(cell.more.lines, x + PAD, y + PAD + cell.lines.length * lineH(SIZE), {
          baseline: 'top',
          lineHeightFactor: 1.3,
        });
      }
      x += w;
    });

    // Separadores: línea fina entre días y más marcada al empezar la semana.
    const weekStart = weekday === 1 && prevWeekday !== null && !newPage;
    doc.setDrawColor(...(weekStart ? MUTED : LINE));
    doc.setLineWidth(weekStart ? 0.4 : 0.15);
    doc.line(M, y, M + contentW, y);
    x = M;
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.15);
    for (const w of widths.slice(0, -1)) {
      x += w;
      doc.line(x, y, x, y + rowH);
    }
    y += rowH;

    if (noteH) {
      if (weekend) {
        doc.setFillColor(...WEEKEND);
        doc.rect(M, y, contentW, noteH, 'F');
      }
      doc.setDrawColor(...LINE);
      doc.line(noteX, y, M + contentW, y);
      doc.line(noteX, y, noteX, y + noteH);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(SIZE);
      doc.setTextColor(...INK);
      doc.text(noteLines, noteX + PAD, y + PAD, { baseline: 'top', lineHeightFactor: 1.3 });
      y += noteH;
    }
    prevWeekday = weekday;
  }
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.15);
  doc.line(M, y, M + contentW, y);

  drawFooters(doc, report);
  return doc.output('blob');
}

function summaryLine(report: Report): string {
  const t = report.totals;
  const num1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  return [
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
}

/** Texto de una toma en la tabla, indicando si se hizo fuera de casa. */
function mealText(m: ReportMeal): string {
  const text = m.description || 'Solo foto';
  return m.ateOut ? `${text} (fuera de casa)` : text;
}

function buildColumns(
  report: Report,
  wrap: (s: string, width: number, max?: number) => string[],
): Column[] {
  const { options, days } = report;

  // Una columna por comida configurada que aparezca en el periodo, por hora.
  const slots = new Map<string, { name: string; time: string }>();
  for (const d of days) {
    for (const m of d.meals) {
      if (!isExtraSlotId(m.slotId) && !slots.has(m.slotId)) {
        slots.set(m.slotId, { name: m.slotName, time: m.time });
      }
    }
  }
  const sorted = [...slots].sort(([, a], [, b]) => a.time.localeCompare(b.time));
  const slotCols: Column[] = sorted.map(([id, s], k) => {
    // Lo de fuera de horario va en la celda de la comida a la que sigue por hora
    // (lo anterior a la primera comida, en la primera).
    const from = k === 0 ? '' : s.time;
    const to = sorted[k + 1]?.[1].time ?? '99:99';
    return {
      title: s.name,
      cell: (day, w) => {
        const extras = day.meals.filter((x) => x.extra && x.time >= from && x.time < to);
        const extraLines = extras
          .flatMap((x) => wrap(`+ ${x.time} ${x.slotName}: ${mealText(x)}`, w, MAX_EXTRA_LINES))
          .slice(0, MAX_EXTRA_LINES);
        const more = extraLines.length ? { lines: extraLines, color: MUTED } : undefined;
        const m = day.meals.find((x) => x.slotId === id);
        // Esa comida no existía ese día.
        if (!m) return { lines: [], fill: MISSING, more };
        if (!m.logged) return { lines: ['–'], color: MUTED, more };
        return { lines: wrap(mealText(m), w), italic: !m.description, more };
      },
    };
  });

  const cols: Column[] = [
    {
      title: 'Día',
      width: 19,
      cell: (day) => ({
        lines: [capitalize(dayFmt.format(parseLocalDate(day.date)).replace(/\./g, ''))],
        bold: true,
      }),
    },
    ...slotCols,
  ];

  if (options.exercise) {
    cols.push({
      title: 'Actividad',
      width: 32,
      cell: (day, w) => {
        const acts = activityNames(day.activities ?? []);
        if (!acts.length && !day.exercise && !day.exerciseMinutes) return { lines: [] };
        let s = acts.join(', ') || 'Ejercicio';
        if (day.exerciseMinutes) s += ` (${formatMinutes(day.exerciseMinutes)})`;
        if (day.exercise) s += `: ${day.exercise}`;
        return { lines: wrap(s, w) };
      },
    });
  }

  if (options.wellbeing) {
    const scale = (v: number | undefined): Cell =>
      v ? { lines: [`${v}/5`], color: v >= 4 ? WARN : INK } : { lines: [] };
    cols.push(
      { title: 'Estrés', width: 11, cell: (day) => scale(day.stress) },
      { title: 'Trabajo', width: 12, cell: (day) => scale(day.workload) },
    );
  }

  return cols;
}
