export type MachinePackageType =
  | 'sachet'
  | 'pouch'
  | 'bottle'
  | 'wetwipes'
  | 'other';

export interface MachineTypeMeta {
  type: MachinePackageType;
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export function getMachinePackageType(machineName: string): MachinePackageType {
  const normalized = machineName.trim().toUpperCase();
  if (!normalized) return 'other';
  if (normalized.startsWith('AST')) return 'sachet';
  if (normalized.startsWith('APK')) return 'pouch';
  if (/^[KMX](?:\d|\s|-|$)/.test(normalized)) return 'bottle';
  if (/^C(?:\d|\s|-|$)/.test(normalized)) return 'wetwipes';
  return 'other';
}

export function getMachineTypeMeta(machineName: string): MachineTypeMeta {
  const type = getMachinePackageType(machineName);
  switch (type) {
    case 'sachet':
      return {
        type,
        label: 'Mesin Sachet',
        shortLabel: 'Sachet',
        badgeClass: 'bg-accent-soft text-accent-text',
      };
    case 'pouch':
      return {
        type,
        label: 'Mesin Pouch',
        shortLabel: 'Pouch',
        badgeClass: 'bg-[#E8F4F6] text-[#164A56] dark:bg-[#13292E] dark:text-[#84C7D6]',
      };
    case 'bottle':
      return {
        type,
        label: 'Mesin Botol',
        shortLabel: 'Botol',
        badgeClass: 'bg-[#E9F6F0] text-[#115E46] dark:bg-[#122921] dark:text-[#8CD9BC]',
      };
    case 'wetwipes':
      return {
        type,
        label: 'Mesin Wet Wipes',
        shortLabel: 'Wet Wipes',
        badgeClass: 'bg-[#FDF5E6] text-[#8A5311] dark:bg-[#271F12] dark:text-[#F0C67F]',
      };
    default:
      return {
        type,
        label: 'Mesin Lainnya',
        shortLabel: 'Lainnya',
        badgeClass: 'bg-subtle text-ink-muted',
      };
  }
}

interface MachineTypeGlyphProps {
  type: MachinePackageType;
  className?: string;
}

export function MachineTypeGlyph({
  type,
  className = 'w-4 h-4',
}: MachineTypeGlyphProps) {
  if (type === 'sachet') {
    // AST: flat sealed sachet packet with crimped top/bottom seals & tear notch
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <rect x="5" y="3" width="14" height="18" rx="1.5" />
        <line x1="5" y1="6.5" x2="19" y2="6.5" />
        <line x1="5" y1="17.5" x2="19" y2="17.5" />
        <path d="M5 10l2-0.7" />
        <line x1="9" y1="12" x2="15" y2="12" />
      </svg>
    );
  }

  if (type === 'pouch') {
    // APK: stand-up pouch with top seal, zipper line & curved bottom gusset
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <path d="M7 3h10l1.5 16.2a1.8 1.8 0 0 1-1.8 1.8H7.3a1.8 1.8 0 0 1-1.8-1.8L7 3z" />
        <line x1="6.7" y1="7" x2="17.3" y2="7" />
        <path d="M7.5 19.5c1.5-2.2 7.5-2.2 9 0" />
        <line x1="9.5" y1="12" x2="14.5" y2="12" />
      </svg>
    );
  }

  if (type === 'bottle') {
    // K, M, X: liquid bottle with cap, neck, shoulders & label band
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <rect x="9.5" y="2.5" width="5" height="3" rx="0.8" />
        <path d="M10 5.5v2.2c0 0.8-2.8 1.9-2.8 4.3v7.5a2 2 0 0 0 2 2h5.6a2 2 0 0 0 2-2V12c0-2.4-2.8-3.5-2.8-4.3V5.5" />
        <line x1="7.2" y1="13" x2="16.8" y2="13" />
        <line x1="7.2" y1="17" x2="16.8" y2="17" />
      </svg>
    );
  }

  if (type === 'wetwipes') {
    // C: horizontal soft wet-wipes pack with crimped side seals & oval flip-top lid
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <rect x="2.5" y="7" width="19" height="10.5" rx="2.5" />
        <line x1="5.5" y1="7" x2="5.5" y2="17.5" />
        <line x1="18.5" y1="7" x2="18.5" y2="17.5" />
        <ellipse cx="12" cy="12.25" rx="4" ry="2.4" />
        <path d="M10 12.25h4" />
      </svg>
    );
  }

  // Fallback icon for other series (e.g. APLS)
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="4" y="6" width="16" height="12" rx="2" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

interface MachineTypeBadgeIconProps {
  machineName: string;
  size?: 'sm' | 'md';
}

export function MachineTypeBadgeIcon({
  machineName,
  size = 'md',
}: MachineTypeBadgeIconProps) {
  const meta = getMachineTypeMeta(machineName);
  const boxClass = size === 'sm' ? 'w-6 h-6 rounded-md' : 'w-8 h-8 rounded-lg';
  const glyphClass = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <span
      title={meta.label}
      aria-label={meta.label}
      className={`${boxClass} ${meta.badgeClass} inline-flex items-center justify-center shrink-0`}
    >
      <MachineTypeGlyph type={meta.type} className={glyphClass} />
    </span>
  );
}
