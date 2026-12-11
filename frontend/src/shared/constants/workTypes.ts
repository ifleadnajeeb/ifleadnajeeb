/**
 * Work types offered when assigning work. The chosen type is saved at the start
 * of the task title ("Company Poster Design — Diwali offer"), so reports can
 * count work by type without any database change.
 */
export const WORK_CATEGORIES: { name: string; types: string[] }[] = [
  {
    name: 'Graphic Design & Branding',
    types: [
      'Company Poster Design', 'Celebration Poster Design', 'Creative Poster Design', 'Client Poster Thumbnails',
      'Logo Design', 'Logo Re-edit / Redesign', 'Brand Kit Design', 'Package Design',
    ],
  },
  { name: 'Video Production', types: ['Video Shoot', 'Video Editing', 'Video Re-edit'] },
  { name: 'Website Development', types: ['Website Development', 'Website Re-edit'] },
  { name: 'Software Development', types: ['Software Development', 'Software Edit'] },
  {
    name: 'Digital Marketing & Social Media',
    types: [
      'Digital Company Ad', 'Client Reports', 'Marketing Campaigns', 'Social Media Management',
      'Social Media Posting', 'Analytics',
    ],
  },
];

export const OTHER_WORK = 'Other';
export const TITLE_SEPARATOR = ' — ';

const ALL_TYPES = WORK_CATEGORIES.flatMap((c) => c.types.map((type) => ({ type, category: c.name })))
  // Longest first, so "Video Re-edit" is matched before a shorter name could be.
  .sort((a, b) => b.type.length - a.type.length);

/** Builds the task title from a work type and optional details. */
export function formatWorkTitle(type: string, details: string) {
  const d = details.trim();
  return d ? `${type}${TITLE_SEPARATOR}${d}` : type;
}

/** Work type and category of a task title; "Other" when the title doesn't start with a known type. */
export function workTypeOf(title: string | null | undefined): { type: string; category: string } {
  const t = (title ?? '').trim().toLowerCase();
  const hit = ALL_TYPES.find((w) => t === w.type.toLowerCase() || t.startsWith(w.type.toLowerCase() + ' '));
  return hit ?? { type: OTHER_WORK, category: OTHER_WORK };
}
