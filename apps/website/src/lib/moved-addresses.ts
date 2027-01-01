import { ROUTE_FATES, fateOf } from '../../redirects.mjs';
import { TOPICS, topicPath } from '../i18n/knowledge-paths';
import { LOCALES, ROUTES, isUnlisted } from '../i18n/paths';

const withSlash = (path: string): string => (path.endsWith('/') ? path : `${path}/`);
const isFile = (path: string): boolean => /\.[a-z]+$/.test(path);

// drop after release 2027-W21: Google's change of address runs 180 days from 20 November 2026
export function movedPaths(blogPaths: readonly string[]): string[] {
  const renamed = [...ROUTE_FATES.keys()].filter((path) => fateOf(path)?.status === 301 && !isFile(path)).map(withSlash);
  const kept = [
    ...Object.values(ROUTES).flatMap((route) => LOCALES.map((locale) => route[locale])),
    ...TOPICS.flatMap((topic) => LOCALES.map((locale) => topicPath(topic, locale))),
    ...blogPaths,
  ].filter((path) => !isUnlisted(path));
  const germanSegment = kept.filter((path) => /^\/en\/(glossary|building-law)\//.test(path)).map((path) => path.replace('/en/glossary/', '/en/glossar/').replace('/en/building-law/', '/en/baurecht/'));
  return [...new Set([...kept, ...germanSegment, ...renamed])];
}
