interface PressTestLogoProps {
  size?: number;
  className?: string;
}

export function PressTestLogo({ size = 36, className = '' }: PressTestLogoProps) {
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
        className="fill-accent stroke-accent-border/40"
        strokeWidth="1"
      />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fill="#FFFFFF"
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
