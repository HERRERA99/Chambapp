// Breaks (descansos) inside a period. Pure.
import type { Break } from './models.ts';

/** Seconds of `breaks` that fall inside [startMs, endMs). */
export function breakSecondsBetween(breaks: readonly Break[], startMs: number, endMs: number) {
  let total = 0;
  for (const item of breaks) {
    const from = Math.max(Date.parse(item.inicio_en), startMs);
    const to = Math.min(Date.parse(item.fin_en), endMs);
    if (to > from) total += to - from;
  }
  return total / 1000;
}

/** Breaks that touch [startMs, endMs), in time order. */
export function breaksBetween(breaks: readonly Break[], startMs: number, endMs: number) {
  return breaks
    .filter((item) => Date.parse(item.inicio_en) < endMs && Date.parse(item.fin_en) > startMs)
    .sort((a, b) => Date.parse(a.inicio_en) - Date.parse(b.inicio_en));
}
