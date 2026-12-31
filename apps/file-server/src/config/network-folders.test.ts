import { afterEach, describe, expect, test, vi } from 'vitest'
import { asWindows } from '../../tests/windows.ts'
import { isShare, withFolder, withUnopenedShare } from './config.ts'
import { wordsFor } from './problem-words.ts'
import { Problem } from './problem.ts'

afterEach(() => vi.unstubAllGlobals())

const problemWith = (path: string): Problem => {
  try {
    withFolder([], { path })
  } catch (error) {
    return error as Problem
  }
  throw new Error(`${path} opens`)
}

describe('a folder that lies in the network', () => {
  test('is known by how Windows writes it', () => {
    for (const share of ['\\\\NAS\\Projekte', '\\\\192.168.1.5\\Projekte\\2024']) expect(isShare(share)).toBe(true)
    for (const other of ['\\\\NAS', '\\\\NAS\\', '\\\\?\\C:\\Projekte', 'D:\\Projekte', '/srv/Projekte', '//srv/Projekte']) expect(isShare(other)).toBe(false)
  })

  test('is not called missing when only this account cannot open it', () => {
    const problem = problemWith('\\\\NAS\\Projekte')
    expect(problem).toMatchObject({ kind: 'share_closed', details: { path: '\\\\NAS\\Projekte' } })
    expect(wordsFor(problem, 'de').title).not.toContain('gibt es')
  })

  test('is taken as written for the account of the program, each under a name of its own', () => {
    const first = withUnopenedShare([], '\\\\NAS\\Projekte')
    expect(first).toEqual([{ name: 'Projekte', path: '\\\\NAS\\Projekte\\', saves: false }])
    expect(withUnopenedShare(first, '\\\\ARCHIV\\Projekte\\2019\\..').at(-1)).toMatchObject({ name: 'Projekte (2)', path: '\\\\ARCHIV\\Projekte\\' })
  })

  test('is asked for by its address where its letter is not known', () => {
    asWindows()
    const problem = problemWith('Z:\\Projekte')
    expect(problem).toMatchObject({ kind: 'drive_missing', details: { drive: 'Z:' } })
    expect(wordsFor(problem, 'de').hint).toContain(' \\\\Server\\Freigabe.')
    expect(wordsFor(problem, 'en').hint).toContain(' \\\\Server\\Share.')
  })
})
