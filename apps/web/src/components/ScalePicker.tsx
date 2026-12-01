import { type Scale1to5, type ScaleOption, scaleText } from '@diet/shared';
import { useId } from 'react';

/**
 * Selector de 5 niveles con emojis. Muestra el texto del nivel elegido;
 * pulsar el activo lo borra. Internamente se guarda el número 1–5.
 */
export function ScalePicker({
  label,
  scale,
  value,
  onChange,
}: {
  label: string;
  scale: readonly ScaleOption[];
  value: Scale1to5 | undefined;
  onChange: (v: Scale1to5 | undefined) => void;
}) {
  const name = useId();
  const selected = scaleText(scale, value);
  return (
    <fieldset>
      <legend className="flex w-full items-baseline justify-between">
        <span className="text-sm">{label}</span>
        <span className={`text-xs ${selected ? 'font-medium text-accent' : 'text-ink-muted'}`}>
          {selected || 'Sin indicar'}
        </span>
      </legend>
      <div className="mt-1.5 flex justify-between">
        {scale.map((o) => {
          const active = value === o.value;
          return (
            <label
              key={o.value}
              title={o.text}
              className={`relative flex size-11 cursor-pointer items-center justify-center rounded-full text-2xl transition has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                active ? 'scale-125' : value ? 'opacity-45 grayscale' : ''
              }`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={active}
                aria-label={`${label}: ${o.text}`}
                onChange={() => onChange(o.value)}
                onClick={() => active && onChange(undefined)}
                className="sr-only"
              />
              <span aria-hidden>{o.emoji}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
