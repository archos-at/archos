import type { Payload, PayloadRequest } from 'payload';
import { LOCALES, type Locale } from '../fields/choices';
import records from './blog-posts.json';

export interface PostRecord {
  importHash: string;
  status: string;
  shared: Record<string, unknown>;
  locales: Partial<Record<Locale, { slug: string } & Record<string, unknown>>>;
}

const TAKEN_OVER = 'website-posts-taken-over';

type Transaction = Pick<PayloadRequest, 'transactionID'>;

export async function findRecord(payload: Payload, record: PostRecord, req?: Transaction): Promise<number | undefined> {
  const ids = new Set<number>();
  for (const [locale, fields] of Object.entries(record.locales) as [Locale, { slug: string }][]) {
    const found = await payload.find({ collection: 'posts', locale, draft: true, where: { slug: { equals: fields.slug } }, depth: 0, limit: 2, req });
    for (const doc of found.docs) ids.add(doc.id);
  }
  if (ids.size > 1) throw new Error(`The slugs of one post belong to different CMS posts (${[...ids].join(', ')})`);
  return [...ids][0];
}

export async function writeRecord(payload: Payload, record: PostRecord, id?: number, req?: Transaction): Promise<void> {
  const draft = record.status === 'draft';
  let postId = id;
  for (const locale of LOCALES.filter((l) => record.locales[l])) {
    const data = { ...record.shared, ...record.locales[locale], _status: record.status, importHash: record.importHash } as never;
    const write = { collection: 'posts', locale, data, draft, context: { skipSocialDrafts: true }, req } as const;
    if (postId === undefined) postId = (await payload.create(write)).id;
    else await payload.update({ ...write, id: postId });
  }
}

/** All or none: from its first published post on, the website shows only what the CMS holds. */
export async function seedPosts(payload: Payload, log: (line: string) => void, seed = records as unknown as PostRecord[]): Promise<void> {
  if (await payload.kv.has(TAKEN_OVER)) return;
  const { totalDocs } = await payload.count({ collection: 'posts', where: { importHash: { exists: true } } });
  if (totalDocs === 0) await takeOver(payload, log, seed);
  await payload.kv.set(TAKEN_OVER, true);
}

async function takeOver(payload: Payload, log: (line: string) => void, seed: PostRecord[]): Promise<void> {
  const transactionID = (await payload.db.beginTransaction()) ?? undefined;
  const req = { transactionID };
  try {
    let written = 0;
    for (const record of seed) {
      if ((await findRecord(payload, record, req)) !== undefined) continue;
      await writeRecord(payload, record, undefined, req);
      written += 1;
    }
    if (transactionID) await payload.db.commitTransaction(transactionID);
    log(`took over ${written} posts of the website`);
  } catch (error) {
    if (transactionID) await payload.db.rollbackTransaction(transactionID);
    throw error;
  }
}
