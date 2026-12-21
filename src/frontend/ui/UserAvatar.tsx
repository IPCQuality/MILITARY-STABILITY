import { useEffect, useMemo, useState } from 'react';

interface UserAvatarProps {
  photoURL?: string | null;
  fullName: string;
  email: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
};

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || 'U';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function buildAvatarCandidates(rawUrl?: string | null): string[] {
  if (!rawUrl || typeof rawUrl !== 'string') return [];
  let trimmed = rawUrl.trim();
  if (!trimmed) return [];
  if (/^http:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed.slice('http://'.length)}`;
  }

  let safeUrl: string;
  let hostname = '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return [];
    if (parsed.username || parsed.password) return [];
    if (!parsed.hostname) return [];
    safeUrl = parsed.toString();
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return [];
  }

  const list: string[] = [safeUrl];

  if (hostname === 'googleusercontent.com' || hostname.endsWith('.googleusercontent.com')) {
    const resized = safeUrl.replace(/=s\d+[^/?#]*/i, '=s192-c');
    if (resized !== safeUrl) {
      list.push(resized);
    }
    const stripped = safeUrl.replace(/=s\d+[^/?#]*$/i, '');
    if (stripped && stripped !== safeUrl && !list.includes(stripped)) {
      list.push(stripped);
    }
  }

  return Array.from(new Set(list));
}

export function UserAvatar({
  photoURL,
  fullName,
  email,
  size = 'lg',
  className = '',
}: UserAvatarProps) {
  const candidates = useMemo(() => buildAvatarCandidates(photoURL), [photoURL]);
  const [candidateIdx, setCandidateIdx] = useState(0);

  useEffect(() => {
    setCandidateIdx(0);
  }, [photoURL]);

  const activeSrc = candidates[candidateIdx] ?? null;
  const initials = getInitials(fullName, email);
  const sizeClass = SIZE_CLASSES[size];

  if (activeSrc) {
    return (
      <img
        src={activeSrc}
        alt={`Foto profil ${fullName}`}
        referrerPolicy="no-referrer"
        loading="eager"
        decoding="async"
        onError={() => setCandidateIdx((prev) => prev + 1)}
        className={`${sizeClass} rounded-full object-cover border border-line-strong bg-subtle shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-accent text-white font-bold flex items-center justify-center shrink-0 tracking-wide ${className}`}
    >
      {initials}
    </div>
  );
}
