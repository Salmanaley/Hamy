import {useEffect, useState} from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  hasStoryRing?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const PALETTE = [
  'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200',
  'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200',
  'bg-rose-100 text-rose-900 dark:bg-rose-900/40 dark:text-rose-200',
  'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-200',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'H';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getToneClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % PALETTE.length;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function Avatar({
  src,
  name,
  size = 'md',
  hasStoryRing = false,
  className = '',
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImage = Boolean(src && !imgFailed);

  const ringClass = hasStoryRing
    ? 'ring-2 ring-[#FFFC00] ring-offset-2 ring-offset-white dark:ring-offset-slate-950'
    : 'border border-slate-200 dark:border-slate-800';

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden flex items-center justify-center font-display font-bold select-none ${SIZE_CLASSES[size]} ${ringClass} ${!showImage ? getToneClass(name) : 'bg-slate-200 dark:bg-slate-800'} ${className}`}
    >
      {showImage ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
}
