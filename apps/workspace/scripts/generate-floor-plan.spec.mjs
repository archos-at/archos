// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test('the floor plan in the app is the one the website shows', () => {
  const script = join(import.meta.dirname, 'generate-floor-plan.mjs')
  expect(() => execFileSync('bun', [script, '--check'], { stdio: 'pipe' })).not.toThrow()
})
