import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal, updateDayLog } from '../db/repo';
import { pdfSafe, periodLabel, renderReportPdf } from './pdf';
import { renderTablePdf } from './pdfTable';
import { buildReport, DEFAULT_REPORT_OPTIONS, dayDetails, reportFileName } from './report';

let db: DietDB;
beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

async function seed() {
  const slots = await listCurrentSlots(db, '2026-11-23');
  for (const s of slots) {
    await saveMeal(db, { date: '2026-11-23', slotId: s.id, description: `${s.name} del lunes` });
  }
  await saveMeal(db, {
    date: '2026-11-24',
    slotId: slots[0]!.id,
    description: '',
    photo: { blob: new Blob(['x']), thumb: new Blob(['y']) },
  });
  await updateDayLog(db, '2026-11-23', {
    gym: true,
    exercise: 'Pierna',
    exerciseMinutes: 45,
    stress: 2,
    workload: 4,
    notes: 'Mucha hambre por la tarde',
  });
  await updateDayLog(db, '2026-11-24', { stress: 4 });
}

describe('buildReport', () => {
  it('intercala los registros fuera de horario sin contarlos en el progreso', async () => {
    const { newExtraSlotId } = await import('../db/repo');
    const [slot] = await listCurrentSlots(db, '2026-11-23');
    await saveMeal(db, { date: '2026-11-23', slotId: slot!.id, description: 'Avena' });
    await saveMeal(db, {
      date: '2026-11-23',
      slotId: newExtraSlotId(),
      description: 'Almendras',
      extra: { name: 'Picoteo', time: '12:40' },
      ateOut: true,
    });
    const r = await buildReport(db, '2026-11-23', '2026-11-23', DEFAULT_REPORT_OPTIONS);
    const [day] = r.days;
    expect(day?.meals.map((m) => [m.time, m.slotName, !!m.extra])).toEqual([
      ['08:00', 'Desayuno', false],
      ['11:00', 'Media mañana', false],
      ['12:40', 'Picoteo', true],
      ['14:00', 'Comida', false],
      ['17:30', 'Merienda', false],
      ['21:00', 'Cena', false],
    ]);
    expect([day?.done, day?.total]).toEqual([1, 5]);
    expect(day?.meals.filter((m) => m.ateOut).map((m) => m.slotName)).toEqual(['Picoteo']);
    expect(r.totals.ateOut).toBe(1);
    const blob = await renderReportPdf(r, async () => null);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('incluye todos los días del rango, también los vacíos', async () => {
    await seed();
    const r = await buildReport(db, '2026-11-23', '2026-11-25', DEFAULT_REPORT_OPTIONS);
    expect(r.days.map((d) => [d.date, d.done, d.total])).toEqual([
      ['2026-11-23', 5, 5],
      ['2026-11-24', 1, 5],
      ['2026-11-25', 0, 5],
    ]);
    expect(r.totals).toMatchObject({
      meals: 6,
      expected: 15,
      photos: 1,
      completeDays: 1,
      activeDays: 1,
      avgStress: 3,
      avgWorkload: 4,
    });
    expect(r.days[0]?.meals[0]).toMatchObject({
      slotName: 'Desayuno',
      time: '08:00',
      logged: true,
      description: 'Desayuno del lunes',
    });
    expect(r.days[2]?.meals.every((m) => !m.logged)).toBe(true);
  });

  it('omite las secciones desactivadas', async () => {
    await seed();
    const r = await buildReport(db, '2026-11-23', '2026-11-24', {
      photos: false,
      exercise: false,
      wellbeing: false,
      notes: false,
    });
    const [mon, tue] = r.days;
    expect(mon).not.toHaveProperty('activities');
    expect(mon).not.toHaveProperty('stress');
    expect(mon).not.toHaveProperty('notes');
    expect(tue?.meals[0]?.photoId).toBeUndefined();
    expect(r.totals.photos).toBe(0);
  });

  it('rechaza rangos invertidos', async () => {
    await expect(
      buildReport(db, '2026-11-25', '2026-11-23', DEFAULT_REPORT_OPTIONS),
    ).rejects.toThrow();
  });
});

describe('formato', () => {
  it('dayDetails resume ejercicio y bienestar', () => {
    expect(
      dayDetails({
        date: '2026-11-23',
        meals: [],
        done: 0,
        total: 0,
        activities: ['gym', 'run'],
        exercise: 'Pierna',
        exerciseMinutes: 45,
        stress: 2,
        workload: 4,
      }),
    ).toEqual(['Gimnasio, Correr (45 min): Pierna', 'Estrés 2/5 (bajo)', 'Trabajo 4/5 (intenso)']);
  });

  it('pdfSafe conserva acentos y quita emojis', () => {
    expect(pdfSafe('Café con leche ¡rico! – 2€ 🥐✅')).toBe('Café con leche ¡rico! – 2€');
  });

  it('periodLabel y nombre de archivo', () => {
    expect(periodLabel('2026-11-23', '2026-11-29')).toBe('23 nov – 29 de noviembre de 2026');
    expect(reportFileName({ from: '2026-11-23', to: '2026-11-29' })).toBe(
      'diario-comidas_2026-11-23_2026-11-29.pdf',
    );
    expect(reportFileName({ from: '2026-11-23', to: '2026-11-29' }, 'table')).toBe(
      'diario-comidas_2026-11-23_2026-11-29_tabla.pdf',
    );
  });
});

describe('renderReportPdf', () => {
  it('genera un PDF válido de varias páginas', async () => {
    await seed();
    const r = await buildReport(db, '2026-11-01', '2026-11-25', DEFAULT_REPORT_OPTIONS);
    const loader = vi.fn(async () => null);
    const blob = await renderReportPdf(r, loader);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const head = new TextDecoder().decode(bytes.slice(0, 5));
    expect(head).toBe('%PDF-');
    const body = new TextDecoder('latin1').decode(bytes);
    expect(Number(/\/Count (\d+)/.exec(body)?.[1])).toBeGreaterThan(1);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

describe('renderTablePdf', () => {
  it('cabe en pocas páginas apaisadas: varias semanas por hoja', async () => {
    await seed();
    const r = await buildReport(db, '2026-10-01', '2026-11-25', DEFAULT_REPORT_OPTIONS);
    expect(r.days).toHaveLength(56);
    const blob = await renderTablePdf(r);
    const body = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
    expect(body.startsWith('%PDF-')).toBe(true);
    // 8 semanas en 3 hojas como mucho, y en horizontal (ancho > alto).
    const pages = Number(/\/Count (\d+)/.exec(body)?.[1]);
    expect(pages).toBeGreaterThan(1);
    expect(pages).toBeLessThanOrEqual(3);
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(body);
    expect(Number(box?.[1])).toBeGreaterThan(Number(box?.[2]));
  });
});
