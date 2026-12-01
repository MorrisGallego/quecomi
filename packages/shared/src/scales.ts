import type { Scale1to5 } from './model';

export interface ScaleOption {
  value: Scale1to5;
  emoji: string;
  /** Texto corto, neutro en género. */
  text: string;
}

/** Nivel de estrés del día (se guarda como 1–5). */
export const STRESS_SCALE: readonly ScaleOption[] = [
  { value: 1, emoji: '😌', text: 'Muy bajo' },
  { value: 2, emoji: '🙂', text: 'Bajo' },
  { value: 3, emoji: '😐', text: 'Medio' },
  { value: 4, emoji: '😟', text: 'Alto' },
  { value: 5, emoji: '😫', text: 'Muy alto' },
];

/** Carga de trabajo del día (se guarda como 1–5). */
export const WORKLOAD_SCALE: readonly ScaleOption[] = [
  { value: 1, emoji: '🏖️', text: 'Muy ligero' },
  { value: 2, emoji: '🙂', text: 'Ligero' },
  { value: 3, emoji: '💼', text: 'Normal' },
  { value: 4, emoji: '😓', text: 'Intenso' },
  { value: 5, emoji: '🤯', text: 'Muy intenso' },
];

export function scaleText(scale: readonly ScaleOption[], value: Scale1to5 | undefined): string {
  return scale.find((o) => o.value === value)?.text ?? '';
}
