import { toLocalDate } from '@diet/shared';
import { createBrowserRouter, Navigate, type RouteObject, RouterProvider } from 'react-router';
import { Layout } from './components/Layout';
import { AccountSheet } from './screens/AccountSheet';
import { DayScreen } from './screens/DayScreen';
import { ExportScreen } from './screens/ExportScreen';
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
        path: 'dia/:date',
        element: <DayScreen />,
        children: [
          { path: 'comida/:slotId', element: <MealEditor /> },
          { path: 'extra', element: <MealEditor newExtra /> },
        ],
      },
      // El historial ahora es el calendario de la pantalla del día.
      { path: 'historial', element: <TodayRedirect /> },
      { path: 'exportar', element: <ExportScreen /> },
      {
        path: 'ajustes',
        element: <SettingsScreen />,
        children: [
          { path: 'comida/nueva', element: <SlotEditor /> },
          { path: 'cuenta/:mode', element: <AccountSheet /> },
          { path: 'comida/:slotId', element: <SlotEditor /> },
        ],
      },
      { path: '*', element: <TodayRedirect /> },
    ],
  },
];

function TodayRedirect() {
  return <Navigate to={`/dia/${toLocalDate(new Date())}`} replace />;
}

const router = createBrowserRouter(routes);

export function App() {
  return <RouterProvider router={router} />;
}
