// @ts-check
/** The one-off backfill of `docs/architecture/document-annotations.md` ("The backfill"): `node workers/frame-camera-less-views.js [--deadline-minutes 15]`. */

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const SLICE_BUNDLE = path.join(__dirname, '..', 'dist-jobs', 'slice.mjs')

/** @param {string[]} argv */
function deadlineMs(argv) {
  const index = argv.indexOf('--deadline-minutes')
  const minutes = index >= 0 ? Number(argv[index + 1]) : 15
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60 * 1000 : 15 * 60 * 1000
}

async function main() {
  const bundle = await import(pathToFileURL(SLICE_BUNDLE).href)
  const result = await bundle.frameCameraLessViews({ deadlineMs: deadlineMs(process.argv) })
  // oxlint-disable-next-line no-console -- the run's one result line, for the operator and the Job's log
  console.log(`[frame_camera_less_views] ${JSON.stringify(result)}`)
  return result.failed === 0 && result.complete ? 0 : 1
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error('[frame_camera_less_views] the run failed', error)
    process.exit(1)
  }
)
