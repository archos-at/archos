import { describe, expect, test } from 'bun:test';
import { TOPICS, type Topic } from '../i18n/knowledge-paths';
import { LOCALES, ROUTES, alternateOf } from '../i18n/paths';
import { topicPath } from '../i18n/knowledge-paths';
import { STATE_GUIDELINES } from './guideline-editions';
import { textParts, type Block, type KnowledgeCopy } from './knowledge';
import identity from './identity';
import { topicEntry } from './topics';

const TITLE_ROOM = 60 - ` – ${identity.name}`.length;

function texts(block: Block): string[] {
  const intro = 'intro' in block && block.intro ? [block.intro] : [];
  if (block.kind === 'text') return block.paragraphs;
  if (block.kind === 'rows') return [...intro, ...block.rows.flatMap(({ key, value }) => [key, value])];
  if (block.kind === 'steps') return [...intro, ...block.steps.map(({ text }) => text)];
  if (block.kind === 'table') return [...intro, ...block.rows.flat(), ...(block.note ? [block.note] : [])];
  return intro;
}

function plainTexts({ name, title, description, heading, answer, drawing, faq, blocks }: KnowledgeCopy): string[] {
  const inBlocks = blocks.flatMap((block) => {
    if (block.kind === 'steps') return [block.title, ...block.steps.map((step) => step.title)];
    if (block.kind === 'table') return [block.title, ...block.head];
    return block.kind === 'passage' ? [block.title, block.quote] : [block.title];
  });
  return [name, title, description, heading, answer, drawing, ...faq.flatMap(({ q, a }) => [q, a]), ...inBlocks];
}

const linkTargets = (copy: KnowledgeCopy): string[] =>
  copy.blocks.flatMap(texts).flatMap((text) => textParts(text).flatMap((part) => (typeof part === 'string' ? [] : [part.target])));

const PAGES = new Set<string>([...TOPICS, ...Object.keys(ROUTES).map((key) => `page/${key}`)]);

describe.each([...TOPICS])('%s', (topic: Topic) => {
  const entry = topicEntry(topic);

  test('names its sources and the day they were read', () => {
    expect(entry.checked).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(entry.sources.length).toBeGreaterThan(0);
    for (const { url } of entry.sources) expect(new URL(url).protocol).toBe('https:');
  });

  test('leads on to other pages, never to itself', () => {
    expect(entry.related.length).toBeGreaterThanOrEqual(3);
    expect(new Set(entry.related).size).toBe(entry.related.length);
    expect(entry.related).not.toContain(topic);
  });

  test.each([...LOCALES])('%s copy fits a search result and answers in full', (locale) => {
    const copy = entry[locale];
    expect(copy.title.length).toBeLessThanOrEqual(TITLE_ROOM);
    expect(copy.description.length).toBeGreaterThanOrEqual(110);
    expect(copy.description.length).toBeLessThanOrEqual(160);
    expect(copy.answer.split(/\s+/).length).toBeGreaterThanOrEqual(25);
    expect(copy.heading).toMatch(/[.?]$/);
    expect(copy.faq.length).toBeGreaterThanOrEqual(3);
    for (const block of copy.blocks) {
      expect(block.title).toMatch(/[.?]$/);
      for (const index of block.cite ?? []) expect(entry.sources[index]).toBeDefined();
      if (block.kind === 'table') for (const cells of block.rows) expect(cells.length).toBe(block.head.length);
    }
    expect(plainTexts(copy).filter((text) => textParts(text).length > 1)).toEqual([]);
    for (const target of linkTargets(copy)) expect(PAGES.has(target) ? target : `no page: ${target}`).toBe(target);
  });

  test('both languages hold the same blocks', () => {
    expect(entry.en.blocks.map(({ kind, cite }) => [kind, cite])).toEqual(entry.de.blocks.map(({ kind, cite }) => [kind, cite]));
    expect(entry.en.faq.length).toBe(entry.de.faq.length);
  });

  test('each language finds the other', () => {
    expect(alternateOf(topicPath(topic, 'de'))).toBe(topicPath(topic, 'en'));
    expect(alternateOf(topicPath(topic, 'en'))).toBe(topicPath(topic, 'de'));
  });
});

test('no two pages compete for one title or description', () => {
  for (const locale of LOCALES) {
    for (const field of ['title', 'description', 'heading'] as const) {
      const values = TOPICS.map((topic) => topicEntry(topic)[locale][field]);
      expect(new Set(values).size).toBe(values.length);
    }
  }
});

test('every state names the ordinance that binds the guidelines and since when', () => {
  for (const { ordinance, guidelines1to5, guideline6 } of STATE_GUIDELINES) {
    expect(new URL(ordinance.url).hostname).toBe('www.ris.bka.gv.at');
    for (const { edition, since } of [guidelines1to5, guideline6]) {
      expect(Number(since.slice(0, 4))).toBeGreaterThanOrEqual(edition);
    }
  }
});
