import { useEffect, useRef, useState } from 'react';
import type { LocalDate } from '../db/types';
import { logger } from '../lib/logger';
import { shareFile } from '../services/export/share';
import { pictureFile } from '../services/pictures/draw';
import { describePicture, fileName, type Picture } from '../services/pictures/picture';
import BackButton from './BackButton';
import './SharePreview.css';

interface Props {
  pictures: Picture[]; // the first one is shown first
  date: LocalDate; // for the file name
  onClose: () => void;
  make?: typeof pictureFile;
}

/** The finished pictures, so what you see is what is sent. */
export default function SharePreview({ pictures, date, onClose, make = pictureFile }: Props) {
  // Kept from the moment it opened: a parent that renders again must not make them anew.
  const [looks] = useState(pictures);
  const [day] = useState(date);
  const [made, setMade] = useState<{ file: File; url: string }[] | null>(null);
  const [shown, setShown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  // A ref: the second tap of a double tap arrives before React has re-rendered.
  const busy = useRef(false);

  // Made on opening, not on the tap: the iPhone only opens the share sheet right after a tap.
  useEffect(() => {
    let closed = false;
    let urls: string[] = [];
    Promise.all(looks.map((p) => make(p, fileName(p, day))))
      .then((files) => {
        if (closed) return;
        const ready = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
        urls = ready.map((r) => r.url);
        setMade(ready);
      })
      .catch((err: unknown) => {
        logger.error('SharePreview.make', err);
        if (!closed) setError("Couldn't make the picture. Go back and try again.");
      });
    return () => {
      closed = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [looks, day, make]);

  async function share() {
    if (busy.current || !made) return;
    busy.current = true;
    setError(null);
    setStatus(null);
    try {
      const outcome = await shareFile(made[shown].file);
      logger.debug('SharePreview.share', outcome, { look: looks[shown].look, kind: looks[shown].kind });
      if (outcome === 'downloaded') setStatus('Picture downloaded');
    } catch (err) {
      logger.error('SharePreview.share', err);
      setError("Couldn't share. Try again.");
    } finally {
      busy.current = false;
    }
  }

  // Which picture is nearest to the middle after a swipe.
  function onScroll() {
    const el = strip.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    setShown(Math.round((el.scrollLeft / (el.scrollWidth - el.clientWidth)) * (looks.length - 1)));
  }

  function go(i: number) {
    setShown(i);
    const el = strip.current;
    // Not smooth: on the way it would report the old picture, and a quick Share would send that one.
    el?.scrollTo?.({ left: ((el.scrollWidth - el.clientWidth) * i) / (looks.length - 1), behavior: 'instant' });
  }

  return (
    <section className="share-preview">
      <BackButton onClick={onClose}>Back</BackButton>
      <div className={looks.length > 1 ? 'share-strip' : 'share-strip single'} ref={strip} onScroll={onScroll}>
        {looks.map((p, i) => (
          <div key={i} className="share-look">{made && <img src={made[i].url} alt={describePicture(p)} />}</div>
        ))}
      </div>
      {looks.length > 1 && (
        <>
          <div className="share-dots">
            {looks.map((_, i) => <button key={i} type="button" aria-label={`Look ${i + 1}`} aria-pressed={i === shown} onClick={() => go(i)}><i /></button>)}
          </div>
          <p className="share-hint">Swipe for another look</p>
        </>
      )}
      {error && <p className="share-error" role="alert">{error}</p>}
      {status && <p className="share-hint" role="status">{status}</p>}
      <button type="button" className="share-send" disabled={!made} onClick={() => void share()}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8" /></svg>
        Share
      </button>
    </section>
  );
}
