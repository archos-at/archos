// @vitest-environment node
// @disk-inputs: ../website/src/lib/knowledge-story/**, scripts/generate-onboarding-drawings.mjs, ui/components/brand/*.generated.json
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test('the onboarding draws the house and the sheets the website shows', () => {
  const script = join(import.meta.dirname, 'generate-onboarding-drawings.mjs')
  expect(() => execFileSync('bun', [script, '--check'], { stdio: 'pipe' })).not.toThrow()
})
