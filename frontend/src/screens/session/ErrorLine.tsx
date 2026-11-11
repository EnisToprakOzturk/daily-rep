export default function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="session-error" role="alert">{error}</p>;
}
