import { addDays, toLocalDate } from '@diet/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { getDayLog, listCurrentSlots, saveMeal, updateDayLog } from '../db/repo';
import { monthTitle, yearMonthOf } from '../lib/calendar';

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

  it('marca una comida como hecha fuera de casa', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);

    await user.click(await screen.findByRole('link', { name: /Comida/ }));
    let dialog = await screen.findByRole('dialog');
    const toggle = within(dialog).getByRole('switch', { name: 'Comí fuera de casa' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.type(within(dialog).getByLabelText('Qué has comido'), 'Menú del día');
    await user.click(toggle);
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    const card = await screen.findByRole('link', { name: /Menú del día/ });
    expect(within(card).getByLabelText('Fuera de casa')).toBeInTheDocument();

    await user.click(card);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('switch', { name: 'Comí fuera de casa' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('guarda el registro del día', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);

    // Duración y detalles solo aparecen al elegir una actividad.
    expect(screen.queryByLabelText('Detalles (opcional)')).toBeNull();
    await user.click(await screen.findByRole('checkbox', { name: 'Gimnasio' }));
    await user.click(screen.getByRole('checkbox', { name: 'Correr' }));
    await user.click(screen.getByRole('radio', { name: '45 min' }));
    await user.click(screen.getByRole('radio', { name: 'Estrés: Alto' }));
    await user.type(screen.getByLabelText('Detalles (opcional)'), 'Espalda');
    await user.tab();

    expect(screen.getByText('Gimnasio, Correr · 45 min')).toBeInTheDocument();
    await waitFor(async () =>
      expect(await getDayLog(db, today)).toMatchObject({
        gym: true,
        activities: ['gym', 'run'],
        exerciseMinutes: 45,
        stress: 4,
        exercise: 'Espalda',
      }),
    );

    // Quitar el gimnasio mantiene `gym` en sincronía.
    await user.click(screen.getByRole('checkbox', { name: 'Gimnasio' }));
    await waitFor(async () =>
      expect(await getDayLog(db, today)).toMatchObject({ gym: false, activities: ['run'] }),
    );
  });

  it('un día antiguo con solo "gimnasio" se muestra como Gimnasio', async () => {
    await updateDayLog(db, today, { gym: true, exercise: 'Pierna' });
    renderAt(`/dia/${today}`);
    expect(await screen.findByRole('checkbox', { name: 'Gimnasio' })).toBeChecked();
    expect(screen.getByLabelText('Detalles (opcional)')).toHaveValue('Pierna');
  });

  it('navega entre días', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);
    await user.click(await screen.findByRole('link', { name: 'Día anterior' }));
    expect(await screen.findByRole('heading', { name: 'Ayer' })).toBeInTheDocument();
  });

  it('deslizar en horizontal cambia de día, sin pasar de hoy', async () => {
    const router = renderAt(`/dia/${today}`);
    const title = await screen.findByRole('heading', { name: 'Hoy' });
    const swipe = (target: Element, dx: number, dy = 0) => {
      const x = 200;
      const y = 300;
      fireEvent.touchStart(target, { touches: [{ clientX: x, clientY: y }] });
      fireEvent.touchMove(target, { touches: [{ clientX: x + dx / 2, clientY: y + dy / 2 }] });
      fireEvent.touchMove(target, { touches: [{ clientX: x + dx, clientY: y + dy }] });
      fireEvent.touchEnd(target, { changedTouches: [{ clientX: x + dx, clientY: y + dy }] });
    };

    // Hoy no hay día siguiente.
    swipe(title, -120);
    expect(router.state.location.pathname).toBe(`/dia/${today}`);

    swipe(title, 120);
    expect(await screen.findByRole('heading', { name: 'Ayer' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/dia/${addDays(today, -1)}`);

    // Un gesto sobre todo vertical (scroll) o corto no cambia de día.
    swipe(screen.getByRole('heading', { name: 'Ayer' }), 80, 150);
    swipe(screen.getByRole('heading', { name: 'Ayer' }), 30);
    expect(router.state.location.pathname).toBe(`/dia/${addDays(today, -1)}`);

    // Dentro de un campo de texto, tampoco.
    swipe(screen.getByLabelText('Notas del día'), 120);
    expect(router.state.location.pathname).toBe(`/dia/${addDays(today, -1)}`);

    swipe(screen.getByRole('heading', { name: 'Ayer' }), -120);
    expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
  });

  it('al cambiar de día muestra el registro de ese día', async () => {
    const user = userEvent.setup();
    await updateDayLog(db, today, { activities: ['gym'], gym: true, stress: 4, workload: 2 });
    renderAt(`/dia/${today}`);
    expect(await screen.findByRole('checkbox', { name: 'Gimnasio' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Estrés: Alto' })).toBeChecked();

    await user.click(screen.getByRole('link', { name: 'Día anterior' }));
    expect(await screen.findByRole('heading', { name: 'Ayer' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Gimnasio' })).not.toBeChecked(),
    );
    expect(screen.getByRole('radio', { name: 'Estrés: Alto' })).not.toBeChecked();
    expect(screen.getByText('Ninguna')).toBeInTheDocument();

    // Y al volver, el de hoy sigue ahí (no se ha copiado a ayer).
    await user.click(screen.getByRole('link', { name: 'Día siguiente' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Gimnasio' })).toBeChecked());
    const yesterday = await getDayLog(db, addDays(today, -1));
    expect(yesterday.gym).toBe(false);
    expect(yesterday.stress).toBeUndefined();
    expect(yesterday.activities ?? []).toEqual([]);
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

    const month = within(cal).getByRole('group', { name: monthTitle(yearMonthOf(today)) });
    const day1 = within(month).getByRole('button', { name: /^1 de / });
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

describe('cabecera y días futuros', () => {
  it('no deja abrir días futuros: redirige a hoy y sin flecha a mañana', async () => {
    const router = renderAt(`/dia/${addDays(today, 3)}/comida/x`);
    expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/dia/${today}`);
    expect(screen.queryByRole('link', { name: 'Día siguiente' })).toBeNull();
  });

  it('en otro día hay un botón para volver a hoy y el título es corto', async () => {
    const user = userEvent.setup();
    const past = addDays(today, -10);
    const router = renderAt(`/dia/${past}`);
    // Título corto ("Sáb, 21 nov") para no solaparse con la racha.
    expect(
      await screen.findByRole('heading', { name: /^[A-ZÁÉÍÓÚ][a-záéíóú]{2}, \d{1,2} [a-z]{3,4}$/ }),
    ).toBeInTheDocument();
    const [headerToday] = screen.getAllByRole('link', { name: 'Hoy' });
    await user.click(headerToday!);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/dia/${today}`));
  });
});

describe('registros fuera de horario', () => {
  it('añade un extra con nombre y hora sin cambiar el progreso', async () => {
    const user = userEvent.setup();
    renderAt(`/dia/${today}`);
    await user.click(await screen.findByRole('link', { name: /Añadir algo fuera de horario/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Qué ha sido (opcional)'), 'Picoteo');
    const time = within(dialog).getByLabelText('Hora');
    await user.clear(time);
    await user.type(time, '12:40');
    await user.type(within(dialog).getByLabelText('Qué has comido'), 'Puñado de almendras');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const card = await screen.findByRole('link', { name: /Picoteo/ });
    expect(card).toHaveTextContent('12:40');
    expect(card).toHaveTextContent('Puñado de almendras');
    expect(card).toHaveTextContent('Extra');
    expect(screen.getByRole('img', { name: '0 de 5 comidas registradas' })).toBeInTheDocument();

    // Se puede editar y borrar.
    await user.click(card);
    const d2 = await screen.findByRole('dialog');
    expect(within(d2).getByLabelText('Qué ha sido (opcional)')).toHaveValue('Picoteo');
    await user.click(within(d2).getByRole('button', { name: 'Borrar' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: /Picoteo/ })).toBeNull());
  });
});

describe('comidas que aún no se han abierto', () => {
  it('a las 10:00 la comida de las 14:00 está bloqueada y el editor lo explica', async () => {
    const [y, m, d] = today.split('-').map(Number) as [number, number, number];
    vi.setSystemTime(new Date(y, m - 1, d, 10, 0));
    const slots = await listCurrentSlots(db, today);
    const comida = slots.find((s) => s.name === 'Comida')!;
    renderAt(`/dia/${today}`);

    expect(await screen.findByText('Podrás registrarla desde las 13:30')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Comida/ })).toBeNull();
    // Media mañana (11:00) ya está abierta a las 10:30, no a las 10:00.
    expect(screen.queryByRole('link', { name: /Media mañana/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Desayuno/ })).toBeInTheDocument();

    // Entrando por enlace directo, el editor no deja registrar.
    renderAt(`/dia/${today}/comida/${comida.id}`);
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent('Podrás registrarla desde las 13:30'),
    );
    expect(screen.queryByLabelText('Qué has comido')).toBeNull();
  });
});
