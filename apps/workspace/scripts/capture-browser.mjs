import { existsSync, statfsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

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

export function chromiumExecutable({
  explicit,
  env = process.env,
  own = chromium.executablePath(),
  exists = existsSync,
} = {}) {
  const shipped = join(env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers', 'chromium')
  const found = [explicit || env.CHROMIUM_PATH, own, shipped].find((path) => path && exists(path))
  if (found) return found
  throw new Error(`no Chromium at ${own} or ${shipped}. Install one with \`bunx playwright-core install chromium\`, or name one in CHROMIUM_PATH`)
}

export async function launchChromium({ executablePath, ...options } = {}) {
  requireFreeDisk(tmpdir())
  return chromium.launch({ ...options, executablePath: chromiumExecutable({ explicit: executablePath }) })
}
