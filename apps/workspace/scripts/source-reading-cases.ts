import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { z } from 'zod'
import { releaseBundleSchema } from '../bff/base-knowledge/platform/release-wire'
import { sourceReadingCases } from '../bff/base-knowledge/platform/source-reading-cases'

const DIR = path.join(process.cwd(), 'config', 'knowledge-releases')
const manifest = z.object({ bundles: z.array(z.object({ file: z.string() })) }).parse(JSON.parse(readFileSync(path.join(DIR, 'manifest.json'), 'utf8')))
const made = manifest.bundles.map(({ file }) =>
  sourceReadingCases(releaseBundleSchema.parse(JSON.parse(gunzipSync(readFileSync(path.join(DIR, file))).toString('utf8')))),
)

// oxlint-disable-next-line no-console -- the cases are the script's output
console.log(JSON.stringify({ cases: made.flatMap((one) => one.cases), tooShort: made.flatMap((one) => one.tooShort) }))
