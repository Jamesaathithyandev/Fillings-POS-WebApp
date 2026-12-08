import { PLANNED_CATEGORIES, type PlannedCategoryMeta } from '../data/cafe';

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function resolvePlannedCategoryMeta(
  categoryNameOrSlug: string,
): PlannedCategoryMeta | null {
  const normalizedName = categoryNameOrSlug.trim().toLowerCase();
  const normalizedSlug = slugifyText(normalizedName);

  for (const planned of PLANNED_CATEGORIES) {
    if (
      planned.slug === normalizedSlug ||
      planned.aliases.some(
        (alias) => alias.toLowerCase() === normalizedName || slugifyText(alias) === normalizedSlug,
      )
    ) {
      return planned;
    }
  }
  return null;
}

export function resolveCanonicalCategorySlug(categoryName: string): string {
  const matched = resolvePlannedCategoryMeta(categoryName);
  if (matched) return matched.slug;
  return slugifyText(categoryName) || 'menu-section';
}
