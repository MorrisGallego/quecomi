import type { MealEntry } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { ImageIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useDb } from '../db/DbContext';
import { useObjectUrl } from '../lib/useObjectUrl';

/** Miniatura de la foto de una toma, o un icono si no tiene. */
export function MealThumb({
  entry,
  fallback,
}: {
  entry: MealEntry | undefined;
  fallback: ReactNode;
}) {
  const db = useDb();
  const thumb = useLiveQuery(
    async () => (entry?.photoId ? (await db.photos.get(entry.photoId))?.thumb : undefined),
    [db, entry?.photoId],
  );
  const thumbUrl = useObjectUrl(thumb);
  return (
    <div
      className={`flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg ${
        entry ? 'bg-warn-bg text-warn' : 'bg-neutral-bg text-ink-muted'
      }`}
    >
      {thumbUrl ? (
        <img src={thumbUrl} alt="" className="size-full object-cover" />
      ) : entry?.photoId ? (
        <ImageIcon size={20} aria-hidden />
      ) : (
        fallback
      )}
    </div>
  );
}
