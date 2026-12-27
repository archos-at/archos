import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { chromiumPath } from './chromium.mjs'

let root

const install = (file) => {
  const binary = path.join(root, file)
  mkdirSync(path.dirname(binary), { recursive: true })
  writeFileSync(binary, '')
  return binary
}
const find = (options = {}) => chromiumPath({ env: {}, searched: [root], ...options })

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'chromium-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test("the build Playwright wants is used when it is installed", () => {
  install('chromium-9/chrome-linux64/chrome')
  const own = install('chromium-7/chrome-linux64/chrome')
  assert.equal(find({ own }), own)
})

test('another build stands in when the wanted one was never downloaded', () => {
  install('chromium-1194/chrome-linux/chrome')
  const newest = install('chromium-1243/chrome-linux64/chrome')
  assert.equal(find({ own: path.join(root, 'chromium-1248/chrome-linux64/chrome') }), newest)
})

test('an arm64 machine finds the arm64 folder', () => {
  const arm = install('chromium-1/chrome-linux-arm64/chrome')
  assert.equal(find(), arm)
})

test('a Mac finds the binaries Playwright installs there', () => {
  for (const binary of [
    'chromium-1/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chromium-1/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chromium_headless_shell-1/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    'chromium_headless_shell-1/chrome-headless-shell-mac-x64/chrome-headless-shell',
  ]) {
    rmSync(root, { recursive: true, force: true })
    const installed = install(binary)
    assert.equal(find(), installed)
  }
})

test('a named binary wins over everything found', () => {
  install('chromium-1/chrome-linux64/chrome')
  assert.equal(find({ env: { CHROMIUM_PATH: '/named/by/env' } }), '/named/by/env')
  assert.equal(find({ named: '/named/by/flag', env: { CHROMIUM_PATH: '/named/by/env' } }), '/named/by/flag')
})

test('no browser at all is refused with the command that installs one', () => {
  assert.throws(() => find(), /playwright-core install chromium/)
})
