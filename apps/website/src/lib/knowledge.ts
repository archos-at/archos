import type { Topic } from '../i18n/knowledge-paths';
import type { Locale, RouteKey } from '../i18n/paths';

export interface Source {
  title: string;
  passage?: string;
  edition?: string;
  url: string;
}

interface Section {
  title: string;
  cite?: number[];
}

/** Text may link another page: `[Fluchtniveau](glossary/fluchtniveau)`, `[Wien](state/wien)`, `[Baurecht](page/buildingLaw)`. */
export type Block =
  | (Section & { kind: 'text'; paragraphs: string[] })
  | (Section & { kind: 'rows'; intro?: string; rows: { key: string; value: string }[] })
  | (Section & { kind: 'steps'; intro?: string; steps: { title: string; text: string }[] })
  | (Section & { kind: 'table'; intro?: string; head: string[]; rows: string[][]; note?: string })
  | (Section & { kind: 'passage'; intro?: string; quote: string; quoteLang: Locale });

export interface KnowledgeCopy {
  title: string;
  description: string;
  name: string;
  heading: string;
  /** The question of the page answered in full, understandable without the page around it */
  answer: string;
  drawing: string;
  blocks: Block[];
  product: string;
  faq: { q: string; a: string }[];
}

export interface KnowledgeEntry {
  checked: string;
  related: Topic[];
  sources: Source[];
  de: KnowledgeCopy;
  en: KnowledgeCopy;
}

export type LinkTarget = Topic | `page/${RouteKey}`;
export type TextPart = string | { text: string; target: LinkTarget };

const LINK = /\[([^\]]+)\]\(((?:glossary|state|page)\/[A-Za-z0-9-]+)\)/g;

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let read = 0;
  for (const match of text.matchAll(LINK)) {
    if (match.index > read) parts.push(text.slice(read, match.index));
    parts.push({ text: match[1], target: match[2] as LinkTarget });
    read = match.index + match[0].length;
  }
  if (read < text.length) parts.push(text.slice(read));
  return parts;
}

export const plainText = (text: string): string => text.replace(LINK, '$1');

export function sourceLine({ title, passage, edition }: Source): string {
  return [title, passage, edition].filter(Boolean).join(', ');
}
