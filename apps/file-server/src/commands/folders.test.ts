import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { put, temporaryFolder } from '../../tests/office.ts'
import { readConfig, writeConfig } from '../config/config.ts'
import { folders } from './folders.ts'

const shell = vi.hoisted(() => ({ answer: '', asked: [] as string[], said: [] as string[], somebody: true }))
vi.mock('./shell.ts', async (original) => ({
  ...(await original<typeof import('./shell.ts')>()),
  canAsk: () => shell.somebody,
  say: (line: string) => void shell.said.push(line),
  asked: async (question: string) => {
    shell.asked.push(question)
    return shell.answer
  },
}))
vi.mock('../install/index.ts', async (original) => ({ ...(await original<object>()), applySettings: async () => false }))

beforeEach(() => Object.assign(shell, { answer: '', asked: [], said: [], somebody: true }))

function prepared(...names: string[]) {
  const root = temporaryFolder()
  const [data, projects] = [join(root, 'data'), join(root, 'Projekte')]
  for (const name of names) put(projects, { [`Lindengasse/${name}/a.txt`]: 'a' })
  vi.stubEnv('FILE_SERVER_DATA', data)
  onTestFinished(() => void vi.unstubAllEnvs())
  writeConfig(data, { ...readConfig(data), folders: [{ name: 'Projekte', path: projects, saves: false }] })
  return () => readConfig(data).hidden
}

test.each([
  ['ja', ['99_Personal']],
  ['', ['99_Persoanl']],
  ['nein', ['99_Persoanl']],
])('a name no folder has is asked about, and “%s” hides %j', async (answer, hidden) => {
  const now = prepared('99_Personal')
  shell.answer = answer
  expect(await folders(['hide', '99_Persoanl'])).toBe(0)
  expect(shell.asked).toEqual([expect.stringContaining('99_Personal')])
  expect(now()).toEqual(hidden)
  expect(shell.said.at(-1)).toMatch(answer === 'ja' ? /99_Personal\b.*Lindengasse/ : /99_Persoanl/)
})

test('nobody is asked about a name that is there, one that is like two others, or where nobody can answer', async () => {
  const now = prepared('99_Personal', '98_Personal')
  await folders(['hide', '99_Personal'])
  await folders(['hide', '9_Entwurf'])
  shell.somebody = false
  await folders(['hide', '97_Personal'])
  expect(shell.asked).toEqual([])
  expect(now()).toEqual(['99_Personal', '9_Entwurf', '97_Personal'])
})
