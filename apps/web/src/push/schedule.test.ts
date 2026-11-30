import { DEFAULT_SETTINGS, type MealSlot, type Settings } from '@diet/shared';
import { addMinutes, buildSchedule, composeNotification, EOD } from './schedule';

const slot = (id: string, name: string, time: string, reminderEnabled = true): MealSlot => ({
  id,
  name,
  time,
  reminderEnabled,
  updatedAt: 0,
});
const settings = (p: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  timezone: 'Europe/Madrid',
  updatedAt: 0,
  ...p,
});

describe('horario de avisos', () => {
  const slots = [
    slot('a', 'Desayuno', '08:00'),
    slot('b', 'Comida', '14:00', false),
    slot('c', 'Cena', '23:45'),
  ];

  it('aplica el retraso, respeta los interruptores y no pasa de medianoche', () => {
    const { items, keys } = buildSchedule(slots, settings({ reminderDelayMin: 30 }), {});
    expect(items.map((i) => i.time)).toEqual(['08:30', '23:59', '22:30']);
    expect(Object.keys(keys).sort()).toEqual(['a', 'c', EOD].sort());
    for (const k of Object.values(keys)) expect(k).toMatch(/^[A-Za-z0-9_-]{16}$/);
  });

  it('las claves son aleatorias, no revelan la comida y se conservan', () => {
    const first = buildSchedule(slots, settings(), {});
    expect(Object.values(first.keys).join()).not.toContain('Desayuno');
    const again = buildSchedule(slots, settings({ reminderDelayMin: 0 }), first.keys);
    expect(again.keys).toEqual(first.keys);
    expect(again.items[0]).toEqual({ key: first.keys.a, time: '08:00' });
  });

  it('el interruptor general o el resumen desactivado vacían el horario', () => {
    expect(buildSchedule(slots, settings({ remindersEnabled: false }), {}).items).toEqual([]);
    const noEod = buildSchedule(
      slots,
      settings({ endOfDayReminder: { enabled: false, time: '22:30' } }),
      {},
    );
    expect(noEod.keys[EOD]).toBeUndefined();
  });

  it('addMinutes', () => {
    expect(addMinutes('17:45', 30)).toBe('18:15');
    expect(addMinutes('23:50', 60)).toBe('23:59');
  });
});

describe('texto de los avisos', () => {
  const day = {
    date: '2026-11-30',
    slots: [
      { id: 'a', name: 'Desayuno', logged: true },
      { id: 'b', name: 'Merienda', logged: false },
      { id: 'c', name: 'Cena', logged: false },
    ],
  };

  it('aviso de comida pendiente abre su editor', () => {
    expect(composeNotification('b', day)).toEqual({
      title: 'Merienda',
      body: '¿Qué has tomado? Toca para registrarlo.',
      url: '/dia/2026-11-30/comida/b',
      tag: 'slot-b-2026-11-30',
    });
  });

  it('comida ya registrada', () => {
    expect(composeNotification('a', day)).toMatchObject({
      title: 'Desayuno',
      body: 'Ya lo tienes registrado.',
    });
  });

  it('resumen del día con pendientes y completo', () => {
    expect(composeNotification(EOD, day)).toMatchObject({
      title: 'Te faltan 2 comidas por registrar',
      body: 'Merienda y Cena. Toca para completar el día.',
    });
    const done = { ...day, slots: day.slots.map((s) => ({ ...s, logged: true })) };
    expect(composeNotification(EOD, done).title).toBe('Día completo');
  });

  it('clave desconocida o prueba', () => {
    expect(composeNotification(null, day).body).toBe('Pendiente: Merienda y Cena.');
    expect(composeNotification('a', day, true).tag).toBe('test');
  });
});
