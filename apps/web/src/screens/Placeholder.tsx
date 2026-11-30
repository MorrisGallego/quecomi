export function Placeholder({ title }: { title: string }) {
  return (
    <>
      <h1 className="text-xl font-medium">{title}</h1>
      <p className="mt-2 text-sm text-ink-muted">Llegará en una próxima fase.</p>
    </>
  );
}
