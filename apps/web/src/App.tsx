import { toLocalDate } from '@diet/shared';
import { createBrowserRouter, Navigate, type RouteObject, RouterProvider } from 'react-router';
import { Layout } from './components/Layout';
import { DayScreen } from './screens/DayScreen';
import { MealEditor } from './screens/MealEditor';
import { Placeholder } from './screens/Placeholder';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <TodayRedirect /> },
      {
        path: 'dia/:date',
        element: <DayScreen />,
        children: [{ path: 'comida/:slotId', element: <MealEditor /> }],
      },
      { path: 'historial', element: <Placeholder title="Historial" /> },
      { path: 'exportar', element: <Placeholder title="Exportar" /> },
      { path: 'ajustes', element: <Placeholder title="Ajustes" /> },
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
