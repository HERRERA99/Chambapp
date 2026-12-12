// Search of the command palette (Ctrl/⌘ + K): accent- and case-insensitive, every word
// of the query must appear; matches at the start of the title rank first.
import type { IconName } from '../../shared/ui/Icon.tsx';
import { normalizeNoteSearch } from '../notes/notes.model.ts';

export type PaletteGroup = 'acciones' | 'navegacion' | 'tareas' | 'ajustes';

export const GROUP_ORDER: readonly PaletteGroup[] = ['acciones', 'navegacion', 'tareas', 'ajustes'];

export type PaletteItem = {
  id: string;
  group: PaletteGroup;
  /** Already in the interface language. */
  title: string;
  /** Optional personal badge (e.g. task alias), shown alongside the title and ranked like it. */
  badge?: string;
  /** Second line (project, Odoo ID…), also searched. */
  detail?: string;
  /** Extra words that find the item but are not shown (synonyms, Spanish names). */
  keywords?: string;
  icon: IconName;
  /** Only shown when searching (e.g. "start the timer on <task>" for every task). */
  searchOnly?: boolean;
  run: () => void | Promise<void>;
};

/** Tasks listed with an empty query (the rest appear when searching). */
export const EMPTY_TASKS = 5;
export const MAX_RESULTS = 40;

const words = (text: string) => text.split(/[\s›·/«»(),.:-]+/).filter(Boolean);

/** 0 when some word of the query is missing; higher is better. */
export function paletteScore(item: PaletteItem, query: string) {
  const tokens = words(normalizeNoteSearch(query));
  if (!tokens.length) return 1;
  const title = normalizeNoteSearch(item.title);
  const titleWords = words(title);
  const badge = item.badge ? normalizeNoteSearch(item.badge) : '';
  const badgeWords = badge ? words(badge) : [];
  const all = normalizeNoteSearch(
    `${item.title} ${item.badge ?? ''} ${item.detail ?? ''} ${item.keywords ?? ''}`,
  );
  let score = 0;
  for (const token of tokens) {
    if (!all.includes(token)) return 0;
    if (title.startsWith(token) || (badge && badge.startsWith(token))) score += 4;
    else if (
      titleWords.some((word) => word.startsWith(token)) ||
      badgeWords.some((word) => word.startsWith(token))
    )
      score += 3;
    else if (title.includes(token) || (badge && badge.includes(token))) score += 2;
    else score += 1;
  }
  return score;
}

/**
 * Items to show for `query`, in display order. Empty query: every group in order, without
 * the search-only items and with the first EMPTY_TASKS tasks. Otherwise the best matches
 * first; ties keep the group order and then the original order.
 */
export function searchPalette(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const groupIndex = (item: PaletteItem) => GROUP_ORDER.indexOf(item.group);
  if (!normalizeNoteSearch(query)) {
    let tasks = 0;
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !item.searchOnly && (item.group !== 'tareas' || tasks++ < EMPTY_TASKS))
      .sort((a, b) => groupIndex(a.item) - groupIndex(b.item) || a.index - b.index)
      .map(({ item }) => item);
  }
  return items
    .map((item, index) => ({ item, index, score: paletteScore(item, query) }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) => b.score - a.score || groupIndex(a.item) - groupIndex(b.item) || a.index - b.index,
    )
    .slice(0, MAX_RESULTS)
    .map(({ item }) => item);
}
