import type { CollectionBeforeValidateHook, PayloadRequest } from 'payload';

const SPELLED_OUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

export function slugOf(title: string): string {
  return title
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u00AD/g, '')
    .replace(/[äöüß]/g, (letter) => SPELLED_OUT[letter])
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Whether a slug is the one a title gave, numbered or not: such a slug follows the title, a typed one stays. */
export function followsTitle(slug: string | undefined, title: string | undefined): boolean {
  if (!slug) return true;
  const base = slugOf(title ?? '');
  return base !== '' && slug.startsWith(base) && /^(?:-\d+)?$/.test(slug.slice(base.length));
}

const localeOf = (req: PayloadRequest) => (req.locale === 'all' ? undefined : (req.locale ?? undefined));

async function freeSlug(req: PayloadRequest, wanted: string, id: number | string | undefined): Promise<string> {
  for (let n = 1; ; n += 1) {
    const slug = n === 1 ? wanted : `${wanted}-${n}`;
    const others = id === undefined ? [] : [{ id: { not_equals: id } }];
    const { totalDocs } = await req.payload.count({ collection: 'posts', where: { and: [{ slug: { equals: slug } }, ...others] }, locale: localeOf(req), req });
    if (totalDocs === 0) return slug;
  }
}

async function liveSlug(req: PayloadRequest, id: number | string): Promise<string | undefined> {
  const live = await req.payload.findByID({ collection: 'posts', id, draft: false, depth: 0, disableErrors: true, locale: localeOf(req), req });
  return live?._status === 'published' ? (live.slug ?? undefined) : undefined;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

/** Follows the title until the post is live, then stays; a replaced address is kept, so the website redirects it. */
export const keepAddress: CollectionBeforeValidateHook = async ({ data, originalDoc, req }) => {
  if (!data || req.locale === 'all') return data;
  const slug = text('slug' in data ? data.slug : originalDoc?.slug);
  const live = originalDoc?.id === undefined ? undefined : await liveSlug(req, originalDoc.id);
  if (live) {
    if (!slug || slug === live) return data;
    const kept: string[] = data.previousSlugs ?? originalDoc?.previousSlugs ?? [];
    return { ...data, previousSlugs: [...new Set([...kept, live])].filter((previous) => previous !== slug) };
  }
  const title = text('title' in data ? data.title : originalDoc?.title);
  const wanted = slugOf(title ?? '');
  if (!wanted || !followsTitle(slug, text(originalDoc?.title)) || (slug && followsTitle(slug, title))) return data;
  return { ...data, slug: await freeSlug(req, wanted, originalDoc?.id) };
};
