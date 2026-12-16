import { type ReactNode, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * Cierra una vista apilada como ruta: si se llegó navegando dentro de la app,
 * vuelve atrás (así el botón atrás del móvil también la cierra); si se abrió
 * con un enlace directo, reemplaza por `fallback`.
 */
export function useCloseTo(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

/** Hoja inferior modal (en escritorio, un diálogo centrado). */
export function Sheet({
  labelledBy,
  onClose,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center md:items-center md:p-6">
      <button
        type="button"
        aria-label="Cerrar"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/45"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:max-w-lg md:rounded-2xl md:p-6"
      >
        {children}
      </div>
    </div>
  );
}
