interface BrandLogoProps {
  size?: number;
  variant?: 'navy' | 'light';
  disabled?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 28,
  variant = 'navy',
  disabled = false,
  className = '',
}: BrandLogoProps) {
  const isLight = variant === 'light';

  const rectClass = disabled
    ? 'fill-[#E2E8F0] stroke-[#CBD5E1] dark:fill-[#1E293B] dark:stroke-[#334155]'
    : isLight
      ? 'fill-surface stroke-accent-border'
      : 'fill-accent stroke-accent-border/40';

  const primaryStrokeClass = disabled
    ? 'stroke-[#64748B] dark:stroke-[#94A3B8]'
    : isLight
      ? 'stroke-accent-text'
      : 'stroke-white';

  const secondaryStrokeClass = disabled
    ? 'stroke-[#94A3B8] dark:stroke-[#64748B]'
    : isLight
      ? 'stroke-accent-text'
      : 'stroke-[#99F6E4]';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7.5"
        className={rectClass}
        strokeWidth="1"
      />
      <path
        d="M8 21V11L13.5 17L19 11V21"
        className={primaryStrokeClass}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 21H24.5"
        className={secondaryStrokeClass}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
