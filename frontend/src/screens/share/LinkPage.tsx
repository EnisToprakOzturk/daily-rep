import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { copyText } from '../../lib/clipboard';
import { isInstalled } from '../../lib/installed';
import { logger } from '../../lib/logger';
import type { ImportDoc } from '../../services/import/parse';
import { decodeRoutine, LINK_BASE } from '../../services/share/routineLink';
import ReviewRoutine from '../routines/ReviewRoutine';
import SharedMoves from '../routines/SharedMoves';

// What a friend sees after tapping a shared link. In a browser it only shows the routine: on an iPhone anything added
// there would not be in the Home Screen app. Android can open the link in the installed app, which adds it directly.
export default function LinkPage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<ImportDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setDoc(null);
    setError(null);
    setStatus(null);
    void decodeRoutine(hash).then((r) => {
      if (stale) return;
      if (r.ok) setDoc(r.doc);
      else setError(r.errors[0]);
    });
    return () => { stale = true; };
  }, [hash]);

  async function copy() {
    setError(null);
    try {
      await copyText(LINK_BASE + hash);
      setStatus('Copied');
    } catch (err) {
      logger.error('LinkPage.copy', err);
      setError("Couldn't copy. Copy the message in your chat instead.");
    }
  }

  if (isInstalled()) {
    if (doc) {
      return <ReviewRoutine key={hash} doc={doc} onClose={() => navigate('/routines', { replace: true })}
        onAdded={(flash) => navigate('/routines', { replace: true, state: { flash } })} />;
    }
    return (
      <section className="routines example-detail">
        <button type="button" className="back-btn" onClick={() => navigate('/routines', { replace: true })}><span className="chev" aria-hidden="true">‹</span>Routines</button>
        {error && <p role="alert" className="form-error">{error}</p>}
      </section>
    );
  }

  return (
    <section className="routines example-detail">
      {doc && (
        <>
          <p className="example-info shared-by">A routine shared with you</p>
          <h1>{doc.routines[0].name}</h1>
          <SharedMoves routine={doc.routines[0]} />
          <button type="button" className="primary" onClick={() => void copy()}>Copy routine</button>
          {status && <p role="status" className="example-added">{status}</p>}
          <p className="share-steps"><strong>Then, in Daily Rep:</strong> Routines → Paste a routine</p>
        </>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
      <button type="button" className="share-get" onClick={() => navigate('/')}>Get Daily Rep (free)</button>
    </section>
  );
}
