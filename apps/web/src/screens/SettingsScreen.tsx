import { REMINDER_DELAYS_MIN, type ReminderDelayMin, type Settings } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, BellOff, ChevronRight, HardDrive, Plus } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, Outlet } from 'react-router';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import {
  getSettings,
  listCurrentSlots,
  MAX_SLOTS,
  setSlotReminder,
  updateSettings,
} from '../db/repo';
import { useNow } from '../lib/useToday';
import { BackupSection } from './BackupSection';
import { InstallSection } from './InstallSection';
import { PushDeviceRow } from './PushDeviceRow';
import { SyncSection } from './SyncSection';

export function SettingsScreen() {
  const db = useDb();
  const { today } = useNow();
  const slots = useLiveQuery(() => listCurrentSlots(db, today), [db, today]);
  const settings = useLiveQuery(() => getSettings(db), [db]);

  const patch = (p: Partial<Omit<Settings, 'updatedAt' | 'timezone'>>) =>
    void updateSettings(db, p);
  const remindersOn = settings?.remindersEnabled ?? true;

  return (
    <>
      <h1 className="mb-4 text-xl font-medium">Ajustes</h1>

      {/* En pantallas anchas: comidas y avisos a la izquierda; datos y cuenta a la derecha. */}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
        <div>
          <section aria-labelledby="slots-title">
            <div className="mb-2 flex items-center justify-between">
              <h2 id="slots-title" className="font-medium">
                Comidas del día
              </h2>
              {slots && slots.length < MAX_SLOTS && (
                <Link
                  to="comida/nueva"
                  className="-mr-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-accent active:bg-neutral-bg"
                >
                  <Plus size={16} aria-hidden /> Añadir
                </Link>
              )}
            </div>
            <ul className="divide-y divide-line rounded-xl border border-line bg-card">
              {slots?.map((s) => (
                <li key={s.id} className="flex items-center gap-2 pr-3">
                  <Link
                    to={`comida/${s.id}`}
                    className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-3 active:bg-neutral-bg"
                  >
                    <span className="w-12 shrink-0 text-sm tabular-nums text-ink-muted">
                      {s.time}
                    </span>
                    <span className="truncate">{s.name}</span>
                    <ChevronRight
                      size={16}
                      className="ml-auto shrink-0 text-ink-muted"
                      aria-hidden
                    />
                  </Link>
                  {s.reminderEnabled && remindersOn ? (
                    <Bell size={16} className="shrink-0 text-ink" aria-hidden />
                  ) : (
                    <BellOff size={16} className="shrink-0 text-ink-muted" aria-hidden />
                  )}
                  <Switch
                    label={`Aviso de ${s.name}`}
                    checked={s.reminderEnabled}
                    onChange={(v) => void setSlotReminder(db, s.id, v)}
                  />
                </li>
              ))}
              {slots?.length === 0 && (
                <li className="p-4 text-center text-sm text-ink-muted">
                  Añade tu primera comida para empezar.
                </li>
              )}
            </ul>
            <p className="mt-1.5 px-1 text-xs text-ink-muted">
              Los cambios se aplican desde hoy. Los días anteriores conservan sus comidas.
            </p>
          </section>

          {settings && (
            <section aria-labelledby="reminders-title" className="mt-6">
              <h2 id="reminders-title" className="mb-2 font-medium">
                Recordatorios
              </h2>
              <div className="divide-y divide-line rounded-xl border border-line bg-card">
                <Row
                  title="Recordatorios"
                  subtitle={remindersOn ? 'Activados' : 'Todos desactivados'}
                >
                  <Switch
                    label="Recordatorios"
                    checked={remindersOn}
                    onChange={(v) => patch({ remindersEnabled: v })}
                  />
                </Row>
                <DelayRow
                  value={settings.reminderDelayMin}
                  disabled={!remindersOn}
                  onChange={(reminderDelayMin) => patch({ reminderDelayMin })}
                />
                <EndOfDayRow
                  settings={settings}
                  disabled={!remindersOn}
                  onChange={(endOfDayReminder) => patch({ endOfDayReminder })}
                />
                <PushDeviceRow />
              </div>
              <p className="mt-1.5 px-1 text-xs text-ink-muted">
                El servidor solo conoce las horas de aviso, no a qué comida corresponden: el texto
                se escribe en tu móvil. No hace falta tener cuenta.
              </p>
            </section>
          )}
        </div>
        <div className="lg:[&>section:first-child]:mt-0">
          <SyncSection />
          <InstallSection />
          <StorageSection />
          <BackupSection />
        </div>
      </div>
      <Outlet />
    </>
  );
}

function Row({
  title,
  subtitle,
  children,
  disabled,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 p-3 ${disabled ? 'opacity-50' : ''}`}>
      <div className="min-w-0">
        <div>{title}</div>
        {subtitle && <div className="text-xs text-ink-muted">{subtitle}</div>}
      </div>
      {children}
    </div>
  );
}

const delayLabel = (m: number) => (m === 0 ? 'A su hora' : m === 60 ? '+1 h' : `+${m} min`);

function DelayRow({
  value,
  disabled,
  onChange,
}: {
  value: ReminderDelayMin;
  disabled: boolean;
  onChange: (v: ReminderDelayMin) => void;
}) {
  const id = useId();
  return (
    <Row title="Avisar si no está registrada" disabled={disabled}>
      <label htmlFor={id} className="sr-only">
        Cuándo avisar de cada comida
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) as ReminderDelayMin)}
        className="h-9 rounded-lg border border-line bg-page px-2 text-sm"
      >
        {REMINDER_DELAYS_MIN.map((m) => (
          <option key={m} value={m}>
            {delayLabel(m)}
          </option>
        ))}
      </select>
    </Row>
  );
}

function EndOfDayRow({
  settings,
  disabled,
  onChange,
}: {
  settings: Settings;
  disabled: boolean;
  onChange: (v: Settings['endOfDayReminder']) => void;
}) {
  const id = useId();
  const { enabled, time } = settings.endOfDayReminder;
  const [draft, setDraft] = useState(time);
  useEffect(() => setDraft(time), [time]);

  return (
    <Row title="Resumen al final del día" subtitle="Si te faltan comidas" disabled={disabled}>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="sr-only">
          Hora del resumen
        </label>
        <input
          id={id}
          type="time"
          value={draft}
          disabled={disabled || !enabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft && draft !== time && onChange({ enabled, time: draft })}
          className="h-9 rounded-lg border border-line bg-page px-2 text-sm tabular-nums"
        />
        <Switch
          label="Resumen al final del día"
          checked={enabled}
          onChange={(v) => onChange({ enabled: v, time })}
        />
      </div>
    </Row>
  );
}

function StorageSection() {
  const [info, setInfo] = useState<{ persisted: boolean; usedMb?: number }>();
  useEffect(() => {
    void (async () => {
      const persisted = (await navigator.storage?.persisted?.()) ?? false;
      const est = await navigator.storage?.estimate?.();
      setInfo({
        persisted,
        usedMb: est?.usage !== undefined ? est.usage / 1024 / 1024 : undefined,
      });
    })();
  }, []);

  if (!info) return null;
  return (
    <section aria-labelledby="storage-title" className="mt-6">
      <h2 id="storage-title" className="mb-2 font-medium">
        Datos en este dispositivo
      </h2>
      <div className="flex items-start gap-3 rounded-xl border border-line bg-card p-3">
        <HardDrive size={18} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden />
        <div className="text-sm">
          <div>
            {info.usedMb !== undefined
              ? `Ocupan ${info.usedMb < 1 ? '<1' : Math.round(info.usedMb)} MB`
              : 'Guardados en el navegador'}
          </div>
          <div className={`text-xs ${info.persisted ? 'text-ok' : 'text-warn'}`}>
            {info.persisted
              ? 'Almacenamiento persistente: el navegador no los borrará.'
              : 'El navegador podría borrarlos si falta espacio. Instala la app para protegerlos.'}
          </div>
        </div>
      </div>
    </section>
  );
}
