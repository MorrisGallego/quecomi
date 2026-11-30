import { toLocalDate } from '@diet/shared';
import { CalendarDays, FileDown, House, type LucideIcon, Settings } from 'lucide-react';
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
      Icon: CalendarDays,
      match: (p) => p === '/historial',
    },
    { to: '/exportar', label: 'Exportar', Icon: FileDown, match: (p) => p === '/exportar' },
    { to: '/ajustes', label: 'Ajustes', Icon: Settings, match: (p) => p.startsWith('/ajustes') },
  ];

  return (
    <div className="mx-auto flex h-full max-w-md flex-col">
      <main className="relative flex-1 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6">
        <Outlet />
      </main>
      <UpdatePrompt />
      <nav
        aria-label="Navegación principal"
        className="flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)]"
      >
        {items.map(({ to, label, Icon, match }) => {
          const active = match(pathname);
          return (
            <NavLink
              key={label}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${
                active ? 'text-accent' : 'text-ink-muted'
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
