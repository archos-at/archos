import { localePath, type Locale, type RouteKey } from '../i18n/paths';
import { blogPath } from './categories';
import type { Post } from './post-model';

export const PAGE_POSTS = {
  firms: { de: 'ki-im-architekturbuero', en: 'ai-in-architecture-firms' },
  buildingLaw: { de: 'chatgpt-baurecht', en: 'chatgpt-building-law' },
  buildingModel: { de: 'zehn-saetze-drei-haeuser', en: 'ten-sentences-three-houses' },
} as const satisfies Partial<Record<RouteKey, Record<Locale, string>>>;

export type PageWithPost = keyof typeof PAGE_POSTS;

export function postOfPage(page: PageWithPost, locale: Locale): string {
  return `${blogPath(locale)}${PAGE_POSTS[page][locale]}/`;
}

/** An editor may rename a post in the CMS: its earlier slugs still find the page. */
export function pageOfPost({ locale, slug, previousSlugs }: Pick<Post, 'locale' | 'slug' | 'previousSlugs'>): { key: PageWithPost; path: string } | undefined {
  const slugs = [slug, ...previousSlugs];
  const key = (Object.keys(PAGE_POSTS) as PageWithPost[]).find((page) => slugs.includes(PAGE_POSTS[page][locale]));
  return key && { key, path: localePath(key, locale) };
}
