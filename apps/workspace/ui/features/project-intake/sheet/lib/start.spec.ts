// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INTAKE_CLOSING, INTAKE_COMPLETED, INTAKE_FAILED, INTAKE_READY, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import { READING_QUEUED, READING_READY, READING_READY_SITE_UNKNOWN, READING_RUNNING } from '@/app/dev/_fixtures/project-setup-reading'
import { translatorFor } from '@/i18n'
import { intakeStartCopy } from '@/i18n/namespaces/intake-start'
import type { IntakeView, Suggestion } from '@/lib/project-intake/types'
import { startLine } from '../components/start/start-step'
import { startPlace, startsWithAQuestion } from './start'

const line = (view: IntakeView): string => startLine(view, translatorFor(intakeStartCopy, 'de'), 'de')
const contested = (key: string, value: string, other: string): Suggestion => ({
  key,
  baseKey: key,
  buildingId: null,
  label: key,
  value,
  display: value,
  state: 'contested',
  evidence: [],
  alternatives: [{ value: other, evidence: [], recordedAt: '2026-12-22T09:00:00.000Z' }],
  decisive: false,
})

describe('when work can start', () => {
  it.each<[string, IntakeView, boolean]>([
    ['files read', INTAKE_READY, true],
    ['files being read', READING_RUNNING, true],
    ['files waiting to be read', READING_QUEUED, true],
    ['no files', INTAKE_WAITING, false],
    ['a failed reading', INTAKE_FAILED, false],
    ['a past project', INTAKE_CLOSING, false],
    ['a finished setup', INTAKE_COMPLETED, false],
  ])('%s: %s', (_, view, starts) => expect(startsWithAQuestion(view)).toBe(starts))
})

describe('the line under the title', () => {
  it('says how many files, where, and which class, and that nobody confirmed it', () => {
    expect(line(READING_READY)).toBe('23 Dokumente · Wien · Gebäudeklasse 5 (aus den Unterlagen, nicht bestätigt)')
  })

  it('names the files nobody could read, and does not count them as unread too', () => {
    expect(line(READING_READY_SITE_UNKNOWN)).toBe('23 Dokumente, 2 nicht lesbar · Gebäudeklasse 5 (aus den Unterlagen, nicht bestätigt)')
  })

  it('says how far the reading is', () => {
    expect(line(READING_RUNNING)).toMatch(/^liest noch, 9 von 23 · Wien/)
  })

  it('says both places when the files name two', () => {
    const view = { ...READING_READY, contradictions: [contested('project_name', 'A', 'B'), contested('municipality', 'Graz', 'Wien')] }
    expect(startPlace(view, 'de')).toEqual({ kind: 'contested', names: ['Graz', 'Wien'] })
    expect(line(view)).toContain('zwei Angaben zum Ort: Graz oder Wien')
  })
})
