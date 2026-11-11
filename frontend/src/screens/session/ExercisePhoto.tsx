import { usePhotoUrl } from './exerciseHooks';

interface Props {
  exerciseId: string;
  name: string;
  className: string;
}

export default function ExercisePhoto({ exerciseId, name, className }: Props) {
  const url = usePhotoUrl(exerciseId);
  if (!url) return <div className={`${className} photo-empty`} aria-hidden="true" />;
  return <img className={className} src={url} alt={name} />;
}
