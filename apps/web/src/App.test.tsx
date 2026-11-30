import { fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('empieza en Hoy y cambia de pestaña', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajustes' })).toHaveAttribute('aria-current', 'page');
  });
});
