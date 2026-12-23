import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useServices } from '../../services/container';
import { resizeImage } from '../../lib/image';
import { MAX_WEIGHT_KG, parseKg } from '../../lib/weight';
import { logger } from '../../lib/logger';
import { cycleLevel, describeLevels, musclesOf, toColumns, type MuscleKey } from '../../lib/muscles';
import MuscleButtons from '../../components/MuscleButtons';
import MuscleMap from '../../components/MuscleMap';
import { ValidationError } from '../../lib/errors';
import type { Exercise, Local } from '../../db/types';

interface Props {
  exercise: Local<Exercise> | null;
  onDone: () => void;
  onCancel: () => void;
}

export default function ExerciseForm({ exercise, onDone, onCancel }: Props) {
  const { exercises, routines } = useServices();
  const [name, setName] = useState(exercise?.name ?? '');
  const [kind, setKind] = useState<Exercise['kind']>(exercise?.kind ?? 'reps');
  const [notes, setNotes] = useState(exercise?.notes ?? '');
  const [levels, setLevels] = useState(() => musclesOf(exercise ?? {}));
  // WHY: muscles are only written if the user changed them, so saving a new name can't drop muscle keys a newer
  // app version stored and this one doesn't know.
  const [musclesTouched, setMusclesTouched] = useState(false);
  const [perSide, setPerSide] = useState(exercise?.per_side ?? false);
  const [weighted, setWeighted] = useState(exercise?.weight_kg != null);
  // A string draft so the field can be cleared while typing.
  const [weight, setWeight] = useState(exercise?.weight_kg == null ? '0' : String(exercise.weight_kg));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Saving mid-resize would store the exercise without the photo the user just picked.
  const [resizing, setResizing] = useState(false);

  // Photo changes are staged and only written on Save, so Cancel leaves storage untouched.
  const [stored, setStored] = useState<Blob | null>(null);
  const [newPhoto, setNewPhoto] = useState<Blob | null>(null);
  const [removed, setRemoved] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const exerciseId = exercise?.id;
  // WHY: if setPhoto fails after create, a retry must update this row instead of creating a duplicate.
  const createdId = useRef<string | null>(null);
  const hadPhoto = exercise?.has_photo ?? false;

  useEffect(() => {
    if (!exerciseId || !hadPhoto) return;
    let cancelled = false;
    exercises
      .getPhoto(exerciseId)
      .then((blob) => {
        if (!cancelled) setStored(blob);
      })
      .catch((err) => logger.error('ExerciseForm.loadPhoto', err, { id: exerciseId }));
    return () => {
      cancelled = true;
    };
  }, [exercises, exerciseId, hadPhoto]);

  const shown = removed ? null : (newPhoto ?? stored);
  useEffect(() => {
    if (!shown) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(shown);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [shown]);

  function tapMuscle(key: MuscleKey) {
    setLevels((prev) => ({ ...prev, [key]: cycleLevel(prev[key]) }));
    setMusclesTouched(true);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setResizing(true);
    try {
      setNewPhoto(await resizeImage(file));
      setRemoved(false);
      setError(null);
    } catch (err) {
      logger.error('ExerciseForm.onFile', err, { type: file.type });
      setError(err instanceof ValidationError ? err.message : 'Could not read image');
    } finally {
      setResizing(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (resizing) return;
    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    // Blank on a Weighted exercise means 0, not unweighted: Bodyweight is the way to say "no weight".
    const weightKg = weighted ? (parseKg(weight) ?? 0) : null;
    if (weightKg === 'invalid') {
      setError(`Weight must be between 0 and ${MAX_WEIGHT_KG} kg`);
      return;
    }
    setSaving(true);
    try {
      const fields = { name: name.trim(), kind, notes, weight_kg: weightKg, per_side: perSide, ...(musclesTouched ? toColumns(levels) : {}) };
      let id = exerciseId ?? createdId.current;
      if (id) await exercises.update(id, fields);
      else {
        id = (await exercises.create({ ...fields, has_photo: false })).id;
        createdId.current = id;
      }

      // Create first, then attach the photo: setPhoto needs an existing row.
      if (newPhoto) await exercises.setPhoto(id, newPhoto);
      else if (removed && hadPhoto) await exercises.removePhoto(id);
      onDone();
    } catch (err) {
      logger.error('ExerciseForm.onSubmit', err, { id: exerciseId });
      setError(err instanceof Error ? err.message : 'Could not save exercise');
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!exercise) return;
    try {
      // Routines keep pointing at a deleted exercise and then refuse to start, so warn up front.
      const usedIn = (await routines.usingExercise(exercise.id)).map((r) => r.name);
      const warning = usedIn.length > 0 ? ` Used in ${usedIn.join(', ')} — those routines will need editing.` : '';
      if (!window.confirm(`Delete ${exercise.name}?${warning}`)) return;
      await exercises.remove(exercise.id);
      onDone();
    } catch (err) {
      logger.error('ExerciseForm.onDelete', err, { id: exercise.id });
      setError(err instanceof Error ? err.message : 'Could not delete exercise');
    }
  }

  return (
    <form className="exercise-form" onSubmit={onSubmit} noValidate>
      <h1>{exercise ? 'Edit exercise' : 'New exercise'}</h1>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <fieldset className="muscle-field">
        <legend>Muscles</legend>
        <MuscleMap levels={levels} onTap={tapMuscle} />
        <p className="muscle-summary" aria-live="polite">{describeLevels(levels)}</p>
        <p className="muscle-hint">Tap a muscle once for main, twice for also helps.</p>
        <MuscleButtons levels={levels} onTap={tapMuscle} />
      </fieldset>
      <fieldset className="seg-field">
        <legend>Kind</legend>
        <div className="seg-options">
          <label>
            <input type="radio" name="kind" checked={kind === 'reps'} onChange={() => setKind('reps')} />
            Reps
          </label>
          <label>
            <input type="radio" name="kind" checked={kind === 'time'} onChange={() => setKind('time')} />
            Time
          </label>
        </div>
      </fieldset>
      {/* Per side: the target counts EACH side (5 reps = 5 left + 5 right); timed ones get a timer per side. */}
      <label className="checkbox-row">
        <span className="checkbox-text">Per side<small>The target counts each side: 5 reps = 5 left + 5 right</small></span>
        <input type="checkbox" role="switch" aria-label="Per side" checked={perSide} onChange={(e) => setPerSide(e.target.checked)} />
      </label>
      <fieldset className="seg-field">
        <legend>Load</legend>
        <div className="seg-options">
          <label>
            <input type="radio" name="load" checked={!weighted} onChange={() => setWeighted(false)} />
            Bodyweight
          </label>
          <label>
            <input type="radio" name="load" checked={weighted} onChange={() => setWeighted(true)} />
            Weighted
          </label>
        </div>
      </fieldset>
      {weighted && (
        <div className="weight-row">
          <span aria-hidden="true">Weight</span>
          <input type="text" inputMode="decimal" aria-label="Weight (kg)" value={weight}
            onChange={(e) => setWeight(e.target.value)} onFocus={(e) => e.target.select()} />
          <span className="muted">kg</span>
        </div>
      )}
      <label>
        Notes
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label>
        Photo
        {/* No capture attribute: iOS then offers both camera and photo library. */}
        <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} />
      </label>
      {previewUrl && (
        <div className="exercise-preview">
          <img src={previewUrl} alt="Exercise preview" />
          <button
            type="button"
            onClick={() => {
              setRemoved(true);
              setNewPhoto(null);
            }}
          >
            Remove photo
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="exercise-form-actions">
        <button type="submit" className="primary" disabled={saving || resizing}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {exercise && (
        <button type="button" className="danger" onClick={() => void onDelete()}>
          Delete
        </button>
      )}
    </form>
  );
}
