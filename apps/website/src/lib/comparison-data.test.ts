import { describe, expect, test } from 'bun:test'
import comparison from '../i18n/pages/comparison'
import { LOCALES } from '../i18n/paths'
import { comparisonCsv, comparisonMarkdown } from './comparison-data'
import { coveredTasks, isComing, isOwn, OFFICE_TASKS, programName, PROGRAMS } from './office-programs'

const SITE = new URL('https://example.test')
const own = PROGRAMS.find(isOwn)!

describe.each([...LOCALES])('the comparison as data (%s)', (locale) => {
  const { drawing, table, tasks } = comparison[locale]
  const records = comparisonCsv(locale, SITE).trim().split('\n').slice(1).map((line) => line.split(','))
  const markdown = comparisonMarkdown(locale, SITE)

  test('answers every task for every program, with a source for every claim', () => {
    expect(records).toHaveLength(PROGRAMS.length * OFFICE_TASKS.length)
    for (const record of records) expect(record).toHaveLength(table.columns.length)
    const claims = records.filter(([, , word]) => word === drawing.whole || word === drawing.partly)
    expect(claims).toHaveLength(PROGRAMS.reduce((sum, program) => sum + coveredTasks(program), 0))
    for (const [, , , source] of claims) expect(source).toStartWith('https://')
  })

  test('says of a gap that the vendor states nothing, and only of our own program that it cannot', () => {
    const words = (program: string) => records.filter(([name]) => name === program).map(([, , word]) => word)
    for (const program of PROGRAMS) expect(words(programName(program)).includes(table.no)).toBe(isOwn(program))
    expect(words(programName(own))).not.toContain(table.unstated)
    const promised = OFFICE_TASKS.filter((task) => isComing(own, task)).map((task) => tasks.names[task])
    expect(records.filter(([, , word]) => word === drawing.coming).map(([name, task]) => [name, task])).toEqual(promised.map((task) => [programName(own), task]))
  })

  test('the Markdown holds the table, every piece of advice and every answer, under our own name', () => {
    expect(markdown.split('\n').filter((line) => line.startsWith('| '))).toHaveLength(PROGRAMS.length + 2)
    expect(markdown.match(/^### /gm)).toHaveLength(OFFICE_TASKS.length)
    expect(markdown.match(/^\*\*/gm)).toHaveLength(comparison[locale].faq.length)
    expect(markdown).not.toContain('{name}')
  })
})
