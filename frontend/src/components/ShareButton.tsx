import './ShareButton.css';

/** At the top right of a screen, in a .screen-top row with the back button. */
export default function ShareButton({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="share-btn" disabled={disabled} onClick={onClick}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8" /></svg>
      Share
    </button>
  );
}
