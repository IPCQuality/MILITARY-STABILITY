import type { CategoryType, ShiftType } from '../../shared/types/handover';

export function ShiftTag({ shift }: { shift: ShiftType }) {
  const styles: Record<ShiftType, string> = {
    'Shift 1': 'bg-subtle text-ink border-line-strong',
    'Shift 2': 'bg-accent-soft text-accent-text border-accent-border',
    'Shift 3':
      'bg-[#FDF5E6] text-[#8A5311] border-[#EED29F] dark:bg-[#271F12] dark:text-[#F0C67F] dark:border-[#4A3A20]',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap shrink-0 tabular-nums ${styles[shift]}`}
    >
      {shift}
    </span>
  );
}

export function CategoryTag({ category }: { category: CategoryType }) {
  const styles: Record<CategoryType, string> = {
    OVERHAUL:
      'bg-[#FDF5E6] text-[#8A5311] border-[#EED29F] dark:bg-[#271F12] dark:text-[#F0C67F] dark:border-[#4A3A20]',
    'STABILITY TINGGI':
      'bg-[#EBF5F8] text-[#164A56] border-[#BDDCE5] dark:bg-[#142B33] dark:text-[#BBE4EE] dark:border-[#234855]',
    'CASE PERBAIKAN PART': 'bg-accent-soft text-accent-text border-accent-border',
    'COMMISSIONING / TRIAL / CHANGE OVER': 'bg-subtle text-ink-muted border-line-strong',
    'STABILITY RUTIN':
      'bg-[#E9F6F0] text-[#115E46] border-[#B6DFCD] dark:bg-[#122921] dark:text-[#8CD9BC] dark:border-[#224A3B]',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap shrink-0 ${styles[category]}`}
    >
      {category}
    </span>
  );
}
