import { addDays, toLocalDate } from '@diet/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { getDayLog, listCurrentSlots, saveMeal } from '../db/repo';

let db: DietDB;
const today = toLocalDate(new Date());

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

describe('DayScreen', () => {
  it('redirige / a hoy y muestra 0/5', async () => {
    const router = renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/dia/${today}`);
    expect(
      await screen.findByRole('img', { name: '0 de 5 comidas registradas' }),
    ).toBeInTheDocument();
  });

  it('registra una comida desde el editor y actualiza el progreso', async () => {
    const user = userEvent.setup();
    const router = renderAt(`/dia/${today}`);

    await user.click(await screen.findByRole('link', { name: /Desayuno/ }));
    const dialog = await screen.findByRole('dialog');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe qué has comido');

    await user.type(screen.getByLabelText('Qué has comido'), 'Avena con fruta');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe(`/dia/${today}`);
    expect(await screen.findByText('Avena con fruta')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 de 5 comidas registradas' })).toBeInTheDocument();
  });

  it('guarda el registro del día', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);

    await user.click(await screen.findByRole('switch', { name: 'Fui al gimnasio' }));
    await user.click(screen.getByRole('radio', { name: 'Estrés: Alto' }));
    await user.type(screen.getByPlaceholderText(/Pierna/), 'Espalda');
    await user.tab();

    await waitFor(async () =>
      expect(await getDayLog(db, today)).toMatchObject({
        gym: true,
        stress: 4,
        exercise: 'Espalda',
      }),
    );
  });

  it('navega entre días', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);
    await user.click(await screen.findByRole('link', { name: 'Día anterior' }));
    expect(await screen.findByRole('heading', { name: 'Ayer' })).toBeInTheDocument();
  });
});

describe('calendario y constancia', () => {
  it('el título despliega el calendario y permite saltar a otro día', async () => {
    const user = userEvent.setup();
    const router = renderAt(`/dia/${today}`);
    const title = await screen.findByRole('button', { name: 'Hoy' });
    expect(title).toHaveAttribute('aria-expanded', 'false');
    await user.click(title);
    const cal = await screen.findByRole('region', { name: 'Calendario' });

    const day1 = within(cal).getByRole('button', { name: /^1: / });
    await user.click(day1);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/dia/${today.slice(0, 8)}01`));
    expect(screen.queryByRole('region', { name: 'Calendario' })).toBeNull();
  });

  it('muestra los días completos de los últimos 30 y la racha', async () => {
    const slots = await listCurrentSlots(db, today);
    for (const d of [addDays(today, -1), addDays(today, -2), addDays(today, -5)]) {
      for (const s of slots) await saveMeal(db, { date: d, slotId: s.id, description: 'x' });
    }
    renderAt(`/dia/${today}`);
    const badge = await screen.findByRole('button', {
      // jsdom no conserva el espacio inicial del texto oculto; un navegador sí.
      name: /3\/30\s*días completos de los últimos 30/,
    });
    expect(badge).toHaveAccessibleName(/racha 2\s*días seguidos/);
    expect(badge).toHaveTextContent('3/30');
    expect(badge).toHaveTextContent('racha 2');
  });
});
