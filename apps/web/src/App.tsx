import { useState } from 'react';

export type Tab = 'hoy' | 'historial' | 'exportar' | 'ajustes';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'historial', label: 'Historial' },
  { id: 'exportar', label: 'Exportar' },
  { id: 'ajustes', label: 'Ajustes' },
];

export function App() {
  const [tab, setTab] = useState<Tab>('hoy');
  const current = TABS.find((t) => t.id === tab);

  return (
    <div className="mx-auto flex h-full max-w-md flex-col">
      <main className="flex-1 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <h1 className="text-xl font-medium">{current?.label}</h1>
        <p className="mt-2 text-sm text-ink-muted">Pantalla en construcción.</p>
      </main>
      <nav
        aria-label="Navegación principal"
        className="flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)]"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
            className={`flex-1 py-3 text-xs ${tab === t.id ? 'text-accent' : 'text-ink-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
