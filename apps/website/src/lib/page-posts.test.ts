import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, type Locale } from '../i18n/paths';
import { PAGE_POSTS, pageOfPost, postOfPage, type PageWithPost } from './page-posts';
import { POST_DATASETS, datasetOfPost } from './post-datasets';

const frontmatter = (locale: Locale, slug: string): string =>
  readFileSync(join(import.meta.dir, '../content/blog', locale, `${slug}.mdx`), 'utf8').split('---')[1];

const pages = Object.keys(PAGE_POSTS) as PageWithPost[];

describe('a page and the post that goes deeper', () => {
  test.each(pages)('%s names a published post and its translation', (page) => {
    const { de, en } = PAGE_POSTS[page];
    expect(frontmatter('de', de)).toContain(`translationSlug: ${en}`);
    expect(frontmatter('en', en)).toContain(`translationSlug: ${de}`);
    for (const locale of LOCALES) expect(frontmatter(locale, PAGE_POSTS[page][locale])).not.toContain('draft: true');
  });

  test('the post leads back to the page, in its own language', () => {
    expect(postOfPage('buildingLaw', 'en')).toBe('/en/blog/chatgpt-building-law/');
    expect(pageOfPost({ locale: 'en', slug: 'chatgpt-building-law', previousSlugs: [] })).toEqual({ key: 'buildingLaw', path: '/en/building-law/' });
  });

  test('a renamed post keeps its page and its dataset', () => {
    const renamed = { locale: 'de', slug: 'drei-haeuser', previousSlugs: ['zehn-saetze-drei-haeuser'] } as const;
    const post = { ...renamed, previousSlugs: [...renamed.previousSlugs] };
    expect(pageOfPost(post)?.key).toBe('buildingModel');
    expect(datasetOfPost(post)).toBe(POST_DATASETS[0]);
  });

  test('any other post has neither', () => {
    const post = { locale: 'de' as const, slug: 'willkommen', previousSlugs: [] };
    expect(pageOfPost(post)).toBeUndefined();
    expect(datasetOfPost(post)).toBeUndefined();
  });
});
