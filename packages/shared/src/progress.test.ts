import { describe, expect, test } from 'bun:test';
import type { MealSlot } from './model';
import { completionLevel, dayProgress, slotAppliesOn, slotsForDay } from './progress';

const slot = (id: string, time: string, extra: Partial<MealSlot> = {}): MealSlot => ({
  id,
  name: id,
  time,
  reminderEnabled: true,
  updatedAt: 0,
  ...extra,
});

describe('slotAppliesOn', () => {
  test('respeta activeFrom inclusivo y activeUntil exclusivo', () => {
    const s = slot('a', '08:00', { activeFrom: '2026-11-10', activeUntil: '2026-11-20' });
    expect(slotAppliesOn(s, '2026-11-09')).toBe(false);
    expect(slotAppliesOn(s, '2026-11-10')).toBe(true);
    expect(slotAppliesOn(s, '2026-11-19')).toBe(true);
    expect(slotAppliesOn(s, '2026-11-20')).toBe(false);
  });
});

describe('slotsForDay', () => {
  const slots = [
    slot('cena', '21:00'),
    slot('desayuno', '08:00'),
    slot('nueva', '17:00', { activeFrom: '2026-11-15' }),
    slot('vieja', '11:00', { activeUntil: '2026-11-15' }),
  ];

  test('ordena por hora y filtra por vigencia', () => {
    expect(slotsForDay(slots, '2026-11-10', new Set()).map((s) => s.id)).toEqual([
      'desayuno',
      'vieja',
      'cena',
    ]);
    expect(slotsForDay(slots, '2026-11-20', new Set()).map((s) => s.id)).toEqual([
      'desayuno',
      'nueva',
      'cena',
    ]);
  });

  test('muestra una franja retirada si ese día tiene registro', () => {
    const ids = slotsForDay(slots, '2026-11-20', new Set(['vieja'])).map((s) => s.id);
    expect(ids).toEqual(['desayuno', 'vieja', 'nueva', 'cena']);
  });

  test('dayProgress cuenta sobre las franjas visibles', () => {
    expect(dayProgress(slots, '2026-11-10', new Set(['desayuno', 'vieja']))).toEqual({
      done: 2,
      total: 3,
    });
  });
});

test('completionLevel', () => {
  expect(completionLevel({ done: 0, total: 5 })).toBe('none');
  expect(completionLevel({ done: 2, total: 5 })).toBe('low');
  expect(completionLevel({ done: 3, total: 5 })).toBe('partial');
  expect(completionLevel({ done: 5, total: 5 })).toBe('complete');
});
