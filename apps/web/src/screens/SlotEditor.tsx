import type { MealSlot } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { useParams } from 'react-router';
import { Sheet, useCloseTo } from '../components/Sheet';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import { createSlot, MAX_SLOT_NAME, retireSlot, updateSlot } from '../db/repo';
import { useNow } from '../lib/useToday';

/** Hoja para crear (`/ajustes/comida/nueva`) o editar una franja. */
export function SlotEditor() {
  const { slotId } = useParams();
  const db = useDb();
  const close = useCloseTo('/ajustes');
  const isNew = !slotId;
  const slot = useLiveQuery(
    async () => (slotId ? ((await db.slots.get(slotId)) ?? null) : null),
    [db, slotId],
  );

  return (
    <Sheet labelledBy="slot-editor-title" onClose={close}>
      {isNew || slot ? (
        <SlotForm key={slot?.id ?? 'new'} slot={slot ?? undefined} onDone={close} />
      ) : slot === null ? (
        <p className="py-6 text-center text-sm text-ink-muted">Esta comida ya no existe.</p>
      ) : (
        <div className="h-40" />
      )}
    </Sheet>
  );
}

function SlotForm({ slot, onDone }: { slot?: MealSlot; onDone: () => void }) {
  const db = useDb();
  const { today } = useNow();
  const nameId = useId();
  const timeId = useId();
  const [name, setName] = useState(slot?.name ?? '');
  const [time, setTime] = useState(slot?.time ?? '');
  const [reminder, setReminder] = useState(slot?.reminderEnabled ?? true);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const onSave = async () => {
    if (!time) {
      setError('Elige una hora.');
      return;
    }
    try {
      const input = { name, time, reminderEnabled: reminder };
      if (slot) await updateSlot(db, slot.id, input, today);
      else await createSlot(db, input, today);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    }
  };

  const onRemove = async () => {
    if (!slot) return;
    await retireSlot(db, slot.id, today);
    onDone();
  };

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h2 id="slot-editor-title" className="text-base font-medium">
          {slot ? 'Editar comida' : 'Nueva comida'}
        </h2>
        <button
          type="button"
          onClick={onDone}
          aria-label="Cerrar"
          className="-mr-2 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex gap-2">
        <div className="flex-1">
          <label htmlFor={nameId} className="mb-1 block text-xs text-ink-muted">
            Nombre
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={MAX_SLOT_NAME}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            placeholder="Merienda"
            autoComplete="off"
            className="h-11 w-full rounded-lg border border-line bg-page px-3 text-base"
          />
        </div>
        <div className="w-28">
          <label htmlFor={timeId} className="mb-1 block text-xs text-ink-muted">
            Hora
          </label>
          <input
            id={timeId}
            type="time"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              setError('');
            }}
            className="h-11 w-full rounded-lg border border-line bg-page px-2 text-base tabular-nums"
          />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <span>Recordatorio</span>
        <Switch label="Recordatorio" checked={reminder} onChange={setReminder} />
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}

      {confirmRemove ? (
        <div className="mt-5 rounded-lg border border-line p-3">
          <p className="text-sm">
            ¿Quitar «{slot?.name}» a partir de hoy? Los registros de días anteriores se conservan.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmRemove(false)}
              className="h-10 flex-1 rounded-lg border border-line text-sm active:bg-neutral-bg"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="h-10 flex-1 rounded-lg border border-danger text-sm text-danger active:bg-neutral-bg"
            >
              Quitar comida
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex gap-2">
          {slot && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              className="h-11 flex-1 rounded-lg border border-line text-sm text-danger active:bg-neutral-bg"
            >
              Quitar
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            className="h-11 flex-[2] rounded-lg bg-primary text-sm font-medium text-on-primary active:opacity-90"
          >
            Guardar
          </button>
        </div>
      )}
    </>
  );
}
