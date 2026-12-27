import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useServices } from '../../services/container';
import { parseImport, type ImportDoc } from '../../services/import/parse';
import type { ExerciseChoice, ImportPlan } from '../../services/import/plan';
import type { Exercise, Local } from '../../db/types';
import { describeLevels } from '../../lib/muscles';
import { logger } from '../../lib/logger';
import { formatKg } from '../../lib/weight';
import './ImportScreen.css';

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Review {
  doc: ImportDoc;
  warnings: string[];
  // Names with no match when first checked; they keep their dropdown so a pick can be undone.
  unmatched: { key: string; name: string }[];
}

export default function ImportScreen() {
  const { importer, exercises } = useServices();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [choices, setChoices] = useState<ExerciseChoice>({});
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [library, setLibrary] = useState<Local<Exercise>[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!review) return;
    let stale = false;
    importer.plan(review.doc, choices)
      .then((p) => { if (!stale) setPlan(p); })
      .catch((err: unknown) => {
        logger.error('ImportScreen.plan', err);
        if (!stale) setError(`Could not check the import: ${message(err)}`);
      });
    return () => { stale = true; };
  }, [importer, review, choices]);

  async function check() {
    setError(null);
    const result = parseImport(text);
    if (!result.ok) {
      setParseErrors(result.errors);
      return;
    }
    setParseErrors([]);
    try {
      const [first, lib] = await Promise.all([importer.plan(result.doc, {}), exercises.list()]);
      setLibrary(lib);
      setChoices({});
      setPlan(first);
      setReview({ doc: result.doc, warnings: result.warnings, unmatched: first.newExercises.map(({ key, name }) => ({ key, name })) });
    } catch (err) {
      logger.error('ImportScreen.check', err);
      setError(`Could not check the import: ${message(err)}`);
    }
  }

  async function doImport() {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      const { routineIds } = await importer.apply(review.doc, choices);
      navigate('/routines', { state: { flash: `Imported ${plural(routineIds.length, 'routine')}` } });
    } catch (err) {
      logger.error('ImportScreen.import', err);
      setError(`Import failed: ${message(err)}`);
      setBusy(false);
    }
  }

  if (review && plan) {
    const nameOf = (id: string) => library.find((e) => e.id === id)?.name ?? '';
    return (
      <main className="import">
        <button type="button" className="back-btn" onClick={() => { setReview(null); setPlan(null); }}><span className="chev" aria-hidden="true">‹</span>Edit text</button>
        <h1>Import {plural(plan.routines.length, 'routine')}?</h1>
        <ul className="import-group import-routines">
          {plan.routines.map((r, i) => <li key={i}>"{r.sourceName}" → saved as "{r.savedName}"</li>)}
        </ul>

        {review.unmatched.length > 0 && (
          <>
            <h2>New exercises</h2>
            <p className="muted">Not in your library. Pick one if it's the same exercise under another name, so its history stays together.</p>
            <ul className="import-group import-new" aria-label="New exercises">
              {review.unmatched.map((u) => {
                const chosen = choices[u.key];
                const created = plan.newExercises.find((n) => n.key === u.key);
                return (
                  <li key={u.key}>
                    <span className="import-name">{u.name}</span>
                    <select aria-label={`Match ${u.name}`} value={chosen ?? ''}
                      onChange={(e) => setChoices({ ...choices, [u.key]: e.target.value || null })}>
                      <option value="">Create new</option>
                      {library.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <span className="muted">{chosen ? `Matched to ${nameOf(chosen)}` : 'new exercise'}</span>
                    {!chosen && created && <span className="muted">{describeLevels(created.levels)}</span>}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {plan.muscleFills.length > 0 && (
          <>
            <h2>Muscles added</h2>
            <p className="muted">These exercises of yours had no muscles set.</p>
            <ul className="import-group" aria-label="Muscles added">
              {plan.muscleFills.map((f) => <li key={f.exerciseId}>{`${f.name}: ${describeLevels(f.levels)}`}</li>)}
            </ul>
          </>
        )}

        {plan.weightsLeftOut.length > 0 && (
          <>
            <h2>Weights left out</h2>
            <ul className="import-group" aria-label="Weights left out">
              {plan.weightsLeftOut.map((w) => <li key={`${w.name}|${w.kg}`}>{`${w.name} is bodyweight, so ${formatKg(w.kg)} was left out.`}</li>)}
            </ul>
          </>
        )}

        {review.warnings.length > 0 && (
          <ul className="import-warnings muted">{review.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        )}
        {plan.errors.length > 0 && (
          <ul className="form-error" role="alert">{plan.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="import-actions">
          <button type="button" onClick={() => { setReview(null); setPlan(null); }}>Cancel</button>
          <button type="button" className="primary" disabled={busy || plan.errors.length > 0} onClick={() => void doImport()}>
            Import
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="import">
      <Link to="/settings" className="back-btn"><span className="chev" aria-hidden="true">‹</span>Back</Link>
      <h1>Import routines</h1>
      <p className="muted">Paste the AI's whole reply. Each routine is added as a new one; nothing you have is changed, except muscles where none are set. You see those before importing.</p>
      <textarea aria-label="The AI's reply" rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="primary" disabled={!text.trim()} onClick={() => void check()}>Check</button>
      {parseErrors.length > 0 && (
        <ul className="form-error" role="alert">{parseErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </main>
  );
}
