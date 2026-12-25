import type { GlossarySlug } from '../i18n/knowledge-paths';

export const GROUPS = [
  { key: 'building', slugs: ['gebaeudeklasse', 'fluchtniveau', 'oberirdisches-geschoss', 'reihenhaus', 'brutto-grundflaeche', 'flugdach'] },
  { key: 'rooms', slugs: ['aufenthaltsraum', 'raumhoehe', 'belichtungsflaeche', 'rohbaulichte', 'waermeschutz'] },
  { key: 'fire', slugs: ['brandabschnitt', 'fluchtweg', 'stiege', 'absturzsicherung', 'barrierefreiheit'] },
  { key: 'plot', slugs: ['bebauungsplan', 'bauklasse', 'geschossflaechenzahl', 'abstandsflaechen'] },
  { key: 'law', slugs: ['oib-richtlinien', 'ris', 'einreichplan'] },
] as const satisfies readonly { key: string; slugs: readonly GlossarySlug[] }[];

export const TERM_NUMBERS = new Map<GlossarySlug, number>(GROUPS.flatMap(({ slugs }) => [...slugs]).map((slug, i) => [slug, i + 1]));

const ABBREVIATIONS = /\b(?:Abs|Pkt|Nr|Z|lit|bzw|vgl|ca|inkl|exkl|St|Art|Kap|z\.\s?B|d\.\s?h|i\.\s?d\.\s?R|e\.g|i\.e|No|approx)\.$/;

export function firstSentence(text: string): string {
  for (const match of text.matchAll(/[.?](?=\s+[A-ZÄÖÜ„“‘"(]|$)/g)) {
    const sentence = text.slice(0, match.index + 1);
    if (!ABBREVIATIONS.test(sentence) && !/(?:^|\s)\d{1,2}\.$/.test(sentence)) return sentence;
  }
  return text;
}
