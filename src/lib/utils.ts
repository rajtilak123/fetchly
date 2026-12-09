import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const CATEGORY_LABELS: Record<string, string> = {
  electronics: 'Electronics',
  wallet_bag: 'Wallets & Bags',
  keys: 'Keys',
  documents_id: 'Documents & IDs',
  accessories: 'Accessories',
  clothing: 'Clothing',
  other: 'Other',
};

export function formatCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

export function formatDateShort(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const parsed = new Date(isoOrDate.includes('T') ? isoOrDate : `${isoOrDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
