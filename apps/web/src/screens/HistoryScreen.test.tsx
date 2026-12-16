import { addDays, toLocalDate } from '@diet/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { listCurrentSlots, newExtraSlotId, saveMeal } from '../db/repo';

let db: DietDB;
const today = toLocalDate(new Date());

// Como en el resto de pantallas: las 23:00 de hoy, con todas las comidas abiertas.
beforeEach(() => {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date(y, m - 1, d, 23, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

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
  it('lista las tomas por día, de la más reciente a la más antigua, y filtra', async () => {
    const user = userEvent.setup();
    const [desayuno, , comida] = await listCurrentSlots(db, today);
    await saveMeal(db, { date: today, slotId: desayuno!.id, description: 'Avena con fruta' });
    await saveMeal(db, { date: today, slotId: comida!.id, description: 'Lentejas' });
    await saveMeal(db, {
      date: addDays(today, -1),
      slotId: newExtraSlotId(),
      description: 'Café con leche',
      extra: { name: 'Merienda fuera', time: '17:15' },
    });

    const router = renderAt('/historial');
    expect(await screen.findByRole('heading', { name: 'Historial' })).toBeInTheDocument();
    const days = await screen.findAllByRole('region');
    expect(days.map((d) => within(d).getByRole('heading').textContent)).toEqual(['Hoy', 'Ayer']);

    const hoy = days[0]!;
    expect(within(hoy).getByText('2 de 5 comidas')).toBeInTheDocument();
    const rows = within(hoy).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Avena con fruta');
    expect(rows[1]).toHaveTextContent('Lentejas');
    expect(days[1]).toHaveTextContent('Extra');

    // Búsqueda sin tildes ni mayúsculas.
    await user.type(screen.getByLabelText('Buscar en el historial'), 'cafe');
    await waitFor(() => expect(screen.queryByText('Lentejas')).toBeNull());
    expect(screen.getByText('Café con leche')).toBeInTheDocument();

    // Una toma abre su editor en el día correspondiente.
    await user.click(screen.getByRole('link', { name: /Merienda fuera/ }));
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(
        new RegExp(`^/dia/${addDays(today, -1)}/comida/extra`),
      ),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('sin registros invita a empezar', async () => {
    renderAt('/historial');
    expect(await screen.findByText(/Aún no has registrado ninguna comida/)).toBeInTheDocument();
  });
});

describe('Exportar desde el historial', () => {
  it('el botón abre la hoja, resume los últimos 7 días y genera el PDF', async () => {
    const user = userEvent.setup();
    const [slot] = await listCurrentSlots(db, today);
    await saveMeal(db, { date: today, slotId: slot!.id, description: 'Avena' });
    await saveMeal(db, { date: addDays(today, -10), slotId: slot!.id, description: 'Fuera' });

    renderAt('/historial');
    await user.click(await screen.findByRole('link', { name: 'Compartir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Compartir con la nutricionista' });
    expect(await within(dialog).findByText(/1 de 35 comidas · 0 fotos/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('radio', { name: '14 días' }));
    expect(await within(dialog).findByText(/2 de 70 comidas/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Generar PDF/ }));
    expect(
      await within(dialog).findByText(/diario-comidas_.*\.pdf/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Descargar/ })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('valida un rango personalizado', async () => {
    const user = userEvent.setup();
    renderAt('/historial/exportar');
    await user.click(await screen.findByRole('radio', { name: 'Fechas' }));
    const from = screen.getByLabelText('Desde');
    await user.clear(from);
    await user.type(from, addDays(today, 1));
    const alert = await screen.findByRole('alert');
    expect(within(alert.parentElement!).getByText(/va después|futuros/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generar PDF/ })).toBeDisabled();
  });

  it('la antigua ruta /exportar lleva a la hoja', async () => {
    const router = renderAt('/exportar');
    expect(
      await screen.findByRole('dialog', { name: 'Compartir con la nutricionista' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/historial/exportar');
  });
});
