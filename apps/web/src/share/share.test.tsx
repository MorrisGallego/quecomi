import { toLocalDate } from '@diet/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal } from '../db/repo';
import { SharedView } from './SharedView';

let db: DietDB;
const today = toLocalDate(new Date());

/** Servidor de enlaces en memoria, con la semántica de apps/server/src/shares.ts. */
function fakeShareServer() {
  const shares = new Map<string, { data: Uint8Array; secret: string; expiresAt: number }>();
  let n = 0;
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const id = url.pathname.split('/')[3] ?? '';
    const method = init.method ?? 'GET';
    if (method === 'POST') {
      const data = new Uint8Array(init.body as Uint8Array);
      const share = {
        data,
        secret: `secret-${++n}`,
        expiresAt: Date.now() + Number(url.searchParams.get('days')) * 86_400_000,
      };
      const newId = `share-id-000000000${n}`;
      shares.set(newId, share);
      return Response.json(
        { id: newId, secret: share.secret, expiresAt: share.expiresAt },
        { status: 201 },
      );
    }
    const s = shares.get(id);
    if (method === 'DELETE') {
      if (s && (init.headers as Record<string, string>)['X-Share-Secret'] !== s.secret) {
        return Response.json({ error: 'No autorizado' }, { status: 403 });
      }
      shares.delete(id);
      return new Response(null, { status: 204 });
    }
    if (!s)
      return Response.json({ error: 'Este enlace ha caducado o ya no existe' }, { status: 404 });
    return new Response(s.data as Uint8Array<ArrayBuffer>, {
      headers: { 'X-Share-Expires-At': String(s.expiresAt) },
    });
  });
  return { shares, fetchMock };
}

let server: ReturnType<typeof fakeShareServer>;

beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
  localStorage.clear();
  server = fakeShareServer();
  vi.stubGlobal('fetch', server.fetchMock);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <DbProvider db={db}>
      <RouterProvider router={router} />
    </DbProvider>,
  );
}

describe('enlace para la nutricionista', () => {
  it('se crea desde la hoja de compartir, se abre en solo lectura y se puede revocar', async () => {
    const user = userEvent.setup();
    const [slot] = await listCurrentSlots(db, today);
    await saveMeal(db, {
      date: today,
      slotId: slot!.id,
      description: 'Lentejas con verduras',
      ateOut: true,
    });

    const app = renderAt('/historial/exportar');
    const dialog = await screen.findByRole('dialog', { name: 'Compartir con la nutricionista' });
    await user.click(within(dialog).getByRole('radio', { name: /Enlace/ }));
    await user.click(within(dialog).getByRole('radio', { name: '1 mes' }));
    await user.click(await within(dialog).findByRole('button', { name: /Crear enlace/ }));

    const input = await within(dialog).findByRole<HTMLInputElement>('textbox', {
      name: /Enlace de/,
    });
    const url = new URL(input.value);
    expect(url.pathname).toMatch(/^\/compartido\/share-id-/);
    expect(url.hash.length).toBeGreaterThan(40);
    // La clave no viaja al servidor: solo el id.
    for (const [req] of server.fetchMock.mock.calls) expect(req).not.toContain(url.hash.slice(1));
    // Se guarda en el dispositivo para copiarlo o revocarlo más tarde.
    expect(JSON.parse(localStorage.getItem('diet-tracker:shares') ?? '[]')).toHaveLength(1);
    app.unmount();

    // Lo que ve la nutricionista.
    const view = render(<SharedView path={url.pathname} hash={url.hash} />);
    expect(await screen.findByText('Lentejas con verduras')).toBeInTheDocument();
    expect(screen.getByText('Fuera de casa', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText(/disponible hasta el/)).toBeInTheDocument();

    // También como tabla, igual que el PDF: una fila por día y una columna por comida.
    await user.click(screen.getByRole('radio', { name: /Tabla/ }));
    const table = screen.getByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: new RegExp(slot!.name) }),
    ).toBeInTheDocument();
    expect(within(table).getByText('Lentejas con verduras')).toBeInTheDocument();
    expect(localStorage.getItem('diet-tracker:shared-view')).toBe('table');
    view.unmount();

    // Revocarlo lo borra del servidor y de la lista.
    renderAt('/historial/exportar');
    const again = await screen.findByRole('dialog', { name: 'Compartir con la nutricionista' });
    await user.click(within(again).getByRole('radio', { name: /Enlace/ }));
    await user.click(await within(again).findByRole('button', { name: /Revocar el enlace/ }));
    await waitFor(() => expect(server.shares.size).toBe(0));
    await waitFor(() =>
      expect(within(again).queryByRole('button', { name: /Revocar el enlace/ })).toBeNull(),
    );

    render(<SharedView path={url.pathname} hash={url.hash} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/caducado o ya no existe/);
  });

  it('sin la clave del enlace avisa de que está incompleto', async () => {
    render(<SharedView path="/compartido/share-id-0000000001" hash="" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/le falta una parte/);
    expect(server.fetchMock).not.toHaveBeenCalled();
  });
});
