// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { openModelText } from './open-model-help'

describe('the page beside an open model', () => {
  const text = openModelText('# Working in the open model\n\nShow, then speak.\n')
  const lines = text.split('\n')

  it('gives the inputs of the calls nearly every wish needs, each on one line', () => {
    for (const call of ['cad-change, act preview.', 'cad-change, act show.', 'cad-read.']) {
      const given = lines.find((line) => line.startsWith(call))
      expect(JSON.parse(given!.slice(given!.indexOf(' Input: ') + 8))).toMatchObject({ type: 'object' })
    }
  })

  it('ends with the page, under the path an agent would read it from', () => {
    expect(text.endsWith('/skills/open-model/SKILL.md, already read for you:\n# Working in the open model\n\nShow, then speak.')).toBe(true)
  })
})
