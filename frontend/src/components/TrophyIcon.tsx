// Line-icon trophy in the accent colour, replacing the emoji so records match the chalk look.
// label: give it when the trophy itself carries meaning; leave it out next to text that already says "record".
export default function TrophyIcon({ label }: { label?: string }) {
  return (
    <svg className="trophy-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4" />
    </svg>
  );
}
