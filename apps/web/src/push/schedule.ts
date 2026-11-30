import {
  type LocalDate,
  type LocalTime,
  type MealSlot,
  type PushScheduleItem,
  type Settings,
  timeToMinutes,
} from '@diet/shared';

export const EOD = 'eod';

const pad = (n: number) => String(n).padStart(2, '0');

/** Suma minutos a una hora HH:mm sin pasar de las 23:59. */
export function addMinutes(time: LocalTime, minutes: number): LocalTime {
  const t = Math.min(timeToMinutes(time) + minutes, 23 * 60 + 59);
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

function randomKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Horario que se envía al servidor: solo claves aleatorias y horas. Cada comida
 * conserva su clave entre actualizaciones (para no repetir avisos ya enviados).
 */
export function buildSchedule(
  slots: readonly MealSlot[],
  settings: Settings,
  prevKeys: Readonly<Record<string, string>>,
): { items: PushScheduleItem[]; keys: Record<string, string> } {
  const keys: Record<string, string> = {};
  const items: PushScheduleItem[] = [];
  const keyFor = (id: string) => {
    keys[id] = prevKeys[id] ?? randomKey();
    return keys[id];
  };
  if (settings.remindersEnabled) {
    for (const s of slots) {
      if (!s.reminderEnabled) continue;
      items.push({ key: keyFor(s.id), time: addMinutes(s.time, settings.reminderDelayMin) });
    }
    if (settings.endOfDayReminder.enabled) {
      items.push({ key: keyFor(EOD), time: settings.endOfDayReminder.time });
    }
  }
  return { items, keys };
}

// ─── Texto de los avisos (lo compone el dispositivo, no el servidor) ──────────

export interface NotificationText {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface DaySnapshot {
  date: LocalDate;
  /** Comidas del día con su estado. */
  slots: { id: string; name: string; logged: boolean }[];
}

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;

/**
 * Texto de un aviso a partir de lo que hay en el dispositivo.
 * `target` es el id de la comida, `EOD` para el resumen, o `null` si la clave
 * ya no corresponde a nada (horario antiguo): se muestra un aviso genérico.
 */
export function composeNotification(
  target: string | null,
  day: DaySnapshot,
  test = false,
): NotificationText {
  const url = `/dia/${day.date}`;
  if (test) {
    return {
      title: 'Avisos activados',
      body: 'Así te recordaremos registrar tus comidas.',
      url,
      tag: 'test',
    };
  }
  const pending = day.slots.filter((s) => !s.logged).map((s) => s.name);

  if (target === EOD) {
    return pending.length
      ? {
          title:
            pending.length === 1
              ? 'Te falta 1 comida por registrar'
              : `Te faltan ${pending.length} comidas por registrar`,
          body: `${list(pending)}. Toca para completar el día.`,
          url,
          tag: `eod-${day.date}`,
        }
      : {
          title: 'Día completo',
          body: 'Has registrado todas las comidas de hoy.',
          url,
          tag: `eod-${day.date}`,
        };
  }

  const slot = target ? day.slots.find((s) => s.id === target) : undefined;
  if (!slot) {
    return {
      title: 'Diario de comidas',
      body: pending.length ? `Pendiente: ${list(pending)}.` : 'Todo registrado por ahora.',
      url,
      tag: `generic-${day.date}`,
    };
  }
  if (slot.logged) {
    return {
      title: slot.name,
      body: 'Ya lo tienes registrado.',
      url,
      tag: `slot-${slot.id}-${day.date}`,
    };
  }
  return {
    title: slot.name,
    body: '¿Qué has tomado? Toca para registrarlo.',
    url: `${url}/comida/${slot.id}`,
    tag: `slot-${slot.id}-${day.date}`,
  };
}
