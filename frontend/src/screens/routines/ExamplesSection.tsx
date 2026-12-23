import { useState } from 'react';
import type { Local, Routine } from '../../db/types';
import { nameKey } from '../../services/import/parse';
import { EXAMPLE_ROUTINES } from '../../services/starters/exampleRoutines';

const GROUPS = ['Home', 'Gym'] as const;

// Open for someone with no routines yet; one folded row for everyone else.
export default function ExamplesSection({ routines, onOpen }: { routines: Local<Routine>[]; onOpen: (key: string) => void }) {
  const [unfolded, setUnfolded] = useState(false);
  const isNew = routines.length === 0;
  const open = isNew || unfolded;
  const names = new Set(routines.map((r) => nameKey(r.name)));

  return (
    <div className="examples">
      {isNew ? <h2 className="routines-title">Examples</h2> : (
        <button type="button" className="examples-toggle" aria-expanded={open} onClick={() => setUnfolded(!open)}>
          Examples
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </button>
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
