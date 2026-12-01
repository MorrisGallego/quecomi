import { daySubtitle, dayTitle } from './format';

describe('cabecera del día', () => {
  const today = '2026-12-01';

  it('título: Hoy, Ayer o fecha corta', () => {
    expect(dayTitle(today, today, '2026-11-30')).toBe('Hoy');
    expect(dayTitle('2026-11-30', today, '2026-11-30')).toBe('Ayer');
    expect(dayTitle('2026-11-25', today, '2026-11-30')).toBe('Mié, 25 nov');
  });

  it('subtítulo: fecha completa con Hoy/Ayer, si no cuánto hace', () => {
    expect(daySubtitle(today, today)).toBe('martes, 1 de diciembre');
    expect(daySubtitle('2026-11-30', today)).toBe('lunes, 30 de noviembre');
    expect(daySubtitle('2026-11-29', today)).toBe('anteayer');
    expect(daySubtitle('2026-11-25', today)).toBe('hace 6 días');
    expect(daySubtitle('2026-11-10', today)).toBe('hace 3 semanas');
    expect(daySubtitle('2026-08-01', today)).toBe('hace 4 meses');
    expect(daySubtitle('2025-11-01', today)).toBe('2025 · hace 13 meses');
  });
});
