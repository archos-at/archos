import { describe, expect, it } from 'vitest'
import type { OriginNow } from '@/lib/file-server/wire'
import { serverHasNothingNewer } from './nothing-newer'

const unknown: OriginNow = { origin: null, standing: null }
const alike = (modified: string, newer = false): OriginNow => ({ ...unknown, sawEveryAlike: true, alike: [{ path: '/server/L/ELT.pdf', modified: `${modified}T08:00:00.000Z`, newer, differs: true }] })
const standing = (state: 'same' | 'newer' | 'gone', likely: { path: string; modified: string; newer: boolean } | null = null): OriginNow => ({ ...unknown, standing: { state, modified: null, likely } })

describe('whether the server has nothing newer than a plan', () => {
  it.each([
    ['the same file lies there', standing('same'), true],
    ['a later index lies beside it', standing('same', { path: '/server/L/D.pdf', modified: '', newer: true }), false],
    ['the file there is newer', standing('newer'), false],
    ['the file is gone', standing('gone'), false],
    ['no file is called alike', { ...unknown, sawEveryAlike: true as const }, false],
    ['one called alike is as old as the plan', alike('2026-11-20'), true],
    ['one called alike was saved after the plan was drawn', alike('2026-11-21'), false],
    ['one called alike is a later index', alike('2026-11-01', true), false],
    ['a folder did not answer', unknown, false],
  ])('knows where %s', (_, now, nothing) => {
    expect(serverHasNothingNewer(now, '2026-11-20')).toBe(nothing)
  })

  it('claims nothing where one called alike may be the next state', () => {
    const now = alike('2026-11-01')
    expect(serverHasNothingNewer({ ...now, alike: now.alike?.map((file) => ({ ...file, perhapsNewer: true as const })) }, '2026-11-20')).toBe(false)
  })

  it('claims nothing about a plan without a date while one is called alike', () => {
    expect(serverHasNothingNewer(alike('2026-11-20'), null)).toBe(false)
  })
})
