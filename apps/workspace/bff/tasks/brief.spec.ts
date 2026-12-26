// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { briefBlock, resultPaths, splitUnmetCriterion, taskBriefSchema, withTaskChoices } from './brief'

const brief = taskBriefSchema.parse({ output: { format: 'pdf' }, criteria: [{ text: 'Jeder Plan kommt vor.' }] })

describe('a criterion the result misses', () => {
  const note = 'Ein Kriterium ist nicht erfüllt: Plan A-202 fehlt.'

  it('is the first paragraph, apart from the answer under it', () => {
    expect(splitUnmetCriterion(`${note}\n\nDrei Änderungen.`)).toEqual({ note, rest: 'Drei Änderungen.' })
    expect(splitUnmetCriterion(note)).toEqual({ note, rest: '' })
    expect(splitUnmetCriterion(`Drei Änderungen.\n\n${note}`)).toEqual({ note: null, rest: `Drei Änderungen.\n\n${note}` })
  })

  it('is asked for in the words it is recognised by', () => {
    const asked = /„(Ein Kriterium[^„“]*?) …“/.exec(briefBlock(brief))?.[1]
    expect(splitUnmetCriterion(`${asked} fehlt.`).note).not.toBeNull()
  })
})

it('a run is told to ask and wait, and never to file a file itself', () => {
  expect(briefBlock(brief)).toContain('`ask_user`')
  expect(briefBlock(brief)).toContain('Lege sie nicht im Projekt ab')
})

it('only files of the agreed format are the result', () => {
  expect(resultPaths('excel', ['/a.XLSX', '/b.docx', '/c.xlsx.md'])).toEqual(['/a.XLSX'])
})

it('what a person set on the card goes over what the agent wrote', () => {
  const body = { name: 'Punkte', brief: { ...brief, approverUserId: 'a' } }
  expect(withTaskChoices(body, { start: true, approverUserId: 'b' })).toEqual({ ...body, start: true, brief: { ...brief, approverUserId: 'b' } })
  expect(withTaskChoices({ name: 'Ohne' }, { scope: 'me' })).toEqual({ name: 'Ohne' })
})
