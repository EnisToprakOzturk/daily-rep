import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { ValidationError } from '../../lib/errors';
import { combineLevels, describeLevels, muscleName, musclesOf } from '../../lib/muscles';
import { notCovered } from '../../services/muscles';
import MuscleMap from '../../components/MuscleMap';
import type { Exercise, Local, Routine, RoutineExercise } from '../../db/types';
import { shareText } from '../../services/export/share';
import { encodeRoutine } from '../../services/share/routineLink';
import { shareMessage, toShared } from '../../services/share/routineShare';
import MovePicker from './MovePicker';
import ItemRow, { NumberField } from './ItemRow';

interface Props {
  routineId: string;
  onClose: () => void;
}

type Item = Local<RoutineExercise>;
type Segment = { group: string | null; items: Item[] };

// Adjacent items sharing a superset_group form one box; everything else is a lone row.
function toSegments(items: Item[]): Segment[] {
  const out: Segment[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (item.superset_group && last && last.group === item.superset_group) last.items.push(item);
    else out.push({ group: item.superset_group, items: [item] });
  }
  return out;
}

export default function RoutineEditor({ routineId, onClose }: Props) {
  const { routines, exercises } = useServices();
  const [routine, setRoutine] = useState<Local<Routine> | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [library, setLibrary] = useState<Local<Exercise>[]>([]);
  const [name, setName] = useState('');
  // Apart from `error`, which the next change that works clears: adding a move would hide this one unread.
  const [nameError, setNameError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  // Counts returns from the picker, so each one scrolls once, after the list with the new move has rendered.
  const [returns, setReturns] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Apart from `error`: a share that works says nothing about a change that could not be saved.
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  // WHY: inputs stay disabled until the routine has loaded so a blur can never write blank state.
  const loaded = routine !== null;

  const reload = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const [{ routine: r, items: rows }, lib] = await Promise.all([routines.get(routineId), exercises.list()]);
      if (isStale()) return;
      setRoutine(r);
      setName(r.name);
      setItems(rows);
      setLibrary(lib);
      setSelected((prev) => new Set([...prev].filter((id) => rows.some((i) => i.id === id))));
    } catch (err) {
      logger.error('RoutineEditor.reload', err, { routineId });
      if (!isStale()) setError('Could not load routine');
    }
  }, [routines, exercises, routineId]);

  useEffect(() => {
    let stale = false;
    void reload(() => stale);
    return () => { stale = true; };
  }, [reload]);

  // The picker replaces this view, so the page would otherwise stay at the picker's position: the top.
  // "Add exercise" is where the user was, and a new move appears right above it.
  useEffect(() => {
    if (returns === 0) return;
    addButton.current?.scrollIntoView?.({ block: 'center' });
    addButton.current?.focus({ preventScroll: true });
  }, [returns]);

  // The changes still being saved, and whether the last one worked. Share waits for them.
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));

  const byId = useMemo(() => new Map(library.map((e) => [e.id, e])), [library]);

  // Every mutation goes through here so errors are logged and surfaced the same way.
  function run(action: string, fn: () => Promise<unknown>, ctx: Record<string, unknown> = {}): Promise<boolean> {
    const before = saving.current;
    const mine = change(action, fn, ctx);
    const both = Promise.all([before, mine]).then(([, ok]) => {
      // A failure only stops a Share that was waiting for it, not every later one.
      if (saving.current === both) saving.current = Promise.resolve(true);
      return ok;
    });
    saving.current = both;
    return mine;
  }

  async function change(action: string, fn: () => Promise<unknown>, ctx: Record<string, unknown>): Promise<boolean> {
    let ok = false;
    try {
      await fn();
      setError(null);
      ok = true;
    } catch (err) {
      logger.error(`RoutineEditor.${action}`, err, { routineId, ...ctx });
      setError(err instanceof ValidationError ? err.message : `Could not ${action}`);
    }
    await reload();
    return ok;
  }

  async function saveName() {
    if (!routine) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setName(routine.name);
      setNameError('Name is required');
      return;
    }
    if (trimmed === routine.name) return;
    await run('rename routine', () => routines.rename(routineId, trimmed), { name: trimmed });
  }

  async function deleteRoutine() {
    if (!window.confirm(`Delete routine "${routine?.name ?? ''}"?`)) return;
    try {
      await routines.remove(routineId);
      onClose();
    } catch (err) {
      logger.error('RoutineEditor.delete', err, { routineId });
      setError('Could not delete routine');
    }
  }

  async function share() {
    setShareStatus(null);
    setShareError(null);
    try {
      // Fields save when they lose focus, which an iPhone doesn't always do on a tap. Without this, a number typed
      // just before the tap would be sent with its old value.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      // A change that failed shows its own error; sharing something else than the screen shows would hide it.
      if (!(await saving.current)) return;
      const [saved, moves] = await Promise.all([routines.get(routineId), exercises.list()]);
      const shared = toShared(saved.routine.name, saved.items, moves);
      const outcome = await shareText(shareMessage(shared, await encodeRoutine(shared)));
      logger.debug('RoutineEditor.share', outcome, { routineId, moves: shared.items.length });
      if (outcome === 'copied') setShareStatus('Copied. Paste it into a chat.');
    } catch (err) {
      logger.error('RoutineEditor.share', err, { routineId });
      setShareError(err instanceof ValidationError ? err.message : 'Could not share this routine');
    }
  }

  function addExercise(ex: Local<Exercise>) {
    setPicking(false);
    void run('add exercise', () => routines.addItem(routineId, {
      exercise_id: ex.id,
      target_sets: 3,
      target_reps: ex.kind === 'reps' ? 10 : null,
      target_seconds: ex.kind === 'time' ? 30 : null,
      rest_seconds: 90,
      superset_group: null,
    }), { exerciseId: ex.id }).then((ok) => {
      // After a failure the page stays at the top, where the error is.
      if (ok) setReturns((n) => n + 1);
    });
  }

  function updateItem(item: Item, patch: Partial<RoutineExercise>) {
    return run('save exercise', async () => {
      // WHY: a superset shares one set count, so a sets change must reach every member.
      if ('target_sets' in patch && item.superset_group) {
        const members = items.filter((i) => i.superset_group === item.superset_group);
        await Promise.all(members.map((m) => routines.updateItem(m.id, patch)));
      } else {
        await routines.updateItem(item.id, patch);
      }
    }, { itemId: item.id });
  }

  function updateWeight(item: Item, kg: number) {
    return run('save weight', async () => {
      await routines.updateItem(item.id, { weight_kg: kg });
      await exercises.adoptStartingWeight(item.exercise_id, kg);
    }, { itemId: item.id, exerciseId: item.exercise_id, kg });
  }

  function removeItem(item: Item) {
    void run('remove exercise', async () => {
      await routines.removeItem(item.id);
      // A superset of one is meaningless, so dissolve it.
      if (item.superset_group) {
        const rest = items.filter((i) => i.superset_group === item.superset_group && i.id !== item.id);
        if (rest.length < 2) {
          logger.debug('RoutineEditor.removeItem', 'ungrouping superset left with fewer than 2 members', { group: item.superset_group });
          await routines.ungroup(item.superset_group);
        }
      }
    }, { itemId: item.id });
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    void run('move exercise', async () => {
      // Moving is per item, so a move that pulls a group's members apart must dissolve that group first.
      const groups = new Set(items.map((i) => i.superset_group).filter((g): g is string => g !== null));
      for (const g of groups) {
        const pos = next.map((i, p) => (i.superset_group === g ? p : -1)).filter((p) => p >= 0);
        if (pos[pos.length - 1] - pos[0] !== pos.length - 1) {
          logger.debug('RoutineEditor.move', 'move would split a superset; ungrouping first', { group: g });
          await routines.ungroup(g);
        }
      }
      await routines.reorder(routineId, next.map((i) => i.id));
    }, { index, direction });
  }

  const selectedIdx = items.map((it, i) => (selected.has(it.id) ? i : -1)).filter((i) => i >= 0);
  // Already-grouped items are excluded so grouping can never leave a one-member superset behind.
  const canGroup =
    selectedIdx.length >= 2 &&
    selectedIdx.every((v, i) => i === 0 || v === selectedIdx[i - 1] + 1) &&
    selectedIdx.every((i) => items[i].superset_group === null);

  function groupSelected() {
    if (!canGroup) return;
    const chosen = selectedIdx.map((i) => items[i]);
    void run('group superset', async () => {
      await routines.groupSuperset(chosen.map((c) => c.id), chosen[0].target_sets);
      setSelected(new Set());
    });
  }

  const segments = toSegments(items);
  const letters = new Map<string, string>();
  for (const s of segments) {
    if (s.group && !letters.has(s.group)) letters.set(s.group, String.fromCharCode(65 + letters.size));
  }

  function renderRow(item: Item, group: Segment | null) {
    const index = items.indexOf(item);
    return (
      <ItemRow key={item.id} item={item} exercise={byId.get(item.exercise_id)} disabled={!loaded}
        inGroup={group !== null} isLastInGroup={group !== null && group.items[group.items.length - 1] === item}
        selected={selected.has(item.id)} canMoveUp={index > 0} canMoveDown={index < items.length - 1}
        onSelect={(on) => setSelected((prev) => {
          const next = new Set(prev);
          if (on) next.add(item.id); else next.delete(item.id);
          return next;
        })}
        onChange={(patch) => updateItem(item, patch)}
        onWeightChange={(kg) => updateWeight(item, kg)}
        onMove={(d) => move(index, d)}
        onRemove={() => removeItem(item)} />
    );
  }

  // A deleted exercise is not in the library, so it adds nothing here.
  const levels = combineLevels(items.map((i) => musclesOf(byId.get(i.exercise_id) ?? {})));
  const missing = notCovered(levels).map((k) => muscleName(k).toLowerCase());

  if (picking) return <MovePicker library={library} onPick={addExercise} onClose={() => { setPicking(false); setReturns((n) => n + 1); }} />;

  return (
    <section className="routine-editor">
      <div className="editor-top">
        <button type="button" className="back-btn" onClick={onClose}><span className="chev" aria-hidden="true">‹</span>Routines</button>
        <button type="button" className="share-btn" disabled={!loaded} onClick={() => void share()}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8" /></svg>
          Share
        </button>
      </div>
      {shareStatus && <p className="flash" role="status">{shareStatus}</p>}
      <h1>Edit routine</h1>
      <label className="editor-name">
        <span>Routine name</span>
        <input value={name} disabled={!loaded} onChange={(e) => { setName(e.target.value); setNameError(null); }} onBlur={() => void saveName()} />
      </label>
      {nameError && <p className="form-error" role="alert">{nameError}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {shareError && <p className="form-error" role="alert">{shareError}</p>}

      {Object.keys(levels).length > 0 && (
        <div className="editor-muscles">
          <MuscleMap levels={levels} />
          <p className="muscle-summary">{describeLevels(levels)}</p>
          {missing.length > 0 && <p className="muscle-hint">Not covered: {missing.join(', ')}</p>}
        </div>
      )}

      <ul className="item-list">
        {segments.map((seg) => {
          // A lone item whose group tag is stale (fewer than 2 live members) renders as a plain row.
          if (!seg.group || seg.items.length < 2) return renderRow(seg.items[0], null);
          const label = `Superset ${letters.get(seg.group)}`;
          return (
            <li key={seg.group} className="superset-box">
              <div role="group" aria-label={label}>
                <div className="superset-head">
                  <span className="superset-title">{label}</span>
                  <NumberField label="Sets" min={1} disabled={!loaded} value={seg.items[0].target_sets}
                    onCommit={(v) => updateItem(seg.items[0], { target_sets: v })} />
                  <button type="button" className="text-btn" disabled={!loaded} onClick={() => void run('ungroup', () => routines.ungroup(seg.group as string))}>Ungroup</button>
                </div>
                <ul className="item-list">{seg.items.map((it) => renderRow(it, seg))}</ul>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="editor-actions">
        <button type="button" disabled={!loaded || !canGroup} onClick={groupSelected}>Group as superset</button>
        <button type="button" ref={addButton} className="primary" disabled={!loaded} onClick={() => setPicking(true)}>Add exercise</button>
      </div>

      <p className="editor-note">Tick two or more moves next to each other to group them as a superset.</p>
      <button type="button" className="danger delete-routine" disabled={!loaded} onClick={() => void deleteRoutine()}>Delete routine</button>
    </section>
  );
}
