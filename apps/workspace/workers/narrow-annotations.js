// @ts-check
/** The narrowing backfill of `docs/architecture/document-annotations.md` ("Narrowing to issues"): `node workers/narrow-annotations.js [--deadline-minutes 15] [--organization <id>]`. */

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const SLICE_BUNDLE = path.join(__dirname, '..', 'dist-jobs', 'slice.mjs')

/** @param {string[]} argv */
function deadlineMs(argv) {
  const index = argv.indexOf('--deadline-minutes')
  const minutes = index >= 0 ? Number(argv[index + 1]) : 15
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60 * 1000 : 15 * 60 * 1000
}

/** @param {string[]} argv */
function organization(argv) {
  const index = argv.indexOf('--organization')
  return index >= 0 && argv[index + 1] ? argv[index + 1] : undefined
}

async function main() {
  const bundle = await import(pathToFileURL(SLICE_BUNDLE).href)
  const result = await bundle.narrowAnnotations({ deadlineMs: deadlineMs(process.argv), organizationId: organization(process.argv) })
  return result.complete && result.counts.failed === 0 && result.counts.waiting_on_wakes === 0 ? 0 : 1
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error('[narrow_annotations] the run failed', error)
    process.exit(1)
  }
)
