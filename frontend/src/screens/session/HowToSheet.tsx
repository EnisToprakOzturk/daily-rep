interface Props { name: string; notes: string; onClose: () => void }

export default function HowToSheet({ name, notes, onClose }: Props) {
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`How to: ${name}`}>
        <h2 className="sheet-title">{name}</h2>
        <p className="how-to-text">{notes}</p>
        <button type="button" className="session-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
