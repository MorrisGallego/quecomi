import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { SyncManager } from '../sync/manager';
import { SyncProvider } from '../sync/SyncContext';
import { fakeApi } from '../test/fakeApi';

let db: DietDB;
beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
});

function renderSettings(api = fakeApi()) {
  const manager = new SyncManager(db, api);
  const router = createMemoryRouter(routes, { initialEntries: ['/settings'] });
  render(
    <DbProvider db={db}>
      <SyncProvider manager={manager}>
        <RouterProvider router={router} />
      </SyncProvider>
    </DbProvider>,
  );
  return { api, manager, router };
}

describe('Cuenta y sincronización', () => {
  it('crear cuenta muestra la clave de recuperación y deja la cuenta sincronizada', async () => {
    const user = userEvent.setup();
    const { api } = renderSettings();

    await user.click(await screen.findByRole('link', { name: 'Crear cuenta' }));
    const dialog = await screen.findByRole('dialog');
    const d = within(dialog);

    await user.type(d.getByLabelText('Usuario'), 'Ana');
    await user.type(d.getByLabelText('Contraseña'), 'corta');
    await user.type(d.getByLabelText('Repite la contraseña'), 'corta');
    await user.click(d.getByRole('button', { name: 'Crear cuenta' }));
    expect(await d.findByRole('alert')).toHaveTextContent('al menos 10');

    await user.clear(d.getByLabelText('Contraseña'));
    await user.clear(d.getByLabelText('Repite la contraseña'));
    await user.type(d.getByLabelText('Contraseña'), 'una frase bastante larga');
    await user.type(d.getByLabelText('Repite la contraseña'), 'una frase bastante larga');
    await user.click(d.getByRole('button', { name: 'Crear cuenta' }));

    const key = await d.findByLabelText('Clave de recuperación', {}, { timeout: 15_000 });
    expect(key.textContent).toMatch(/^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/);
    const cont = d.getByRole('button', { name: 'Continuar' });
    expect(cont).toBeDisabled();
    await user.click(d.getByLabelText('La he guardado en un lugar seguro'));
    await user.click(cont);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('ana')).toBeInTheDocument();
    await waitFor(() => expect(api.users.get('ana')?.records.size).toBeGreaterThan(0), {
      timeout: 10_000,
    });
  }, 40_000);

  it('entrar con contraseña incorrecta muestra el error', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('link', { name: 'Ya tengo cuenta' }));
    const d = within(await screen.findByRole('dialog'));
    await user.type(d.getByLabelText('Usuario'), 'nadie');
    await user.type(d.getByLabelText('Contraseña'), 'lo-que-sea-123');
    await user.click(d.getByRole('button', { name: 'Entrar' }));
    expect(await d.findByRole('alert', {}, { timeout: 15_000 })).toHaveTextContent('incorrectos');
    expect(d.getByRole('link', { name: '¿Has olvidado la contraseña?' })).toHaveAttribute(
      'href',
      '/settings/account/recover',
    );
  }, 30_000);
});
