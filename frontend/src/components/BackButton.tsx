import { Link } from 'react-router-dom';
import './BackButton.css';

// A page of its own is reached by address (`to`); a view inside a page is closed (`onClick`).
type Props = { children: string } & ({ to: string; onClick?: never } | { onClick: () => void; to?: never });

/** The one back button, so every screen's looks the same. */
export default function BackButton({ children, to, onClick }: Props) {
  const content = (
    <>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
      {children}
    </>
  );
  if (to !== undefined) return <Link to={to} className="back-btn">{content}</Link>;
  return <button type="button" className="back-btn" onClick={onClick}>{content}</button>;
}
