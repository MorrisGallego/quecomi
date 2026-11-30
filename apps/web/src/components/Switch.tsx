export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
        checked ? 'border-ok bg-ok-bg' : 'border-line bg-neutral-bg'
      }`}
    >
      <span
        className={`absolute top-0.5 size-5.5 rounded-full transition-all ${
          checked ? 'left-[22px] bg-ok' : 'left-0.5 bg-ink-muted'
        }`}
      />
    </button>
  );
}
