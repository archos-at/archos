/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { de, en } from './dictionaries'

const LOCALES = [
  { locale: 'de', tasks: de.tasks, again: /erneut|wieder/i, quote: (s: string) => `„${s}“` },
  { locale: 'en', tasks: en.tasks, again: /again|repeat/i, quote: (s: string) => `“${s}”` },
] as const

describe('automation copy', () => {
  for (const { locale, tasks, again, quote } of LOCALES) {
    it(`${locale}: a task that never ran is run, not run again`, () => {
      expect(tasks.rerun.first).not.toMatch(again)
      expect(tasks.board.run).not.toMatch(again)
      expect(tasks.board.run).toContain('{name}')
    })

    it(`${locale}: the runs hint names the action each run offers, word for word`, () => {
      expect(tasks.pane.runsHint).toContain(quote(tasks.runs.again))
    })

    it(`${locale}: the office hint names the task menu and its item, with no glyph standing in for them`, () => {
      expect(tasks.recommended.officeEmpty).not.toMatch(/[⋯···…]/u)
      expect(tasks.recommended.officeEmpty).toContain(quote(tasks.pane.more))
      expect(tasks.recommended.officeEmpty).toContain(quote(tasks.pane.saveTemplate))
    })
  }
})
