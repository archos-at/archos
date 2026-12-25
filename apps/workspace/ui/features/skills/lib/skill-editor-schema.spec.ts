// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createSkillSchema } from '@/lib/skills/types'
import { buildSkillEditorSchema } from './skill-editor-schema'

describe('the form refuses what the server refuses', () => {
  const form = buildSkillEditorSchema((key: string) => key)
  const valid = { name: 'plan-check', description: 'Checks the title block.', body: 'Read the plan.' }

  it.each([
    ['a valid skill', {}, true],
    ['a tag in the description', { description: 'Checks <title block> and index' }, false],
    ['a comparison in the description', { description: 'Rooms with < 10 m²' }, true],
    ['a name with capitals', { name: 'Plan-Check' }, false],
    ['a description that is too long', { description: 'x'.repeat(1025) }, false],
    ['a body that is too long', { body: 'x'.repeat(32001) }, false],
  ])('%s', (_label, change, accepted) => {
    const values = { ...valid, ...change }
    expect(form.safeParse(values).success).toBe(accepted)
    expect(createSkillSchema.safeParse(values).success).toBe(accepted)
  })
})
