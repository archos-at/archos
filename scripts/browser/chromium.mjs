import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUILDS = /^chromium(?:_headless_shell)?-(\d+)$/
const BINARIES = [
  'chrome-linux64/chrome',
  'chrome-linux-arm64/chrome',
  'chrome-linux/chrome',
  'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-headless-shell-mac-arm64/chrome-headless-shell',
  'chrome-headless-shell-mac-x64/chrome-headless-shell',
  'chrome-headless-shell-linux64/chrome-headless-shell',
  'chrome-headless-shell-linux-arm64/chrome-headless-shell',
]
const FIX = 'Fix: (cd apps/workspace && bunx playwright-core install chromium), or name a Chrome binary in CHROMIUM_PATH'

const roots = (env) =>
  [env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers', path.join(homedir(), '.cache/ms-playwright'), path.join(homedir(), 'Library/Caches/ms-playwright')].filter(Boolean)

export function installedChromium(searched = roots(process.env)) {
  const builds = searched.filter(existsSync).flatMap((root) =>
    readdirSync(root).flatMap((name) => {
      const build = BUILDS.exec(name)
      return build ? BINARIES.map((binary) => ({ build: Number(build[1]), full: !name.includes('headless'), file: path.join(root, name, binary) })) : []
    }),
  )
  return builds.filter(({ file }) => existsSync(file)).sort((a, b) => Number(b.full) - Number(a.full) || b.build - a.build)[0]?.file
}

export function chromiumPath({ named = '', own = '', env = process.env, searched = roots(env) } = {}) {
  const chosen = named || env.CHROMIUM_PATH || (own && existsSync(own) ? own : installedChromium(searched))
  if (!chosen) throw new Error(`no Chromium in ${searched.join(', ')}. ${FIX}`)
  return chosen
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(chromiumPath())
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
