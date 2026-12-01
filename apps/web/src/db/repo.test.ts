import { DietDB } from './db';
import {
  deleteMeal,
  entriesForDate,
  getDayLog,
  listCurrentSlots,
  listHistory,
  saveMeal,
  slotStatus,
  updateDayLog,
} from './repo';

const D = '2026-11-30';
let db: DietDB;

beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

const photo = () => ({ blob: new Blob(['big']), thumb: new Blob(['small']) });

describe('slots', () => {
  it('crea 5 franjas por defecto ordenadas', async () => {
    const slots = await listCurrentSlots(db, D);
    expect(slots.map((s) => s.name)).toEqual([
      'Desayuno',
      'Media mañana',
      'Comida',
      'Merienda',
      'Cena',
    ]);
  });
});

describe('saveMeal / deleteMeal', () => {
  it('crea y luego actualiza el mismo registro de la franja', async () => {
    const [slot] = await listCurrentSlots(db, D);
    const a = await saveMeal(db, { date: D, slotId: slot!.id, description: '  Tostada ' });
    expect(a.description).toBe('Tostada');
    const b = await saveMeal(db, { date: D, slotId: slot!.id, description: 'Tostada y café' });
    expect(b.id).toBe(a.id);
    expect(b.createdAt).toBe(a.createdAt);
    expect(await db.entries.count()).toBe(1);
  });

  it('marca la comida como hecha fuera de casa y lo quita al guardar sin marca', async () => {
    const [slot] = await listCurrentSlots(db, D);
    const a = await saveMeal(db, { date: D, slotId: slot!.id, description: 'Menú', ateOut: true });
    expect(a.ateOut).toBe(true);
    const b = await saveMeal(db, { date: D, slotId: slot!.id, description: 'Menú' });
    expect(b).not.toHaveProperty('ateOut');
  });

  it('rechaza un registro vacío sin foto', async () => {
    const [slot] = await listCurrentSlots(db, D);
    await expect(saveMeal(db, { date: D, slotId: slot!.id, description: '  ' })).rejects.toThrow();
  });

  it('permite solo foto, la reemplaza y la quita', async () => {
    const [slot] = await listCurrentSlots(db, D);
    const a = await saveMeal(db, { date: D, slotId: slot!.id, description: '', photo: photo() });
    expect(a.photoId).toBeDefined();

    const kept = await saveMeal(db, { date: D, slotId: slot!.id, description: 'Con texto' });
    expect(kept.photoId).toBe(a.photoId);

    const replaced = await saveMeal(db, {
      date: D,
      slotId: slot!.id,
      description: 'x',
      photo: photo(),
    });
    expect(replaced.photoId).not.toBe(a.photoId);
    expect((await db.photos.get(a.photoId!))?.deleted).toBe(true);

    const removed = await saveMeal(db, {
      date: D,
      slotId: slot!.id,
      description: 'x',
      photo: null,
    });
    expect(removed.photoId).toBeUndefined();
    expect((await db.photos.get(replaced.photoId!))?.deleted).toBe(true);
  });

  it('borra con tombstone y permite volver a registrar', async () => {
    const [slot] = await listCurrentSlots(db, D);
    const a = await saveMeal(db, { date: D, slotId: slot!.id, description: 'x', photo: photo() });
    await deleteMeal(db, D, slot!.id);

    expect((await entriesForDate(db, D)).size).toBe(0);
    const raw = await db.entries.get(a.id);
    expect(raw?.deleted).toBe(true);
    expect(raw?.description).toBe('');
    // jsdom no clona Blobs en fake-indexeddb, así que se comprueba la marca de borrado.
    expect((await db.photos.get(a.photoId!))?.deleted).toBe(true);

    const again = await saveMeal(db, { date: D, slotId: slot!.id, description: 'otra vez' });
    expect(again.id).toBe(a.id);
    expect(again.deleted).toBe(false);
    expect(again.photoId).toBeUndefined();
  });
});

describe('dayLog', () => {
  it('devuelve vacío si no existe y fusiona parches', async () => {
    expect((await getDayLog(db, D)).gym).toBe(false);
    await updateDayLog(db, D, { gym: true });
    await updateDayLog(db, D, { stress: 3, exercise: 'Pierna' });
    const log = await getDayLog(db, D);
    expect(log).toMatchObject({ gym: true, stress: 3, exercise: 'Pierna' });
  });
});

describe('slotStatus', () => {
  const slot = { time: '14:00' };
  const at = (h: number, m = 0) => new Date(2026, 10, 30, h, m);

  it('pendiente antes de la hora y atrasada después', () => {
    expect(slotStatus(slot, undefined, D, at(13, 59), D)).toBe('pending');
    expect(slotStatus(slot, undefined, D, at(14, 1), D)).toBe('late');
  });

  it('bloqueada hasta 30 min antes de su hora; se abre a las 13:30', () => {
    expect(slotStatus(slot, undefined, D, at(8), D)).toBe('locked');
    expect(slotStatus(slot, undefined, D, at(13, 29), D)).toBe('locked');
    expect(slotStatus(slot, undefined, D, at(13, 30), D)).toBe('pending');
    // Si ya hay registro (p. ej. desde otro móvil), no se bloquea.
    const entry = { id: 'e' } as Parameters<typeof slotStatus>[1];
    expect(slotStatus(slot, entry, D, at(8), D)).toBe('done');
    // Los días pasados nunca se bloquean.
    expect(slotStatus(slot, undefined, '2026-11-29', at(8), D)).toBe('late');
  });

  it('días pasados atrasados y futuros pendientes', () => {
    expect(slotStatus(slot, undefined, '2026-11-29', at(9), D)).toBe('late');
    expect(slotStatus(slot, undefined, '2026-12-01', at(23), D)).toBe('pending');
  });
});

describe('registros fuera de horario', () => {
  it('se guardan aparte, ordenados por hora, y no cuentan para el progreso', async () => {
    const { loadDay, newExtraSlotId } = await import('./repo');
    const [slot] = await listCurrentSlots(db, D);
    await saveMeal(db, { date: D, slotId: slot!.id, description: 'Desayuno' });
    await saveMeal(db, {
      date: D,
      slotId: newExtraSlotId(),
      description: 'Café',
      extra: { name: ' ', time: '17:10' },
    });
    await saveMeal(db, {
      date: D,
      slotId: newExtraSlotId(),
      description: 'Almendras',
      extra: { name: 'Picoteo', time: '12:40' },
    });
    const day = await loadDay(db, D);
    expect(day.extras.map((e) => [e.extra?.name, e.extra?.time])).toEqual([
      ['Picoteo', '12:40'],
      ['Extra', '17:10'],
    ]);
    expect(day.slots.filter((s) => day.entries.has(s.id))).toHaveLength(1);
    await expect(
      saveMeal(db, { date: D, slotId: newExtraSlotId(), description: 'x' }),
    ).rejects.toThrow('hora');
  });
});

describe('historial', () => {
  it('pagina de lo más reciente a lo más antiguo y omite los borrados', async () => {
    const [a, b] = await listCurrentSlots(db, D);
    await saveMeal(db, { date: '2026-11-28', slotId: a!.id, description: 'Viejo' });
    await saveMeal(db, { date: D, slotId: b!.id, description: 'Media mañana' });
    await saveMeal(db, { date: D, slotId: a!.id, description: 'Desayuno' });
    await saveMeal(db, { date: '2026-11-29', slotId: a!.id, description: 'Borrado' });
    await deleteMeal(db, '2026-11-29', a!.id);

    const first = await listHistory(db, { limit: 2 });
    expect(first.hasMore).toBe(true);
    expect(first.days.map((d) => d.date)).toEqual([D]);
    expect(first.days[0]!.items.map((i) => i.entry.description)).toEqual([
      'Desayuno',
      'Media mañana',
    ]);
    expect(first.days[0]!.items[0]!.name).toBe('Desayuno');

    const all = await listHistory(db, { limit: 10 });
    expect(all.hasMore).toBe(false);
    expect(all.days.map((d) => d.date)).toEqual([D, '2026-11-28']);

    expect((await listHistory(db, { limit: 10, query: 'VIEJO' })).days).toHaveLength(1);
  });
});
