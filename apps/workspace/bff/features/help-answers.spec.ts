import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import { answerHelp } from './help-answers'

const reader = { featureFlags: ['drawing-measure'], may: new Set<string>() }

beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
afterEach(() => vi.unstubAllEnvs())

describe('answerHelp', () => {
  it('lists the pages that mention what was asked for', () => {
    const { read, pages } = answerHelp(reader, { query: 'Papierkorb', project: null, locale: 'de' })
    expect(read).toBeNull()
    expect(pages.map(({ page }) => page)).toEqual(['docs.bin'])
  })

  it('reads a feature with the controls in quotes and what it leads to', () => {
    const { read, pages } = answerHelp(reader, { page: 'docs.measure', project: { id: 'p1', holder: reader }, locale: 'de' })
    expect(read).toMatchObject({ page: 'docs.measure', opens: '/app/projects/p1/files', href: '/app/help/features/docs/measure' })
    expect(read!.steps[1]).toContain('"Messen"')
    expect(pages.map(({ page }) => page)).toContain('docs.measure_rooms')
  })

  it('reads a use case with its features', () => {
    const { read, pages } = answerHelp(reader, { page: 'run-project', project: null, locale: 'en' })
    expect(read).toMatchObject({ page: 'run-project', steps: [] })
    expect(pages.map(({ page }) => page)).toContain('projects.overview')
  })

  it('refuses a page about what the reader cannot use as if there were none', () => {
    expect(() => answerHelp(reader, { page: 'automation.tasks', project: null, locale: 'de' })).toThrow(NotFoundError)
    expect(answerHelp(reader, { query: 'Aufgaben und Zeitpläne', project: null, locale: 'de' }).pages).toEqual([])
  })

  it('refuses a name no page has', () => {
    expect(() => answerHelp(reader, { page: 'docs.nothing', project: null, locale: 'de' })).toThrow(NotFoundError)
  })
})
