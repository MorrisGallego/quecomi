import { addMonths, daysInMonth, isValidYearMonth, monthGrid, monthRange } from './calendar';

describe('calendar', () => {
  it('valida YYYY-MM', () => {
    expect(isValidYearMonth('2026-11')).toBe(true);
    expect(isValidYearMonth('2026-13')).toBe(false);
    expect(isValidYearMonth(null)).toBe(false);
  });

  it('suma meses cruzando años', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('días del mes y rango', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('la rejilla empieza en lunes', () => {
    // 1 de noviembre de 2026 es domingo → séptima columna.
    const { offset, dates } = monthGrid('2026-11');
    expect(offset).toBe(6);
    expect(dates[0]).toBe('2026-11-01');
    expect(dates.at(-1)).toBe('2026-11-30');
    expect(monthGrid('2026-06').offset).toBe(0); // 1 de junio de 2026 es lunes
  });
});
