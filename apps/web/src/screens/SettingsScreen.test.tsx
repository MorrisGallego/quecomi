import { toLocalDate } from '@diet/shared';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { getSettings, listCurrentSlots } from '../db/repo';

let db: DietDB;
const today = toLocalDate(new Date());

// La regla de "30 min antes" depende de la hora: los tests se ejecutan como si
// fuesen las 23:00 de hoy (todas las comidas abiertas), sea cual sea la hora real.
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

describe('Ajustes', () => {
  it('añade una comida que aparece en el día de hoy', async () => {
    const user = userEvent.setup();
    const router = renderAt('/settings');

    await user.click(await screen.findByRole('link', { name: /Añadir/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Elige una hora');

    await user.type(within(dialog).getByLabelText('Nombre'), 'Pre-entreno');
    await user.type(within(dialog).getByLabelText('Hora'), '18:30');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    expect(await screen.findByRole('link', { name: /Pre-entreno/ })).toBeInTheDocument();

    await act(() => router.navigate(`/day/${today}`));
    expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: '0 de 6 comidas registradas' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Pre-entreno/ })).toBeInTheDocument();
  });

  it('quita una comida tras confirmar', async () => {
    const user = userEvent.setup();
    renderAt('/settings');

    await user.click(await screen.findByRole('link', { name: /Merienda/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    await user.click(within(dialog).getByRole('button', { name: 'Quitar comida' }));

    await waitFor(() => expect(screen.queryByRole('link', { name: /Merienda/ })).toBeNull());
    expect((await listCurrentSlots(db, today)).map((s) => s.name)).not.toContain('Merienda');
  });

  it('guarda el aviso por comida y el interruptor general', async () => {
    const user = userEvent.setup();
    renderAt('/settings');

    await user.click(await screen.findByRole('switch', { name: 'Aviso de Cena' }));
    await user.click(screen.getByRole('switch', { name: 'Recordatorios' }));

    await waitFor(async () => {
      const cena = (await listCurrentSlots(db, today)).find((s) => s.name === 'Cena');
      expect(cena?.reminderEnabled).toBe(false);
      expect((await getSettings(db)).remindersEnabled).toBe(false);
    });
  });
});
