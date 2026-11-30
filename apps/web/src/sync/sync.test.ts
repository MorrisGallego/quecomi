import { WrongPasswordError } from '@diet/crypto';
import { toLocalDate } from '@diet/shared';
import { type AccountRow, DietDB, markRemoteTransaction } from '../db/db';
import {
  createSlot,
  getDayLog,
  getSettings,
  listCurrentSlots,
  loadDay,
  retireSlot,
  saveMeal,
  updateDayLog,
  updateSettings,
} from '../db/repo';
import { fakeApi } from '../test/fakeApi';
import {
  changeAccountPassword,
  deleteRemoteAccount,
  recoverAccount,
  signIn,
  signOut,
  signUp,
} from './account';
import { mergeDuplicateSlots, syncOnce } from './engine';

const opts = { kdf: { alg: 'argon2id' as const, m: 1024, t: 1, p: 1 }, allowWeakKdf: true };
const D = '2026-11-30';
const PW = 'contraseña-larga';

const dbs: DietDB[] = [];
async function device() {
  const db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
  dbs.push(db);
  return db;
}
afterEach(async () => {
  await Promise.all(dbs.splice(0).map((d) => d.delete()));
});

async function sync(db: DietDB, api: ReturnType<typeof fakeApi>) {
  const acc = (await db.account.get('me')) as AccountRow;
  return syncOnce(db, api, acc);
}
const descriptions = async (db: DietDB) =>
  (await db.entries.toArray())
    .filter((e) => !e.deleted)
    .map((e) => e.description)
    .sort();
const dirtyCount = async (db: DietDB) =>
  (
    await Promise.all(
      [db.slots, db.entries, db.dayLogs, db.settings, db.photos].map((t) =>
        t.where('_dirty').equals(1).count(),
      ),
    )
  ).reduce((a, b) => a + b, 0);

describe('marcas de cambios', () => {
  it('las escrituras locales quedan pendientes', async () => {
    const db = await device();
    expect(await dirtyCount(db)).toBe(5); // comidas por defecto
    const [slot] = await listCurrentSlots(db, D);
    await saveMeal(db, { date: D, slotId: slot!.id, description: 'x' });
    await updateDayLog(db, D, { gym: true });
    expect(await dirtyCount(db)).toBe(7);
  });

  it('reescribir un registro ya sincronizado lo vuelve a marcar', async () => {
    const db = await device();
    const [slot] = await listCurrentSlots(db, D);
    await saveMeal(db, { date: D, slotId: slot!.id, description: 'x' });
    await db.transaction('rw', db.entries, async () => {
      markRemoteTransaction();
      await db.entries.toCollection().modify({ _dirty: 0 });
    });
    expect(await db.entries.where('_dirty').equals(1).count()).toBe(0);
    await saveMeal(db, { date: D, slotId: slot!.id, description: 'y' }); // put completo
    expect(await db.entries.where('_dirty').equals(1).count()).toBe(1);
  });
});

describe('sincronización entre dos dispositivos', () => {
  it('crear cuenta, subir, entrar en otro móvil y converger', async () => {
    const api = fakeApi();
    const a = await device();
    const slotsA = await listCurrentSlots(a, D);
    await saveMeal(a, { date: D, slotId: slotsA[0]!.id, description: 'Avena con fruta' });
    await updateDayLog(a, D, { gym: true, stress: 3 });
    await updateSettings(a, { reminderDelayMin: 15 });

    const { recoveryKey } = await signUp(a, api, 'Ana', PW, opts);
    expect(recoveryKey).toMatch(/^[0-9A-Z-]{65}$/);
    const first = await sync(a, api);
    expect(first.pushed).toBe(8); // 5 comidas + 1 registro + 1 día + ajustes
    expect(await dirtyCount(a)).toBe(0);
    expect((await sync(a, api)).pushed).toBe(0);

    // El servidor solo guarda datos cifrados con ids opacos.
    const stored = JSON.stringify([...api.users.get('ana')!.records]);
    expect(stored).not.toContain('Avena');
    expect(stored).not.toContain(D);
    expect(stored).not.toContain(slotsA[0]!.id);

    // Segundo dispositivo (con sus comidas por defecto sin tocar).
    const b = await device();
    await signIn(b, api, 'ana', PW, opts);
    await sync(b, api);
    expect(await descriptions(b)).toEqual(['Avena con fruta']);
    expect((await listCurrentSlots(b, D)).map((s) => s.id)).toEqual(slotsA.map((s) => s.id));
    expect(await getDayLog(b, D)).toMatchObject({ gym: true, stress: 3 });
    expect((await getSettings(b)).reminderDelayMin).toBe(15);
    expect(await dirtyCount(b)).toBe(0);

    // Cambios en B llegan a A.
    await saveMeal(b, { date: D, slotId: slotsA[2]!.id, description: 'Lentejas' });
    await retireSlot(b, slotsA[1]!.id, D);
    await sync(b, api);
    const r = await sync(a, api);
    expect(r.pulled).toBe(2);
    expect(await descriptions(a)).toEqual(['Avena con fruta', 'Lentejas']);
    expect((await listCurrentSlots(a, D)).length).toBe(4);
    // Lo recibido no se vuelve a subir.
    expect((await sync(a, api)).pushed).toBe(0);
  });

  it('conflicto en el mismo registro: gana la edición más reciente', async () => {
    const api = fakeApi();
    const a = await device();
    await signUp(a, api, 'ana', PW, opts);
    const [slot] = await listCurrentSlots(a, D);
    await saveMeal(a, { date: D, slotId: slot!.id, description: 'Original' });
    await sync(a, api);
    const b = await device();
    await signIn(b, api, 'ana', PW, opts);
    await sync(b, api);

    await saveMeal(a, { date: D, slotId: slot!.id, description: 'Editado en A' });
    await new Promise((r) => setTimeout(r, 5));
    await saveMeal(b, { date: D, slotId: slot!.id, description: 'Editado en B (después)' });
    await sync(a, api);
    await sync(b, api);
    await sync(a, api);
    expect(await descriptions(a)).toEqual(['Editado en B (después)']);
    expect(await descriptions(b)).toEqual(['Editado en B (después)']);
  });

  it('mismo hueco registrado sin conexión en dos móviles: convergen al más reciente', async () => {
    const api = fakeApi();
    const a = await device();
    await signUp(a, api, 'ana', PW, opts);
    await sync(a, api);
    const b = await device();
    await signIn(b, api, 'ana', PW, opts);
    await sync(b, api);
    const [slot] = await listCurrentSlots(a, D);

    await saveMeal(a, { date: D, slotId: slot!.id, description: 'Desde A' });
    await new Promise((r) => setTimeout(r, 5));
    await saveMeal(b, { date: D, slotId: slot!.id, description: 'Desde B' });
    for (const d of [a, b, a, b]) await sync(d, api);
    expect(await descriptions(a)).toEqual(['Desde B']);
    expect(await descriptions(b)).toEqual(['Desde B']);
    expect(await a.entries.count()).toBe(1);
  });

  it('dos móviles usados antes de enlazarlos: las comidas no se duplican', async () => {
    const api = fakeApi();
    const today = toLocalDate(new Date());
    const a = await device();
    const [desA, , comA] = await listCurrentSlots(a, today);
    await saveMeal(a, { date: today, slotId: desA!.id, description: 'Desayuno en A' });
    await saveMeal(a, { date: today, slotId: comA!.id, description: 'Comida en A' });
    await signUp(a, api, 'ana', PW, opts);
    await sync(a, api);

    // B tiene sus propias comidas por defecto (otros ids) y registros propios.
    const b = await device();
    const [desB, , comB] = await listCurrentSlots(b, today);
    await new Promise((r) => setTimeout(r, 5));
    await saveMeal(b, { date: today, slotId: comB!.id, description: 'Comida en B (más reciente)' });
    await saveMeal(b, { date: '2026-01-01', slotId: desB!.id, description: 'Solo en B' });
    await signIn(b, api, 'ana', PW, opts);
    for (const d of [b, a, b, a]) await sync(d, api);

    for (const d of [a, b]) {
      const slots = await listCurrentSlots(d, today);
      expect(slots.map((s) => s.name)).toEqual([
        'Desayuno',
        'Media mañana',
        'Comida',
        'Merienda',
        'Cena',
      ]);
      expect(await descriptions(d)).toEqual([
        'Comida en B (más reciente)',
        'Desayuno en A',
        'Solo en B',
      ]);
      const day = await loadDay(d, today);
      expect(day.slots).toHaveLength(5);
      expect(day.entries.size).toBe(2);
    }
    expect((await sync(a, api)).pushed).toBe(0);
    expect((await sync(b, api)).pushed).toBe(0);
  });

  it('una comida quitada y vuelta a crear con el mismo nombre no se fusiona', async () => {
    const db = await device();
    const today = toLocalDate(new Date());
    const merienda = (await listCurrentSlots(db, today)).find((s) => s.name === 'Merienda')!;
    await saveMeal(db, { date: '2026-01-05', slotId: merienda.id, description: 'Antigua' });
    await retireSlot(db, merienda.id, today);
    await createSlot(db, { name: 'Merienda', time: '18:00', reminderEnabled: true }, today);
    expect(await mergeDuplicateSlots(db)).toBe(0);
  });

  it('un borrado se propaga', async () => {
    const api = fakeApi();
    const a = await device();
    await signUp(a, api, 'ana', PW, opts);
    const [slot] = await listCurrentSlots(a, D);
    await saveMeal(a, { date: D, slotId: slot!.id, description: 'Borrar' });
    await sync(a, api);
    const b = await device();
    await signIn(b, api, 'ana', PW, opts);
    await sync(b, api);
    const { deleteMeal } = await import('../db/repo');
    await deleteMeal(b, D, slot!.id);
    await sync(b, api);
    await sync(a, api);
    expect(await descriptions(a)).toEqual([]);
  });
});

describe('gestión de la cuenta', () => {
  it('usuario no válido, duplicado y contraseña incorrecta', async () => {
    const api = fakeApi();
    const a = await device();
    await expect(signUp(a, api, 'a', PW, opts)).rejects.toThrow('entre 3 y 32');
    await signUp(a, api, 'ana', PW, opts);
    await expect(signUp(await device(), api, 'ana', PW, opts)).rejects.toThrow('ya existe');
    await expect(signIn(await device(), api, 'ana', 'mala-contraseña', opts)).rejects.toThrow(
      'incorrectos',
    );
  });

  it('cambiar la contraseña y recuperar con la clave', async () => {
    const api = fakeApi();
    const a = await device();
    const { recoveryKey } = await signUp(a, api, 'ana', PW, opts);
    await expect(
      changeAccountPassword(a, api, 'mala', 'nueva-larga-1', opts),
    ).rejects.toBeInstanceOf(WrongPasswordError);
    await changeAccountPassword(a, api, PW, 'nueva-larga-1', opts);
    await expect(signIn(await device(), api, 'ana', PW, opts)).rejects.toThrow();
    await signIn(await device(), api, 'ana', 'nueva-larga-1', opts);

    const c = await device();
    await recoverAccount(c, api, 'ana', recoveryKey, 'tras-recuperar-1', opts);
    expect((await c.account.get('me'))?.username).toBe('ana');
    await signIn(await device(), api, 'ana', 'tras-recuperar-1', opts);
  });

  it('cerrar sesión conserva los datos; borrar la cuenta la elimina del servidor', async () => {
    const api = fakeApi();
    const a = await device();
    await signUp(a, api, 'ana', PW, opts);
    const [slot] = await listCurrentSlots(a, D);
    await saveMeal(a, { date: D, slotId: slot!.id, description: 'Mío' });
    await sync(a, api);
    await signOut(a, api);
    expect(await a.account.get('me')).toBeUndefined();
    expect(await descriptions(a)).toEqual(['Mío']);

    await signIn(a, api, 'ana', PW, opts);
    await deleteRemoteAccount(a, api, PW, opts);
    expect(api.users.has('ana')).toBe(false);
    expect(await descriptions(a)).toEqual(['Mío']);
    // Todo vuelve a quedar pendiente por si se crea otra cuenta.
    expect(await dirtyCount(a)).toBeGreaterThan(0);
  });
});
