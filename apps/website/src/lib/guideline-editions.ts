import data from '../data/guideline-editions.json';
import { STATE_SLUGS, type StateSlug } from '../i18n/knowledge-paths';
import type { Locale } from '../i18n/paths';

export interface Edition {
  edition: number;
  /** The day the ordinance that names the edition took effect */
  since: string;
  /** Where in the ordinance the edition is named */
  provision: string;
  gazette: string;
  gazetteUrl: string;
  /** The clause that keeps pending proceedings under the earlier rules; null when the amendment has none */
  pendingRule: string | null;
}

export interface StateGuidelines {
  slug: StateSlug;
  name: Record<Locale, string>;
  ordinance: { title: string; url: string };
  guidelines1to5: Edition;
  guideline6: Edition;
}

export const PARTS = ['guidelines1to5', 'guideline6'] as const;
export type Part = (typeof PARTS)[number];

export const GUIDELINES_AS_OF = data.asOf;
export const GUIDELINES_OVERVIEW = data.overview;
export const STATE_GUIDELINES: readonly StateGuidelines[] = STATE_SLUGS.map((slug) => ({ slug, ...data.states[slug] }));

export function guidelinesOf(slug: StateSlug): StateGuidelines {
  return { slug, ...data.states[slug] };
}

export const editionsIn = (part: Part): number[] => [...new Set(STATE_GUIDELINES.map((state) => state[part].edition))].sort((a, b) => a - b);

export function editionGroups(part: Part): { edition: number; states: StateSlug[] }[] {
  return editionsIn(part)
    .reverse()
    .map((edition) => ({ edition, states: STATE_GUIDELINES.filter((state) => state[part].edition === edition).map(({ slug }) => slug) }));
}

export function latestChange(part: Part): { since: string; states: StateSlug[] } {
  const since = STATE_GUIDELINES.map((state) => state[part].since).reduce((latest, day) => (day > latest ? day : latest));
  return { since, states: STATE_GUIDELINES.filter((state) => state[part].since === since).map(({ slug }) => slug) };
}
