export const OPTION_PALETTE = [
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Rose
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
  '#f97316', // Orange
  '#3b82f6', // Blue
  '#14b8a6', // Teal
  '#ef4444', // Coral
  '#84cc16', // Lime
  '#d946ef', // Fuchsia
] as const;

export function getOptionAccent(index: number): string {
  return OPTION_PALETTE[((index % OPTION_PALETTE.length) + OPTION_PALETTE.length) % OPTION_PALETTE.length];
}

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
  }
  return Array.from(cleaned).slice(0, 2).join('').toUpperCase();
}

export function getNameAccent(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return getOptionAccent(Math.abs(hash));
}
