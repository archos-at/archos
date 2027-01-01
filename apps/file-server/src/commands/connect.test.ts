import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { temporaryFolder } from '../../tests/office.ts'
import { readConfig } from '../config/config.ts'
import { connect } from './connect.ts'

const shell = vi.hoisted(() => ({ answers: [] as string[], asked: [] as string[], said: [] as string[], somebody: true }))
vi.mock('./shell.ts', async (original) => ({
  ...(await original<typeof import('./shell.ts')>()),
  canAsk: () => shell.somebody,
  say: (line: string) => void shell.said.push(line),
  complain: () => {},
  asked: async (question: string) => {
    shell.asked.push(question)
    return shell.answers.shift() ?? ''
  },
}))
vi.mock('../setup/disks.ts', async (original) => ({ ...(await original<object>()), sharedHere: async () => [] }))
vi.mock('./folders.ts', async (original) => ({ ...(await original<object>()), applied: async () => {} }))

beforeEach(() => Object.assign(shell, { answers: [], asked: [], said: [], somebody: true }))

async function prepared() {
  const root = temporaryFolder()
  const [data, projects] = [join(root, 'data'), join(root, 'Projekte')]
  mkdirSync(projects)
  vi.stubEnv('FILE_SERVER_DATA', data)
  onTestFinished(() => void vi.unstubAllEnvs())
  const fake = await new FakeWorkspace().start()
  onTestFinished(() => fake.stop())
  return { data, projects, fake, line: ['--workspace', fake.url, '--code', GOOD_CODE] }
}
const named = () => shell.asked.filter((question) => question.includes('Berger Architekten'))

test('whoever is asked for the folders is told first whose code it is, and a no connects nothing', async () => {
  const { data, projects, fake, line } = await prepared()
  shell.answers = ['nein']
  expect(await connect(line)).toBe(1)
  expect(shell.asked).toEqual([expect.stringContaining('Berger Architekten')])
  expect([fake.connects.length, readConfig(data).folders.length]).toEqual([0, 0])

  shell.answers = ['', projects, '']
  expect(await connect(line)).toBe(0)
  expect(readConfig(data)).toMatchObject({ connection: { organizationName: 'Berger Architekten' }, folders: [{ path: projects }] })
})

test('a code that is wrong is asked for again before anything else', async () => {
  const { projects, fake } = await prepared()
  shell.answers = [GOOD_CODE, 'ja', projects, '']
  expect(await connect(['--workspace', fake.url, '--code', 'AAAAA-BBBBB-CCCCC-DDDDD'])).toBe(0)
  expect(named()).toHaveLength(1)
  expect(fake.connects).toHaveLength(1)
})

test('with everything on the line nobody is asked, and the name is printed', async () => {
  const { projects, fake, line } = await prepared()
  expect(await connect([...line, '--folder', projects])).toBe(0)
  expect([shell.asked, fake.looks]).toEqual([[], 0])
  expect(shell.said.join('\n')).toContain('Berger Architekten')
})

test('a code that is typed is named too, and where nobody can answer nothing is asked', async () => {
  const { projects, fake } = await prepared()
  shell.answers = [GOOD_CODE, 'n']
  expect(await connect(['--workspace', fake.url, '--folder', projects])).toBe(1)
  expect(named()).toHaveLength(1)
  shell.somebody = false
  await expect(connect(['--workspace', fake.url, '--folder', projects])).rejects.toMatchObject({ kind: 'usage' })
  expect(fake.connects).toHaveLength(0)
})
