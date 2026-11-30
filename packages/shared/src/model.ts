/** Fecha local en formato YYYY-MM-DD. */
export type LocalDate = string;
/** Hora local en formato HH:mm. */
export type LocalTime = string;

export interface MealSlot {
  id: string;
  name: string;
  time: LocalTime;
  order: number;
  reminderEnabled: boolean;
  archived: boolean;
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

export interface Settings {
  remindersEnabled: boolean;
  endOfDayReminder: { enabled: boolean; time: LocalTime };
  reminderDelayMin: number;
  timezone: string;
}

export const DEFAULT_SLOTS: ReadonlyArray<Pick<MealSlot, 'name' | 'time'>> = [
  { name: 'Desayuno', time: '08:00' },
  { name: 'Media mañana', time: '11:00' },
  { name: 'Comida', time: '14:00' },
  { name: 'Merienda', time: '17:30' },
  { name: 'Cena', time: '21:00' },
];
