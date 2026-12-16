import { toLocalDate } from '@diet/shared';
import {
  createBrowserRouter,
  Navigate,
  type RouteObject,
  RouterProvider,
  useLocation,
} from 'react-router';
import { Layout } from './components/Layout';
import { AccountSheet } from './screens/AccountSheet';
import { DayScreen } from './screens/DayScreen';
import { ExportSheet } from './screens/ExportSheet';
import { HistoryScreen } from './screens/HistoryScreen';
import { MealEditor } from './screens/MealEditor';
import { SettingsScreen } from './screens/SettingsScreen';
import { SlotEditor } from './screens/SlotEditor';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <TodayRedirect /> },
      {
        path: 'day/:date',
        element: <DayScreen />,
        children: [
          { path: 'meal/:slotId', element: <MealEditor /> },
          { path: 'extra', element: <MealEditor newExtra /> },
        ],
      },
      {
        path: 'history',
        element: <HistoryScreen />,
        children: [{ path: 'share', element: <ExportSheet /> }],
      },
      {
        path: 'settings',
        element: <SettingsScreen />,
        children: [
          { path: 'meal/new', element: <SlotEditor /> },
          { path: 'account/:mode', element: <AccountSheet /> },
          { path: 'meal/:slotId', element: <SlotEditor /> },
        ],
      },
      // Rutas antiguas en español (marcadores, avisos ya enviados): a su equivalente.
      ...['dia/*', 'historial/*', 'ajustes/*', 'exportar'].map((path) => ({
        path,
        element: <LegacyRedirect />,
      })),
      { path: '*', element: <TodayRedirect /> },
    ],
  },
];

function TodayRedirect() {
  return <Navigate to={`/day/${toLocalDate(new Date())}`} replace />;
}

const LEGACY_SEGMENTS: Record<string, string> = {
  dia: 'day',
  comida: 'meal',
  nueva: 'new',
  historial: 'history',
  exportar: 'share',
  ajustes: 'settings',
  cuenta: 'account',
  crear: 'register',
  entrar: 'login',
  recuperar: 'recover',
  cambiar: 'change-password',
  borrar: 'delete',
};

/** Traduce una ruta antigua (`/dia/2026-12-01/comida/x`) a la actual (`/day/2026-12-01/meal/x`). */
export function legacyPath(path: string): string {
  // Antes la exportación era una pestaña propia.
  if (path.replace(/\/$/, '') === '/exportar') return '/history/share';
  return path
    .split('/')
    .map((seg) => LEGACY_SEGMENTS[seg] ?? seg)
    .join('/');
}

function LegacyRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={`${legacyPath(pathname)}${search}${hash}`} replace />;
}

const router = createBrowserRouter(routes);

export function App() {
  return <RouterProvider router={router} />;
}
