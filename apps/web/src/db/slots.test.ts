import Dexie from 'dexie';
import { DietDB } from './db';
import {
  createSlot,
  getSettings,
  listCurrentSlots,
  loadDay,
  MAX_SLOTS,
  retireSlot,
  saveMeal,
  summarizeRange,
  updateDayLog,
  updateSettings,
  updateSlot,
} from './repo';

const TODAY = '2026-11-30';
const YESTERDAY = '2026-11-29';
let db: DietDB;

beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

const names = (slots: { name: string }[]) => slots.map((s) => s.name);

describe('franjas', () => {
  it('una franja nueva se ordena por hora y solo aplica desde hoy', async () => {
    await createSlot(db, { name: 'Recena', time: '23:00', reminderEnabled: false }, TODAY);
    await createSlot(db, { name: 'Pre-entreno', time: '18:30', reminderEnabled: true }, TODAY);

    expect(names(await listCurrentSlots(db, TODAY))).toEqual([
      'Desayuno',
      'Media mañana',
      'Comida',
      'Merienda',
      'Pre-entreno',
      'Cena',
      'Recena',
    ]);
    expect((await loadDay(db, TODAY)).slots).toHaveLength(7);
    expect((await loadDay(db, YESTERDAY)).slots).toHaveLength(5);
  });

  it('valida nombre, hora, duplicados y máximo', async () => {
    const create = (name: string, time = '10:00') =>
      createSlot(db, { name, time, reminderEnabled: true }, TODAY);
    await expect(create('  ')).rejects.toThrow('nombre');
    await expect(create('Algo', '25:00')).rejects.toThrow('hora');
    await expect(create('desayuno')).rejects.toThrow('Ya hay');

    for (let i = 0; i < MAX_SLOTS - 5; i++) await create(`Extra ${i}`);
    await expect(create('Una más')).rejects.toThrow('Máximo');
  });

  it('editar permite conservar el propio nombre y cambia la hora', async () => {
    const [desayuno] = await listCurrentSlots(db, TODAY);
    await updateSlot(
      db,
      desayuno!.id,
      { name: 'Desayuno', time: '07:15', reminderEnabled: false },
      TODAY,
    );
    const updated = await db.slots.get(desayuno!.id);
    expect(updated).toMatchObject({ time: '07:15', reminderEnabled: false });
  });

  it('retirar una franja la oculta desde hoy pero no en días con registro', async () => {
    const slots = await listCurrentSlots(db, TODAY);
    const media = slots[1]!;
    await saveMeal(db, { date: YESTERDAY, slotId: media.id, description: 'Fruta' });
    await retireSlot(db, media.id, TODAY);

    expect(names(await listCurrentSlots(db, TODAY))).not.toContain('Media mañana');
    expect(names((await loadDay(db, TODAY)).slots)).not.toContain('Media mañana');
    expect(names((await loadDay(db, YESTERDAY)).slots)).toContain('Media mañana');
    expect((await loadDay(db, '2026-11-28')).slots).toHaveLength(5);
  });

  it('una franja retirada se sigue mostrando hoy si hoy ya tenía registro', async () => {
    const [desayuno] = await listCurrentSlots(db, TODAY);
    await saveMeal(db, { date: TODAY, slotId: desayuno!.id, description: 'Café' });
    await retireSlot(db, desayuno!.id, TODAY);
    const day = await loadDay(db, TODAY);
    expect(names(day.slots)).toContain('Desayuno');
    expect(day.entries.has(desayuno!.id)).toBe(true);
  });
});

describe('ajustes', () => {
  it('usa valores por defecto y guarda cambios parciales', async () => {
    const s = await getSettings(db);
    expect(s).toMatchObject({ remindersEnabled: true, reminderDelayMin: 30 });
    expect(s.timezone).toBeTruthy();

    await updateSettings(db, { endOfDayReminder: { enabled: false, time: '23:00' } });
    await updateSettings(db, { reminderDelayMin: 15 });
    expect(await getSettings(db)).toMatchObject({
      remindersEnabled: true,
      reminderDelayMin: 15,
      endOfDayReminder: { enabled: false, time: '23:00' },
    });
  });
});

describe('summarizeRange', () => {
  it('calcula progreso por día y medias del rango', async () => {
    const slots = await listCurrentSlots(db, TODAY);
    for (const s of slots) await saveMeal(db, { date: YESTERDAY, slotId: s.id, description: 'x' });
    await saveMeal(db, { date: TODAY, slotId: slots[0]!.id, description: 'x' });
    await updateDayLog(db, YESTERDAY, { gym: true, stress: 2, workload: 4 });
    await updateDayLog(db, TODAY, { stress: 4 });
    await updateDayLog(db, '2026-12-01', { gym: true }); // fuera del rango

    const s = await summarizeRange(db, '2026-11-01', TODAY);
    expect(s.days.get(YESTERDAY)).toEqual({ done: 5, total: 5, active: true });
    expect(s.days.get(TODAY)).toEqual({ done: 1, total: 5, active: false });
    expect(s).toMatchObject({
      completeDays: 1,
      loggedDays: 2,
      activeDays: 1,
      avgStress: 3,
      avgWorkload: 4,
    });
  });
});

describe('migración v1 → v2', () => {
  it('convierte `archived` en vigencia y elimina `order`', async () => {
    const name = `migr-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      slots: 'id, order',
      entries: 'id, date, &[date+slotId], updatedAt',
      photos: 'id, updatedAt',
      dayLogs: 'date, updatedAt',
    });
    await v1.table('slots').bulkAdd([
      { id: 'a', name: 'A', time: '08:00', order: 0, archived: false, reminderEnabled: true },
      { id: 'b', name: 'B', time: '10:00', order: 1, archived: true, reminderEnabled: true },
    ]);
    v1.close();

    const v2 = new DietDB(name);
    const [a, b] = await Promise.all([v2.slots.get('a'), v2.slots.get('b')]);
    expect(a).not.toHaveProperty('archived');
    expect(a).not.toHaveProperty('order');
    expect(a?.activeUntil).toBeUndefined();
    expect(b?.activeUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await v2.delete();
  });
});
