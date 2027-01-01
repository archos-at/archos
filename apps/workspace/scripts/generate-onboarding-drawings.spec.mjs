// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test('the onboarding draws the house and the sheets the website shows', () => {
  const script = join(import.meta.dirname, 'generate-onboarding-drawings.mjs')
  expect(() => execFileSync('bun', [script, '--check'], { stdio: 'pipe' })).not.toThrow()
})
