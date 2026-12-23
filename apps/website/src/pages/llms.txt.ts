import type { APIRoute } from 'astro';
import buildingLaw from '../i18n/pages/building-law';
import buildingModel from '../i18n/pages/building-model';
import firms from '../i18n/pages/firms';
import home from '../i18n/pages/home';
import llms from '../i18n/pages/llms';
import projectMail from '../i18n/pages/project-mail';
import revisions from '../i18n/pages/revisions';
import security from '../i18n/pages/security';
import threeHouses from '../i18n/pages/three-houses';
import { ROUTES, type Locale } from '../i18n/paths';
import identity, { withName } from '../lib/identity';
import { getBlogPosts, postPath } from '../lib/posts';

export const prerender = false;

type PageCopy = Record<Locale, { title: string; description: string }>;

interface Entry {
  path: Record<Locale, string>;
  copy: PageCopy;
}

const PRODUCT_PAGES: Entry[] = [
  { path: ROUTES.home, copy: { de: home.de.meta, en: home.en.meta } },
  { path: ROUTES.firms, copy: firms },
  { path: ROUTES.buildingModel, copy: buildingModel },
  { path: ROUTES.threeHouses, copy: threeHouses },
  { path: ROUTES.buildingLaw, copy: buildingLaw },
  { path: ROUTES.revisions, copy: revisions },
  { path: ROUTES.security, copy: security },
  { path: ROUTES.projectMail, copy: projectMail },
];

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL(`https://${identity.domain}`);
  const line = (title: string, path: string, description: string) =>
    `- [${withName(title)}](${new URL(path, base).href}): ${withName(description)}`;
  const pages = (entries: Entry[], locale: Locale) =>
    entries.map((page) => line(page.copy[locale].title, page.path[locale], page.copy[locale].description));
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
    `## ${c.blog}`,
    ...(await posts('de')),
    '',
    `## ${c.optional}`,
    '',
    `${en.english}: ${en.summary}`,
    '',
    ...pages(PRODUCT_PAGES, 'en'),
    ...(await posts('en')),
    '',
  ].join('\n');

  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
