import { useCallback, useEffect, useMemo, useState } from 'react';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import { ValidationError } from '../../lib/errors';
import type { Exercise, Local, Routine, RoutineExercise } from '../../db/types';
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
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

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

  const byId = useMemo(() => new Map(library.map((e) => [e.id, e])), [library]);

  // Every mutation goes through here so errors are logged and surfaced the same way.
  async function run(action: string, fn: () => Promise<unknown>, ctx: Record<string, unknown> = {}) {
    try {
      await fn();
      setError(null);
    } catch (err) {
      logger.error(`RoutineEditor.${action}`, err, { routineId, ...ctx });
      setError(err instanceof ValidationError ? err.message : `Could not ${action}`);
    }
    await reload();
  }

  async function saveName() {
    if (!routine) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setName(routine.name);
      setError('Name is required');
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

  function addExercise(ex: Local<Exercise>) {
    setPicking(false);
    setSearch('');
    void run('add exercise', () => routines.addItem(routineId, {
      exercise_id: ex.id,
      target_sets: 3,
      target_reps: ex.kind === 'reps' ? 10 : null,
      target_seconds: ex.kind === 'time' ? 30 : null,
      rest_seconds: 90,
      superset_group: null,
    }), { exerciseId: ex.id });
  }

  function updateItem(item: Item, patch: Partial<RoutineExercise>) {
    void run('save exercise', async () => {
      // WHY: a superset shares one set count, so a sets change must reach every member.
      if ('target_sets' in patch && item.superset_group) {
        const members = items.filter((i) => i.superset_group === item.superset_group);
        await Promise.all(members.map((m) => routines.updateItem(m.id, patch)));
      } else {
        await routines.updateItem(item.id, patch);
      }
    }, { itemId: item.id });
  }

  function updateWeight(exerciseId: string, kg: number) {
    void run('save weight', () => exercises.update(exerciseId, { weight_kg: kg }), { exerciseId, kg });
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
        onWeightChange={(kg) => updateWeight(item.exercise_id, kg)}
        onMove={(d) => move(index, d)}
        onRemove={() => removeItem(item)} />
    );
  }

  const matches = library.filter((e) => e.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <section className="routine-editor">
      <button type="button" className="back-btn" onClick={onClose}><span className="chev" aria-hidden="true">‹</span>Routines</button>
      <h1>Edit routine</h1>
      <label className="editor-name">
        <span>Routine name</span>
        <input value={name} disabled={!loaded} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}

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
        <button type="button" className="primary" disabled={!loaded} onClick={() => setPicking((p) => !p)}>Add exercise</button>
      </div>

      {picking && (
        <div className="picker">
          <label>
            <span className="sr-only">Search exercises</span>
            <input type="search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <ul className="picker-list">
            {matches.map((ex) => (
              <li key={ex.id}>
                <button type="button" className="picker-row" onClick={() => addExercise(ex)}>
                  <span>{ex.name}</span> <span className="kind-badge">{ex.kind}</span>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="editor-note">Tick two or more moves next to each other to group them as a superset.</p>
      <button type="button" className="danger delete-routine" disabled={!loaded} onClick={() => void deleteRoutine()}>Delete routine</button>
    </section>
  );
}
