import path from 'node:path';
import config from '@payload-config';
import { getPayload, type Payload } from 'payload';
import { findRecord, type PostRecord, writeRecord } from '../src/seed/posts';
import { CONTENT, contentHash, fromPayload, importedRecords } from './lib/blog-posts.mjs';

function parseArgs(argv: string[]) {
  const args = { apply: false, overwrite: false, content: CONTENT };
  for (let i = 0; i < argv.length; i += 1) {
    const word = argv[i].replace(/^--/, '');
    if (word === 'apply') args.apply = true;
    else if (word === 'overwrite') args.overwrite = true;
    else if (word === 'content') args.content = path.resolve(argv[(i += 1)]);
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  return args;
}

type Step = { action: 'create' | 'update' | 'unchanged' | 'skip'; id?: number; reason?: string };

async function plan(payload: Payload, record: PostRecord, overwrite: boolean): Promise<Step> {
  const id = await findRecord(payload, record);
  if (id === undefined) return { action: 'create' };
  const current = await payload.findByID({ collection: 'posts', id, locale: 'all', draft: true, depth: 0 });
  const now = contentHash(fromPayload(current));
  if (now === record.importHash) return { action: 'unchanged', id: current.id };
  const editedHere = current.importHash && current.importHash !== now;
  if (editedHere && !overwrite) return { action: 'skip', id: current.id, reason: 'edited in the CMS since the import' };
  return { action: 'update', id: current.id };
}

async function main() {
  const args = parseArgs(process.argv.slice(2).filter((a) => a !== '--'));
  const records = importedRecords(args.content) as PostRecord[];
  console.log(`${records.length} posts read from ${args.content}`);
  const payload = await getPayload({ config });
  const counts = { create: 0, update: 0, unchanged: 0, skip: 0 };
  for (const record of records) {
    const step = await plan(payload, record, args.overwrite);
    counts[step.action] += 1;
    const slugs = Object.entries(record.locales).map(([l, f]) => `${l}/${(f as { slug: string }).slug}`).join(' + ');
    console.log(`  ${step.action.padEnd(9)} ${slugs}${step.reason ? ` (${step.reason})` : ''}`);
    if (args.apply && (step.action === 'create' || step.action === 'update')) await writeRecord(payload, record, step.id);
  }
  const summary = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ');
  console.log(args.apply ? `Applied: ${summary}.` : `Dry run: ${summary}. Run again with "apply" to write.`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
