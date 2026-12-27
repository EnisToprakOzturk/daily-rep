import { useState } from 'react';
import type { ImportDoc } from '../../services/import/parse';
import { decodeRoutine } from '../../services/share/routineLink';

interface Props {
  problem: string | null; // what was wrong with the text already tried
  onClose: () => void;
  onRead: (doc: ImportDoc) => void;
}

// Only for when the clipboard can't be read, or holds something else.
export default function PasteRoutine({ problem, onClose, onRead }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState(problem);

  async function check() {
    const result = await decodeRoutine(text);
    if (result.ok) onRead(result.doc);
    else setError(result.errors[0]);
  }

  return (
    <section className="routines example-detail">
      <button type="button" className="back-btn" onClick={onClose}><span className="chev" aria-hidden="true">‹</span>Routines</button>
      <h1>Paste a routine</h1>
      <textarea className="paste-box" aria-label="Message or link" placeholder="Paste the message here" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="primary" disabled={!text.trim()} onClick={() => void check()}>Check</button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </section>
  );
}
