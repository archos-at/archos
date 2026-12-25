import type { APIRoute } from 'astro';
import llms from '../i18n/pages/llms';
import { TOPICS } from '../i18n/knowledge-paths';
import { LOCALES } from '../i18n/paths';
import { comparisonMarkdown } from '../lib/comparison-data';
import identity, { withName } from '../lib/identity';
import { topicMarkdown } from '../lib/topic-markdown';

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL(`https://${identity.domain}`);
  const text = LOCALES.flatMap((locale) => [`${withName(llms[locale]).knowledge}\n`, ...TOPICS.map((topic) => topicMarkdown(topic, locale, base)), comparisonMarkdown(locale, base)]);
  return new Response(text.join('\n---\n\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
