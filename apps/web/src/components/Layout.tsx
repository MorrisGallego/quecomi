import { toLocalDate } from '@diet/shared';
import { History, House, type LucideIcon, Settings } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { UpdatePrompt } from './UpdatePrompt';

interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  match: (path: string) => boolean;
}

export function Layout() {
  const { pathname } = useLocation();
  const items: NavItem[] = [
    {
      to: `/dia/${toLocalDate(new Date())}`,
      label: 'Hoy',
      Icon: House,
      match: (p) => p.startsWith('/dia/'),
    },
    {
      to: '/historial',
      label: 'Historial',
      Icon: History,
      match: (p) => p.startsWith('/historial'),
    },
    { to: '/ajustes', label: 'Ajustes', Icon: Settings, match: (p) => p.startsWith('/ajustes') },
  ];

  return (
    // Móvil: una columna con la navegación abajo. Escritorio: navegación lateral
    // y el contenido ocupando el resto de la pantalla.
    <div className="mx-auto flex h-full max-w-md flex-col md:max-w-none md:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <main className="relative flex-1 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 md:px-8 md:pt-8">
          <div className="mx-auto w-full max-w-5xl">
            <Outlet />
          </div>
        </main>
        <UpdatePrompt />
      </div>
      <nav
        aria-label="Navegación principal"
        className="flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:order-first md:w-52 md:shrink-0 md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-3 md:pt-8"
      >
        {items.map(({ to, label, Icon, match }) => {
          const active = match(pathname);
          return (
            <NavLink
              key={label}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] md:flex-none md:flex-row md:gap-3 md:rounded-lg md:px-3 md:text-sm ${
                active
                  ? 'text-accent md:bg-accent-bg md:font-medium'
                  : 'text-ink-muted md:hover:bg-neutral-bg'
              }`}
            >
              <Icon size={22} strokeWidth={1.75} aria-hidden />
              {label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
