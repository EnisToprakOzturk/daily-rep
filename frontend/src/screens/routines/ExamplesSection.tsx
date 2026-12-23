import type { Local, Routine } from '../../db/types';
import { nameKey } from '../../services/import/parse';
import { EXAMPLE_ROUTINES } from '../../services/starters/exampleRoutines';

const GROUPS = ['Home', 'Gym'] as const;

// Open for someone with no routines yet; one folded row for everyone else.
// The screen holds `unfolded`: this section is gone while an example is open, and would come back folded.
interface Props {
  routines: Local<Routine>[];
  unfolded: boolean;
  onUnfold: (unfolded: boolean) => void;
  onOpen: (key: string) => void;
}

export default function ExamplesSection({ routines, unfolded, onUnfold, onOpen }: Props) {
  const isNew = routines.length === 0;
  const open = isNew || unfolded;
  const names = new Set(routines.map((r) => nameKey(r.name)));

  return (
    <div className="examples">
      {isNew ? <h2 className="routines-title">Examples</h2> : (
        <h2><button type="button" className="examples-toggle" aria-expanded={open} onClick={() => onUnfold(!open)}>
          Examples
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </button></h2>
      )}
      {open && GROUPS.map((group) => (
        <section key={group}>
          <h3>{group}</h3>
          <ul className="routine-list">
            {EXAMPLE_ROUTINES.filter((e) => e.group === group).map((e) => (
              <li key={e.key} className="routine-item">
                <button type="button" className="example-row" onClick={() => onOpen(e.key)}>
                  <span className="example-text">{e.name} <small>{e.info}</small></span>
                  {names.has(nameKey(e.name)) && <span className="example-added"> Added</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
