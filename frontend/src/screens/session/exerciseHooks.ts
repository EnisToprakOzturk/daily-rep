import { useEffect, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { Exercise, Local } from '../../db/types';

// undefined = still loading, null = missing (deleted or failed to load).
export function useExercise(id: string | undefined): Local<Exercise> | null | undefined {
  const { exercises } = useServices();
  const [loaded, setLoaded] = useState<{ id: string; ex: Local<Exercise> | null } | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    exercises
      .get(id)
      .then((ex) => {
        if (!cancelled) setLoaded({ id, ex });
      })
      .catch((err) => {
        logger.error('useExercise', err, { id });
        if (!cancelled) setLoaded({ id, ex: null });
      });
    return () => {
      cancelled = true;
    };
  }, [exercises, id]);

  // Tagging the result with its id means a swap never shows the previous exercise's name.
  return loaded && loaded.id === id ? loaded.ex : undefined;
}

export function exerciseName(ex: Local<Exercise> | null | undefined): string {
  if (ex === undefined) return '…';
  return ex === null ? 'Unknown exercise' : ex.name;
}

export function usePhotoUrl(id: string | undefined): string | null {
  const { exercises } = useServices();
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let created: string | null = null;
    exercises
      .getPhoto(id)
      .then((blob) => {
        if (cancelled || !blob) return;
        created = URL.createObjectURL(blob);
        setPhoto({ id, url: created });
      })
      .catch((err) => logger.error('usePhotoUrl', err, { id }));
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      setPhoto(null);
    };
  }, [exercises, id]);

  return photo && photo.id === id ? photo.url : null;
}
