'use strict'

const path = require('node:path')

function loadPlaywright() {
  const workspaces = [process.env.LOCAL_STACK_UI_DIR, path.join(__dirname, '../../apps/workspace')].filter(Boolean)
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright',
    ...workspaces.map((dir) => path.join(dir, 'node_modules/playwright-core')),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {
      continue
    }
  }
  throw new Error(`no Playwright found (tried ${candidates.join(', ')}); run task setup, or set PLAYWRIGHT_MODULE`)
}

module.exports = loadPlaywright()
