import type { APIRoute } from 'astro';
import architectureAi from '../i18n/pages/architecture-ai';
import assistants from '../i18n/pages/assistants';
import buildingLaw from '../i18n/pages/building-law';
import buildingModel from '../i18n/pages/building-model';
import comparison from '../i18n/pages/comparison';
import firms from '../i18n/pages/firms';
import glossary from '../i18n/pages/glossary';
import home from '../i18n/pages/home';
import llms from '../i18n/pages/llms';
import projectMail from '../i18n/pages/project-mail';
import revisions from '../i18n/pages/revisions';
import security from '../i18n/pages/security';
import { ROUTES, type Locale } from '../i18n/paths';
import { TOPICS, topicPath, type Topic } from '../i18n/knowledge-paths';
import { twinPath } from '../lib/comparison-data';
import identity, { withName } from '../lib/identity';
import { getBlogPosts, postPath } from '../lib/posts';
import { topicCopy } from '../lib/topics';

export const prerender = false;

type PageCopy = Record<Locale, { title: string; description: string }>;

interface Entry {
  path: Record<Locale, string>;
  copy: PageCopy;
}

const PRODUCT_PAGES: Entry[] = [
  { path: ROUTES.home, copy: { de: home.de.meta, en: home.en.meta } },
  { path: ROUTES.firms, copy: firms },
  { path: ROUTES.assistants, copy: assistants },
  { path: ROUTES.buildingModel, copy: buildingModel },
  { path: ROUTES.buildingLaw, copy: buildingLaw },
  { path: ROUTES.revisions, copy: revisions },
  { path: ROUTES.security, copy: security },
  { path: ROUTES.projectMail, copy: projectMail },
];

const KNOWLEDGE_PAGES: Entry[] = [
  { path: ROUTES.glossary, copy: glossary },
  { path: ROUTES.architectureAi, copy: architectureAi },
  { path: { de: twinPath('de', 'md'), en: twinPath('en', 'md') }, copy: comparison },
];

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL(`https://${identity.domain}`);
  const line = (title: string, path: string, description: string) =>
    `- [${withName(title)}](${new URL(path, base).href}): ${withName(description)}`;
  const pages = (entries: Entry[], locale: Locale) =>
    entries.map((page) => line(page.copy[locale].title, page.path[locale], page.copy[locale].description));
  const topic = (name: Topic, locale: Locale) => {
    const { heading, answer } = topicCopy(name, locale);
    return line(heading, topicPath(name, locale).replace(/\/$/, '.md'), answer);
  };
  const topics = (locale: Locale) => TOPICS.map((name) => topic(name, locale));
  const posts = async (locale: Locale) =>
    (await getBlogPosts(locale)).slice(0, 10).map((post) => line(post.title, postPath(locale, post), post.description));
  const c = withName(llms.de);
  const en = withName(llms.en);

  const text = [
    `# ${identity.name}`,
    '',
    `> ${c.summary}`,
    '',
    `${c.language} ${c.seat}: ${identity.city}. ${c.contact}: ${identity.email}`,
    '',
    `## ${c.product}`,
    ...pages(PRODUCT_PAGES, 'de'),
    '',
    `## ${c.knowledge}`,
    `${c.fullText}: ${new URL('/llms-full.txt', base).href}`,
    '',
    ...pages(KNOWLEDGE_PAGES, 'de'),
    ...topics('de'),
    '',
    `## ${c.blog}`,
    ...(await posts('de')),
    '',
    `## ${c.optional}`,
    '',
    `${en.english}: ${en.summary}`,
    '',
    ...pages(PRODUCT_PAGES, 'en'),
    ...pages(KNOWLEDGE_PAGES, 'en'),
    ...topics('en'),
    ...(await posts('en')),
    '',
  ].join('\n');

  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
