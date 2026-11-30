import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DbProvider } from '../db/DbContext';
import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal } from '../db/repo';
import { BackupSection } from './BackupSection';

const downloaded: File[] = [];
vi.mock('../lib/files', () => ({
  downloadFile: (f: File) => downloaded.push(f),
}));

const dbs: DietDB[] = [];
async function newDb() {
  const db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
  dbs.push(db);
  return db;
}
afterEach(async () => {
  downloaded.length = 0;
  await Promise.all(dbs.splice(0).map((d) => d.delete()));
});

function renderWith(db: DietDB) {
  return render(
    <DbProvider db={db}>
      <BackupSection />
    </DbProvider>,
  );
}

describe('Copia de seguridad cifrada', () => {
  it('exporta cifrada y se importa en otro dispositivo solo con la contraseña', async () => {
    const user = userEvent.setup();
    const a = await newDb();
    const [slot] = await listCurrentSlots(a, '2026-11-30');
    await saveMeal(a, { date: '2026-11-30', slotId: slot!.id, description: 'Avena secreta' });

    const view = renderWith(a);
    await user.click(screen.getByRole('button', { name: /Exportar copia/ }));
    await user.click(screen.getByRole('button', { name: /Descargar/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('al menos 8');

    await user.type(screen.getByLabelText('Contraseña de la copia'), 'una clave larga');
    await user.type(screen.getByLabelText('Repite la contraseña'), 'otra clave');
    await user.click(screen.getByRole('button', { name: /Descargar/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('no coinciden');

    await user.clear(screen.getByLabelText('Repite la contraseña'));
    await user.type(screen.getByLabelText('Repite la contraseña'), 'una clave larga');
    await user.click(screen.getByRole('button', { name: /Descargar/ }));
    await screen.findByText(/Copia cifrada descargada/, {}, { timeout: 10_000 });

    const file = downloaded[0]!;
    const text = await file.text();
    expect(text).toContain('diet-tracker-backup-encrypted');
    expect(text).not.toContain('Avena secreta');
    view.unmount();

    // Otro dispositivo
    const b = await newDb();
    renderWith(b);
    await user.upload(screen.getByTestId('backup-input'), file);
    expect(await screen.findByText('Esta copia está cifrada.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Contraseña de la copia'), 'no es esta');
    await user.click(screen.getByRole('button', { name: /^Importar$/ }));
    expect(
      await screen.findByText('Contraseña incorrecta.', {}, { timeout: 10_000 }),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Contraseña de la copia'));
    await user.type(screen.getByLabelText('Contraseña de la copia'), 'una clave larga');
    await user.click(screen.getByRole('button', { name: /^Importar$/ }));
    await screen.findByText(/datos importados/, {}, { timeout: 10_000 });
    await waitFor(async () =>
      expect((await b.entries.toArray()).map((e) => e.description)).toEqual(['Avena secreta']),
    );
  }, 30_000);

  it('permite exportar sin cifrar avisando del riesgo', async () => {
    const user = userEvent.setup();
    renderWith(await newDb());
    await user.click(screen.getByRole('button', { name: /Exportar copia/ }));
    await user.click(screen.getByRole('switch', { name: 'Cifrar con contraseña' }));
    expect(screen.getByText(/cualquiera que tenga el archivo/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Descargar/ }));
    await screen.findByText(/^Copia descargada/);
    expect(await downloaded[0]!.text()).toContain('"format":"diet-tracker-backup"');
  });
});
