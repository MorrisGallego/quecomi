import type { MealEntry, MealSlot } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Images, LoaderCircle, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useDb } from '../db/DbContext';
import { deleteMeal, saveMeal } from '../db/repo';
import { compressPhoto } from '../lib/photo';
import { useObjectUrl } from '../lib/useObjectUrl';

export function MealEditor() {
  const { date = '', slotId = '' } = useParams();
  const db = useDb();
  const navigate = useNavigate();
  const location = useLocation();

  const data = useLiveQuery(async () => {
    const [slot, entry] = await Promise.all([
      db.slots.get(slotId),
      db.entries.where({ date, slotId }).first(),
    ]);
    const live = entry && !entry.deleted ? entry : undefined;
    const photo = live?.photoId ? await db.photos.get(live.photoId) : undefined;
    return { slot, entry: live, photoBlob: photo?.blob };
  }, [db, date, slotId]);

  // Si se llegó desde la pantalla del día, "atrás" cierra la hoja; si fue un enlace directo, se reemplaza.
  const close = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(`/dia/${date}`, { replace: true });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center">
      <button
        type="button"
        aria-label="Cerrar"
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 bg-black/45"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="meal-editor-title"
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {data?.slot ? (
          <EditorForm
            key={data.entry?.updatedAt ?? 'new'}
            date={date}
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
      </div>
    </div>
  );
}

type PhotoState = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; blob: Blob; thumb: Blob };

function EditorForm({
  date,
  slot,
  entry,
  photoBlob,
  onDone,
}: {
  date: string;
  slot: MealSlot;
  entry: MealEntry | undefined;
  photoBlob: Blob | undefined;
  onDone: () => void;
}) {
  const db = useDb();
  const textId = useId();
  const [description, setDescription] = useState(entry?.description ?? '');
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
    setBusy('save');
    try {
      await saveMeal(db, {
        date,
        slotId: slot.id,
        description,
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
    await deleteMeal(db, date, slot.id);
    onDone();
  };

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 id="meal-editor-title" className="text-base font-medium">
          {slot.name} <span className="text-sm font-normal text-ink-muted">· {slot.time}</span>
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
            alt={`Foto de ${slot.name}`}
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
