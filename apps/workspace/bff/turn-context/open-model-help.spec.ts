// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { openModelLines } from './open-model-help'

describe('the page beside an open model', () => {
  const lines = openModelLines('# Working in the open model\n\nShow, then speak.\n')

  it('gives the inputs of the calls nearly every wish needs, each on one line', () => {
    expect(lines.every((line, at) => at === lines.length - 1 || !line.includes('\n'))).toBe(true)
    for (const call of ['cad-change, act preview.', 'cad-change, act show.', 'cad-read.']) {
      const given = lines.find((line) => line.startsWith(call))
      expect(JSON.parse(given!.slice(given!.indexOf(' Input: ') + 8))).toMatchObject({ type: 'object' })
    }
  })

  it('ends with the page, under the path an agent would read it from', () => {
    expect(lines.at(-1)).toBe('/skills/open-model/SKILL.md, already read for you:\n# Working in the open model\n\nShow, then speak.')
  })
})
