import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { legacyPath, routes } from './App';
import { DbProvider } from './db/DbContext';
import { DietDB } from './db/db';

describe('rutas antiguas en español', () => {
  it('se traducen a las actuales', () => {
    expect(legacyPath('/dia/2026-12-01')).toBe('/day/2026-12-01');
    expect(legacyPath('/dia/2026-12-01/comida/abc-123')).toBe('/day/2026-12-01/meal/abc-123');
    expect(legacyPath('/dia/2026-12-01/extra')).toBe('/day/2026-12-01/extra');
    expect(legacyPath('/historial/exportar')).toBe('/history/share');
    expect(legacyPath('/exportar')).toBe('/history/share');
    expect(legacyPath('/ajustes/comida/nueva')).toBe('/settings/meal/new');
    expect(legacyPath('/ajustes/cuenta/cambiar')).toBe('/settings/account/change-password');
  });

  it('el router redirige conservando la consulta', async () => {
    const db = new DietDB(`test-${crypto.randomUUID()}`);
    const router = createMemoryRouter(routes, { initialEntries: ['/ajustes/cuenta/entrar?x=1'] });
    render(
      <DbProvider db={db}>
        <RouterProvider router={router} />
      </DbProvider>,
    );
    expect(router.state.location.pathname).toBe('/settings/account/login');
    expect(router.state.location.search).toBe('?x=1');
    await db.delete();
  });
});
