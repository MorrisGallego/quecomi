import { DietDB } from '../db/db';
import {
  getDayLog,
  getSettings,
  listCurrentSlots,
  saveMeal,
  updateDayLog,
  updateSettings,
} from '../db/repo';
import { base64ToBytes, bytesToBase64, createBackup, importBackup, parseBackup } from './backup';

const dbs: DietDB[] = [];
async function newDb() {
  const db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
  dbs.push(db);
  return db;
}
afterEach(async () => {
  await Promise.all(dbs.splice(0).map((d) => d.delete()));
});

describe('base64', () => {
  it('ida y vuelta con bytes arbitrarios y tamaños grandes', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 31) % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});

describe('copia de seguridad', () => {
  it('exporta e importa en otro dispositivo', async () => {
    const a = await newDb();
    const [slot] = await listCurrentSlots(a, '2026-11-30');
    await saveMeal(a, { date: '2026-11-30', slotId: slot!.id, description: 'Avena' });
    await updateDayLog(a, '2026-11-30', { gym: true, stress: 3 });
    await updateSettings(a, { reminderDelayMin: 15 });

    const json = JSON.stringify(await createBackup(a));
    const b = await newDb();
    const result = await importBackup(b, parseBackup(json));

    expect(result.imported).toBeGreaterThan(0);
    const entries = await b.entries.toArray();
    expect(entries.map((e) => e.description)).toEqual(['Avena']);
    expect(await getDayLog(b, '2026-11-30')).toMatchObject({ gym: true, stress: 3 });
    expect((await getSettings(b)).reminderDelayMin).toBe(15);
  });

  it('importar dos veces no duplica y gana la versión más reciente', async () => {
    const a = await newDb();
    const [slot] = await listCurrentSlots(a, '2026-11-30');
    await saveMeal(a, { date: '2026-11-30', slotId: slot!.id, description: 'Antigua' });
    const backup = parseBackup(JSON.stringify(await createBackup(a)));

    await new Promise((r) => setTimeout(r, 5));
    await saveMeal(a, { date: '2026-11-30', slotId: slot!.id, description: 'Nueva' });

    const first = await importBackup(a, backup);
    expect(first.imported).toBe(0);
    expect((await a.entries.toArray())[0]?.description).toBe('Nueva');
    expect(await a.entries.count()).toBe(1);
  });

  it('en un dispositivo nuevo sustituye las comidas por defecto en vez de duplicarlas', async () => {
    const a = await newDb();
    const b = await newDb();
    const before = await listCurrentSlots(b, '2026-11-30');
    await importBackup(b, parseBackup(JSON.stringify(await createBackup(a))));
    const after = await listCurrentSlots(b, '2026-11-30');
    expect(after.map((s) => s.name)).toEqual(before.map((s) => s.name));
    expect(after.map((s) => s.id)).toEqual(
      (await listCurrentSlots(a, '2026-11-30')).map((s) => s.id),
    );
  });

  it('resuelve el mismo hueco registrado en dos dispositivos quedándose con el más reciente', async () => {
    const a = await newDb();
    const backupA = parseBackup(JSON.stringify(await createBackup(a)));
    const b = await newDb();
    await importBackup(b, backupA); // b comparte las franjas de a
    const [slot] = await listCurrentSlots(a, '2026-11-30');

    await saveMeal(b, { date: '2026-11-30', slotId: slot!.id, description: 'En B (antes)' });
    await new Promise((r) => setTimeout(r, 5));
    await saveMeal(a, { date: '2026-11-30', slotId: slot!.id, description: 'En A (después)' });

    await importBackup(b, parseBackup(JSON.stringify(await createBackup(a))));
    const rows = await b.entries.where({ date: '2026-11-30', slotId: slot!.id }).toArray();
    expect(rows.map((r) => r.description)).toEqual(['En A (después)']);

    // Y al revés, una copia más antigua no pisa el registro nuevo.
    const result = await importBackup(a, parseBackup(JSON.stringify(await createBackup(b))));
    expect(result.imported).toBe(0);
  });

  it('rechaza archivos que no son copias', () => {
    expect(() => parseBackup('no es json')).toThrow('no es una copia válida');
    expect(() => parseBackup('{"format":"otra-cosa"}')).toThrow('Diario de comidas');
    expect(() => parseBackup('{"format":"diet-tracker-backup","version":99}')).toThrow('más nueva');
  });

  it('descarta registros mal formados', () => {
    const b = parseBackup(
      JSON.stringify({
        format: 'diet-tracker-backup',
        version: 1,
        slots: [{ id: 'x', name: 'A', time: '08:00', updatedAt: 1 }, { id: 'roto' }],
        entries: [],
        dayLogs: [],
        settings: null,
        photos: [{ id: 'p', updatedAt: 1, blob: 'no' }],
      }),
    );
    expect(b.slots).toHaveLength(1);
    expect(b.photos).toHaveLength(0);
  });
});
