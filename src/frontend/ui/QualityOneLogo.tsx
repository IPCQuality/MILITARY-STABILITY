interface QualityOneLogoProps {
  size?: number;
  variant?: 'emerald' | 'light';
  className?: string;
}

/**
 * Logo resmi proyek Quality One (Q1).
 * Filosofi:
 * - Hijau Zamrud & Teal (#0A5C43 -> #0F766E): pertumbuhan, integritas, dan ketenangan mutu.
 * - Putih Bersih (#FFFFFF) pada huruf Q: kejujuran, kejelasan, dan standar tanpa cacat.
 * - Emas Satin (#F2C95C) pada ekor Q & angka 1: keunggulan kualitas kelas pertama (First-Class Quality).
 */
export function QualityOneLogo({
  size = 32,
  variant = 'emerald',
  className = '',
}: QualityOneLogoProps) {
  const isLight = variant === 'light';
  const gradId = `q1-bg-${isLight ? 'light' : 'em'}-${size}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          {isLight ? (
            <>
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#EEF6F3" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#0A5C43" />
              <stop offset="55%" stopColor="#0E6F5E" />
              <stop offset="100%" stopColor="#0F766E" />
            </>
          )}
        </linearGradient>
      </defs>

      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="15"
        fill={`url(#${gradId})`}
        stroke={isLight ? '#B8D8CE' : 'rgba(255,255,255,0.14)'}
        strokeWidth="2"
      />

      {/* Inner hairline frame symbolizing precision & tolerance */}
      <rect
        x="6.5"
        y="6.5"
        width="51"
        height="51"
        rx="10.5"
        stroke={isLight ? 'rgba(15,118,110,0.16)' : 'rgba(242,201,92,0.24)'}
        strokeWidth="1.2"
      />

      {/* Geometric 'Q' in crisp white / emerald */}
      <circle
        cx="24"
        cy="31.5"
        r="11.2"
        stroke={isLight ? '#0B5D44' : '#FFFFFF'}
        strokeWidth="5.2"
      />
      {/* Tail of Q in Satin Quality Gold, guiding forward toward '1' */}
      <path
        d="M28.5 36.2L35.2 43.5"
        stroke={isLight ? '#C9961A' : '#F2C95C'}
        strokeWidth="4.8"
        strokeLinecap="round"
      />

      {/* Architectural '1' in Satin Quality Gold with flush baseline */}
      <path
        d="M41.5 25.5L47 20.5V43.5"
        stroke={isLight ? '#C9961A' : '#F2C95C'}
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42 43.5H52"
        stroke={isLight ? '#C9961A' : '#F2C95C'}
        strokeWidth="4.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
