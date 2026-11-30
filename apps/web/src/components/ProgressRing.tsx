export function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const filled = total > 0 ? (c * done) / total : 0;
  return (
    <svg
      width="56"
      height="56"
      viewBox="0 0 56 56"
      role="img"
      aria-label={`${done} de ${total} comidas registradas`}
    >
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--color-line)" strokeWidth="5" />
      <circle
        cx="28"
        cy="28"
        r={r}
        fill="none"
        stroke="var(--color-ok)"
        strokeWidth="5"
        strokeLinecap="round"
        opacity={done > 0 ? 1 : 0}
        strokeDasharray={`${filled} ${c}`}
        transform="rotate(-90 28 28)"
        className="transition-[stroke-dasharray] duration-300"
      />
      <text
        x="28"
        y="33"
        textAnchor="middle"
        fontSize="14"
        fontWeight="500"
        fill="var(--color-ink)"
        aria-hidden
      >
        {done}/{total}
      </text>
    </svg>
  );
}
