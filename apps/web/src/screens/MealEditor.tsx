import { isExtraSlotId, type MealEntry, type MealSlot, slotOpensAt } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Images, LoaderCircle, MapPin, Trash2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { Sheet, useCloseTo } from '../components/Sheet';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import { deleteMeal, newExtraSlotId, saveMeal, slotStatus } from '../db/repo';
import { compressPhoto } from '../lib/photo';
import { useObjectUrl } from '../lib/useObjectUrl';
import { useNow } from '../lib/useToday';

/**
 * Editor de una comida: `/dia/:date/comida/:slotId` (comida configurada o
 * extraordinaria ya creada) o `/dia/:date/extra` (extraordinaria nueva).
 */
export function MealEditor({ newExtra = false }: { newExtra?: boolean }) {
  const params = useParams();
  const date = params.date ?? '';
  const db = useDb();
  const close = useCloseTo(`/dia/${date}`);
  // El id de un extraordinario nuevo se fija al abrir (estable mientras se edita).
  const [freshId] = useState(newExtraSlotId);
  const slotId = newExtra ? freshId : (params.slotId ?? '');
  const extra = isExtraSlotId(slotId);

  const data = useLiveQuery(async () => {
    const [slot, entry] = await Promise.all([
      extra ? undefined : db.slots.get(slotId),
      db.entries.where({ date, slotId }).first(),
    ]);
    const live = entry && !entry.deleted ? entry : undefined;
    const photo = live?.photoId ? await db.photos.get(live.photoId) : undefined;
    return { slot, entry: live, photoBlob: photo?.blob };
  }, [db, date, slotId, extra]);

  const { now, today } = useNow();
  const ready = data && (extra ? newExtra || data.entry : data.slot);
  // Comida planificada de hoy que aún no se ha abierto (y sin nada registrado).
  const locked = !!data?.slot && slotStatus(data.slot, data.entry, date, now, today) === 'locked';

  return (
    <Sheet labelledBy="meal-editor-title" onClose={close}>
      {ready && locked && data.slot ? (
        <div className="py-2 text-center">
          <h2 id="meal-editor-title" className="text-base font-medium">
            {data.slot.name} · {data.slot.time}
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            Podrás registrarla desde las {slotOpensAt(data.slot.time)}. Si has comido algo antes,
            añádelo como algo fuera de horario.
          </p>
          <button
            type="button"
            onClick={close}
            className="mt-4 h-11 w-full rounded-lg border border-line text-sm active:bg-neutral-bg"
          >
            Entendido
          </button>
        </div>
      ) : ready ? (
        <EditorForm
          key={data.entry?.updatedAt ?? 'new'}
          date={date}
          slotId={slotId}
          slot={data.slot}
          entry={data.entry}
          photoBlob={data.photoBlob}
          onDone={close}
        />
      ) : data ? (
        <p className="py-6 text-center text-sm text-ink-muted">Esta comida ya no existe.</p>
      ) : (
        <div className="h-40" />
      )}
    </Sheet>
  );
}

type PhotoState = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; blob: Blob; thumb: Blob };

const pad = (n: number) => String(n).padStart(2, '0');

function EditorForm({
  date,
  slotId,
  slot,
  entry,
  photoBlob,
  onDone,
}: {
  date: string;
  slotId: string;
  /** Comida configurada; ausente en los registros extraordinarios. */
  slot: MealSlot | undefined;
  entry: MealEntry | undefined;
  photoBlob: Blob | undefined;
  onDone: () => void;
}) {
  const db = useDb();
  const textId = useId();
  const nameId = useId();
  const timeId = useId();
  const { now, today } = useNow();
  const isExtra = !slot;
  const [name, setName] = useState(entry?.extra?.name ?? '');
  const [time, setTime] = useState(
    entry?.extra?.time ??
      (date === today ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : '12:00'),
  );
  const label = slot?.name ?? (name.trim() || 'Fuera de horario');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [ateOut, setAteOut] = useState(entry?.ateOut ?? false);
  const [photo, setPhoto] = useState<PhotoState>({ kind: 'keep' });
  const [busy, setBusy] = useState<'photo' | 'save' | null>(null);
  const [error, setError] = useState('');
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const shownBlob =
    photo.kind === 'new' ? photo.blob : photo.kind === 'keep' ? photoBlob : undefined;
  const previewUrl = useObjectUrl(shownBlob);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('photo');
    setError('');
    try {
      setPhoto({ kind: 'new', ...(await compressPhoto(file)) });
    } catch {
      setError('No se pudo leer la imagen. Prueba con otra.');
    } finally {
      setBusy(null);
    }
  };

  const onSave = async () => {
    const hasPhoto = photo.kind === 'new' || (photo.kind === 'keep' && !!photoBlob);
    if (!description.trim() && !hasPhoto) {
      setError('Escribe qué has comido o añade una foto.');
      return;
    }
    if (isExtra && !time) {
      setError('Indica la hora.');
      return;
    }
    setBusy('save');
    try {
      await saveMeal(db, {
        date,
        slotId,
        description,
        ateOut,
        extra: isExtra ? { name, time } : undefined,
        photo:
          photo.kind === 'keep'
            ? undefined
            : photo.kind === 'remove'
              ? null
              : { blob: photo.blob, thumb: photo.thumb },
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
      setBusy(null);
    }
  };

  const onDelete = async () => {
    await deleteMeal(db, date, slotId);
    onDone();
  };

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 id="meal-editor-title" className="text-base font-medium">
          {slot ? (
            <>
              {slot.name} <span className="text-sm font-normal text-ink-muted">· {slot.time}</span>
            </>
          ) : (
            'Fuera de horario'
          )}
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

      {isExtra && (
        <div className="mb-3 flex gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor={nameId} className="mb-1 block text-xs text-ink-muted">
              Qué ha sido (opcional)
            </label>
            <input
              id={nameId}
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              placeholder="Picoteo, café, cena fuera…"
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
      )}

      <label htmlFor={textId} className="sr-only">
        Qué has comido
      </label>
      <textarea
        id={textId}
        value={description}
        onChange={(e) => {
          setDescription(e.target.value);
          setError('');
        }}
        rows={3}
        placeholder="Qué has comido"
        className="w-full resize-none rounded-lg border border-line bg-page px-3 py-2 text-base"
      />
      {error && (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-line py-1.5 pr-1.5 pl-3">
        <span className="flex items-center gap-2 text-sm">
          <MapPin size={16} aria-hidden className="text-ink-muted" /> Comí fuera de casa
        </span>
        <Switch label="Comí fuera de casa" checked={ateOut} onChange={setAteOut} />
      </div>

      <div className="my-3 flex gap-2">
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line text-sm active:bg-neutral-bg"
        >
          <Camera size={18} aria-hidden /> Cámara
        </button>
        <button
          type="button"
          onClick={() => galleryRef.current?.click()}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line text-sm active:bg-neutral-bg"
        >
          <Images size={18} aria-hidden /> Galería
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onFile}
          hidden
          data-testid="camera-input"
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          onChange={onFile}
          hidden
          data-testid="gallery-input"
        />
      </div>

      {busy === 'photo' && (
        <div className="mb-3 flex h-24 items-center justify-center gap-2 rounded-lg bg-neutral-bg text-sm text-ink-muted">
          <LoaderCircle size={18} className="animate-spin" aria-hidden /> Procesando foto…
        </div>
      )}
      {previewUrl && busy !== 'photo' && (
        <div className="relative mb-3">
          <img
            src={previewUrl}
            alt={`Foto de ${label}`}
            className="max-h-64 w-full rounded-lg object-cover"
          />
          <button
            type="button"
            onClick={() => setPhoto({ kind: 'remove' })}
            aria-label="Quitar foto"
            className="absolute top-2 right-2 rounded-full bg-black/55 p-2 text-white"
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}

      <div className="flex gap-2">
        {entry && (
          <button
            type="button"
            onClick={onDelete}
            className="h-11 flex-1 rounded-lg border border-line text-sm text-danger active:bg-neutral-bg"
          >
            Borrar
          </button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={busy !== null}
          className="h-11 flex-[2] rounded-lg bg-primary text-sm font-medium text-on-primary active:opacity-90"
        >
          {busy === 'save' ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </>
  );
}
