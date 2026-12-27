import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PENDING_TARGETS, ROUTE_FATES, fateOf, redirects } from '../../redirects.mjs';
import { GLOSSARY_SLUGS, STATE_SLUGS, TOPICS, glossaryPath, statePath, topicPath } from '../i18n/knowledge-paths';
import { LOCALES, ROUTES, isUnlisted } from '../i18n/paths';
import { CATEGORY_IDS, blogPath } from './categories';

const CONTENT = join(import.meta.dir, '../content/blog');

function livePaths(): Set<string> {
  const live = new Set<string>(['/sign-in', '/llms.txt', '/llms-full.txt']);
  for (const route of Object.values(ROUTES)) {
    live.add(route.de);
    live.add(route.en);
  }
  for (const locale of LOCALES) for (const topic of TOPICS) live.add(topicPath(topic, locale));
  for (const [locale, base] of [['de', '/blog/'], ['en', '/en/blog/']] as const) {
    for (const category of CATEGORY_IDS) live.add(blogPath(locale, category));
    for (const file of readdirSync(join(CONTENT, locale))) {
      if (/^draft:\s*true$/m.test(readFileSync(join(CONTENT, locale, file), 'utf8'))) continue;
      live.add(`${base}${file.replace(/\.mdx$/, '')}/`);
    }
  }
  return live;
}

const live = livePaths();
const trim = (path: string) => (path.length > 1 ? path.replace(/\/$/, '') : path);
const liveTrimmed = new Set([...live].map(trim));

describe('route fates', () => {
  test('every 301 lands on a page that exists (or one other work is adding)', () => {
    for (const [from, to] of ROUTE_FATES) {
      if (to === 'gone') continue;
      expect({ from, ok: live.has(to) || PENDING_TARGETS.has(to) }).toEqual({ from, ok: true });
    }
  });

  test('no 301 lands on a page hidden from search engines', () => {
    const hidden = [...ROUTE_FATES].filter(([, to]) => to !== 'gone' && isUnlisted(to));
    expect(hidden).toEqual([]);
  });

  test('one hop: no target is itself an old address', () => {
    for (const [from, to] of ROUTE_FATES) {
      if (to === 'gone') continue;
      expect({ from, next: fateOf(to) }).toEqual({ from, next: null });
    }
  });

  test('no page that exists is redirected or gone', () => {
    for (const from of ROUTE_FATES.keys()) expect({ from, live: liveTrimmed.has(from) }).toEqual({ from, live: false });
  });

  test('Astro receives every 301 row as a 301', () => {
    for (const [from, to] of ROUTE_FATES) {
      if (to === 'gone') expect(redirects[from as keyof typeof redirects]).toBeUndefined();
      else expect(redirects[from as keyof typeof redirects]).toEqual({ status: 301, destination: to });
    }
  });

  test('the plan rows, spot-checked', () => {
    const fate = (path: string) => fateOf(path);
    expect(fate('/vergleich/ris-und-google/')).toEqual({ status: 301, location: glossaryPath('de', 'ris') });
    expect(fate('/en/comparisons/chatgpt/')).toEqual({ status: 301, location: ROUTES.comparison.en });
    expect(fate('/anwendungen/bueroarchiv/')).toEqual({ status: 301, location: ROUTES.home.de });
    expect(fate('/anwendungen/aufenthaltsraum/')).toEqual({ status: 301, location: glossaryPath('de', 'aufenthaltsraum') });
    expect(fate('/fuer/architekturbueros/')).toEqual({ status: 301, location: ROUTES.firms.de });
    expect(fate('/neu/')).toEqual({ status: 301, location: '/changelog/' });
    expect(fate('/rechenweg/')).toEqual({ status: 410 });
    expect(fate('/fuer/baumeister-bautraeger/')).toEqual({ status: 410 });
    expect(fate('/bildmaterial/alle.zip')).toEqual({ status: 410 });
    expect(fate('/blog/journal/')).toEqual({ status: 301, location: blogPath('de', 'practice') });
    expect(fate('/blog/bautagebuch/')).toEqual({ status: 301, location: blogPath('de', 'technology') });
    expect(fate('/en/blog/journal/')).toEqual({ status: 301, location: blogPath('en', 'practice') });
    expect(fate('/en/blog/bautagebuch/')).toEqual({ status: 301, location: blogPath('en', 'technology') });
    expect(fate('/de/blog/journal/')).toEqual({ status: 301, location: blogPath('de', 'practice') });
  });

  test('old aliases resolve straight to the final target', () => {
    expect(fateOf('/en/vergleich/perplexity/')).toEqual({ status: 301, location: ROUTES.comparison.en });
    expect(fateOf('/en/glossar/ris/')).toEqual({ status: 301, location: glossaryPath('en', 'ris') });
    expect(fateOf('/de/glossar/ris/')).toEqual({ status: 301, location: glossaryPath('de', 'ris') });
    expect(fateOf('/en/baurecht/tirol/')).toEqual({ status: 301, location: statePath('en', 'tirol') });
    expect(fateOf('/en/impressum/')).toEqual({ status: 301, location: ROUTES.imprint.en });
    expect(fateOf('/en/rechenweg/')).toEqual({ status: 410 });
    expect(fateOf('/de/kontakt/')).toEqual({ status: 301, location: '/kontakt/' });
    expect(fateOf('/de/')).toEqual({ status: 301, location: '/' });
  });

  test('every detail page of the old site has a fate or is served again, in both locales', () => {
    const moved = [...ROUTE_FATES.keys()].filter((path) =>
      /^\/(vergleich|anwendungen|fuer|baurecht|glossar|en\/(comparisons|use-cases|for|building-law|glossary))\/[^/]+$/.test(path),
    );
    expect(moved.length).toBe(23 * 2);
    const oldStates = ['burgenland', 'kaernten', 'niederoesterreich', 'oberoesterreich', 'salzburg', 'steiermark', 'tirol', 'vorarlberg', 'wien'];
    expect(STATE_SLUGS as readonly string[]).toEqual(expect.arrayContaining(oldStates));
    const oldTerms = ['gebaeudeklasse', 'fluchtniveau', 'oberirdisches-geschoss', 'oib-richtlinien', 'ris', 'bebauungsplan', 'einreichplan', 'aufenthaltsraum', 'brandabschnitt', 'reihenhaus'];
    expect(GLOSSARY_SLUGS as readonly string[]).toEqual(expect.arrayContaining(oldTerms));
  });
});
