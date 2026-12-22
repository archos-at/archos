import { statfsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'

const MIN_FREE_MB = 1024

export const freeMb = (dir) => {
  const { bavail, bsize } = statfsSync(dir)
  return Math.floor((bavail * bsize) / 1024 ** 2)
}

export function requireFreeDisk(dir, minMb = MIN_FREE_MB, read = freeMb) {
  const free = read(dir)
  if (free >= minMb) return
  throw new Error(
    `only ${free} MB free under ${dir}, ${minMb} MB needed: on a full disk next dev hangs and Chromium says "Page crashed" or ERR_INSUFFICIENT_RESOURCES. ` +
      'Free disk first: `rm -rf apps/workspace/.next` in every checkout whose dev server is stopped (it is only a cache)',
  )
}

export async function launchChromium({ executablePath, ...options } = {}) {
  requireFreeDisk(tmpdir())
  return chromium.launch({ ...options, executablePath: chromiumPath({ named: executablePath, own: chromium.executablePath() }) })
}
