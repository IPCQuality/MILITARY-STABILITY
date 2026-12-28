interface PressTestLogoProps {
  size?: number;
  disabled?: boolean;
  className?: string;
}

export function PressTestLogo({
  size = 36,
  disabled = false,
  className = '',
}: PressTestLogoProps) {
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
        rx="8"
        className={
          disabled
            ? 'fill-[#E2E8F0] stroke-[#CBD5E1] dark:fill-[#1E293B] dark:stroke-[#334155]'
            : 'fill-accent stroke-accent-border/40'
        }
        strokeWidth="1"
      />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fill="currentColor"
        className={
          disabled
            ? 'text-[#64748B] dark:text-[#94A3B8]'
            : 'text-white'
        }
        fontSize="13.5"
        fontWeight="800"
        fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
        letterSpacing="-0.5"
      >
        PT
      </text>
    </svg>
  );
}
