/** Fecha local en formato YYYY-MM-DD. */
export type LocalDate = string;
/** Hora local en formato HH:mm. */
export type LocalTime = string;

/**
 * Franja de comida configurable. Las franjas se ordenan por hora.
 * La vigencia permite añadir o quitar franjas sin alterar el progreso de días pasados.
 */
export interface MealSlot {
  id: string;
  name: string;
  time: LocalTime;
  reminderEnabled: boolean;
  /** Primer día en que aplica (inclusive). Sin valor: desde siempre. */
  activeFrom?: LocalDate;
  /** Día en que deja de aplicar (exclusivo). Sin valor: sigue activa. */
  activeUntil?: LocalDate;
  updatedAt: number;
}

export interface MealEntry {
  id: string;
  date: LocalDate;
  slotId: string;
  description: string;
  photoId?: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

export type Scale1to5 = 1 | 2 | 3 | 4 | 5;

export interface DayLog {
  date: LocalDate;
  gym: boolean;
  exercise: string;
  exerciseMinutes?: number;
  stress?: Scale1to5;
  workload?: Scale1to5;
  notes: string;
  updatedAt: number;
}

export const REMINDER_DELAYS_MIN = [0, 15, 30, 60] as const;
export type ReminderDelayMin = (typeof REMINDER_DELAYS_MIN)[number];

export interface Settings {
  /** Interruptor general de todos los recordatorios. */
  remindersEnabled: boolean;
  /** Resumen al final del día si faltan comidas. */
  endOfDayReminder: { enabled: boolean; time: LocalTime };
  /** Minutos tras la hora de la franja antes de avisar si no está registrada. */
  reminderDelayMin: ReminderDelayMin;
  /** Zona horaria IANA del dispositivo, para programar los avisos en el servidor. */
  timezone: string;
  updatedAt: number;
}

export const DEFAULT_SETTINGS: Omit<Settings, 'timezone' | 'updatedAt'> = {
  remindersEnabled: true,
  endOfDayReminder: { enabled: true, time: '22:30' },
  reminderDelayMin: 30,
};

export const DEFAULT_SLOTS: ReadonlyArray<Pick<MealSlot, 'name' | 'time'>> = [
  { name: 'Desayuno', time: '08:00' },
  { name: 'Media mañana', time: '11:00' },
  { name: 'Comida', time: '14:00' },
  { name: 'Merienda', time: '17:30' },
  { name: 'Cena', time: '21:00' },
];
