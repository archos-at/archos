/** The website's MDX posts as the records a new CMS starts with (src/seed/posts.ts); part of `bun run generate`. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONTENT, importedRecords } from './lib/blog-posts.mjs';

const records = importedRecords(CONTENT).map((record) => JSON.stringify(record));
writeFileSync(path.resolve(import.meta.dirname, '../src/seed/blog-posts.json'), `[\n${records.join(',\n')}\n]\n`);
