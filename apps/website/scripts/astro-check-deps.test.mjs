import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function readWebsite(name) {
  return readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
}

function bunLock() {
  return JSON.parse(readWebsite('bun.lock').replace(/,(\s*[}\]])/g, '$1'))
}

test('astro2tsx pins the emnapi runtime next to its core', () => {
  const override = JSON.parse(readWebsite('package.json')).overrides?.['@astrojs/astro2tsx']
  assert.ok(
    override,
    'apps/website/package.json must override @astrojs/astro2tsx. The language server still allows 0.1.3, which does not pin @emnapi/runtime, and astro check then dies with "this.bridge.setLastError is not a function".',
  )
  const entry = bunLock().packages['@astrojs/astro2tsx']
  const ident = entry[0]
  const dependencies = entry[2].dependencies
  assert.equal(ident, `@astrojs/astro2tsx@${override}`)
  const core = dependencies['@emnapi/core']
  const runtime = dependencies['@emnapi/runtime']
  assert.ok(
    core && core === runtime,
    `${ident} declares @emnapi/core ${core} and @emnapi/runtime ${runtime}. astro check loads @astrojs/astro2tsx through @emnapi/core. Without a runtime pinned to that same core, bun hoists @emnapi/runtime 2.x from rolldown's wasm binding and astro check dies with "this.bridge.setLastError is not a function".`,
  )
})
