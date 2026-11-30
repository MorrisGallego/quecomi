import { addDays, toLocalDate } from '@diet/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal, updateDayLog } from '../db/repo';
import { addMonths, monthTitle, yearMonthOf } from '../lib/calendar';

let db: DietDB;
const today = toLocalDate(new Date());
const day = Number(today.slice(8));

beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <DbProvider db={db}>
      <RouterProvider router={router} />
    </DbProvider>,
  );
  return router;
}

describe('Historial', () => {
  it('muestra el progreso del día y enlaza a él', async () => {
    const user = userEvent.setup();
    const slots = await listCurrentSlots(db, today);
    for (const s of slots.slice(0, 3)) {
      await saveMeal(db, { date: today, slotId: s.id, description: 'x' });
    }
    await updateDayLog(db, today, { gym: true });

    const router = renderAt('/historial');
    const cell = await screen.findByRole('link', {
      name: `${day}: 3 de 5 comidas, gimnasio`,
    });
    await user.click(cell);
    expect(router.state.location.pathname).toBe(`/dia/${today}`);
  });

  it('navega al mes anterior y no deja ir más allá del actual', async () => {
    const user = userEvent.setup();
    const month = yearMonthOf(today);
    // Un registro el mes anterior.
    const prevDate = `${addMonths(month, -1)}-15`;
    const [first] = await listCurrentSlots(db, prevDate);
    await saveMeal(db, { date: prevDate, slotId: first!.id, description: 'x' });

    const router = renderAt('/historial');
    expect(await screen.findByText(monthTitle(month))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Mes anterior' }));
    expect(await screen.findByText(monthTitle(addMonths(month, -1)))).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?mes=${addMonths(month, -1)}`);
    expect(await screen.findByRole('link', { name: '15: 1 de 5 comidas' })).toBeInTheDocument();
  });

  it('ignora días futuros en las estadísticas', async () => {
    await updateDayLog(db, addDays(today, 1), { gym: true });
    await updateDayLog(db, today, { gym: true });
    renderAt('/historial');
    const stat = (await screen.findByText('Gimnasio')).parentElement;
    expect(stat).toHaveTextContent(/1 día$/);
  });
});
