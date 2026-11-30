import type { Scale1to5 } from '@diet/shared';
import { useId } from 'react';

const VALUES: Scale1to5[] = [1, 2, 3, 4, 5];

/** Selector 1–5. Pulsar el valor activo lo borra. */
export function ScalePicker({
  label,
  value,
  onChange,
  hints,
}: {
  label: string;
  value: Scale1to5 | undefined;
  onChange: (v: Scale1to5 | undefined) => void;
  hints: [string, string];
}) {
  const name = useId();
  return (
    <fieldset className="flex items-center justify-between gap-2">
      <legend className="float-left">
        <span className="block text-sm">{label}</span>
        <span className="block text-[11px] text-ink-muted">
          1 {hints[0]} · 5 {hints[1]}
        </span>
      </legend>
      <div className="ml-auto flex gap-1">
        {VALUES.map((v) => (
          <label
            key={v}
            className={`relative flex size-9 cursor-pointer items-center justify-center rounded-full border text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent ${
              value === v ? 'border-accent bg-accent-bg text-accent' : 'border-line text-ink'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={v}
              checked={value === v}
              aria-label={`${label} ${v}`}
              onChange={() => onChange(v)}
              onClick={() => value === v && onChange(undefined)}
              className="sr-only"
            />
            {v}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
