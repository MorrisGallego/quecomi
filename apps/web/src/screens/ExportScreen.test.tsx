import { addDays, toLocalDate } from '@diet/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal } from '../db/repo';

let db: DietDB;
const today = toLocalDate(new Date());

beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

function renderExport() {
  const router = createMemoryRouter(routes, { initialEntries: ['/exportar'] });
  render(
    <DbProvider db={db}>
      <RouterProvider router={router} />
    </DbProvider>,
  );
}

describe('Exportar', () => {
  it('resume los últimos 7 días y genera el PDF', async () => {
    const user = userEvent.setup();
    const [slot] = await listCurrentSlots(db, today);
    await saveMeal(db, { date: today, slotId: slot!.id, description: 'Avena' });
    await saveMeal(db, { date: addDays(today, -10), slotId: slot!.id, description: 'Fuera' });

    renderExport();
    expect(await screen.findByText(/1 de 35 comidas · 0 fotos/)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '14 días' }));
    expect(await screen.findByText(/2 de 70 comidas/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Generar PDF/ }));
    expect(
      await screen.findByText(/diario-comidas_.*\.pdf/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar/ })).toBeInTheDocument();
  });

  it('valida un rango personalizado', async () => {
    const user = userEvent.setup();
    renderExport();
    await user.click(await screen.findByRole('radio', { name: 'Fechas' }));
    const from = screen.getByLabelText('Desde');
    await user.clear(from);
    await user.type(from, addDays(today, 1));
    const alert = await screen.findByRole('alert');
    expect(within(alert.parentElement!).getByText(/va después|futuros/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generar PDF/ })).toBeDisabled();
  });
});
