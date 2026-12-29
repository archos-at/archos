import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { readConfig } from '../config/config.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { writeStatus } from '../link/status.ts'
import { prepareContainer } from './container.ts'

async function container() {
  const root = mkdtempSync(join(tmpdir(), 'file-server-container-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const [dataFolder, mounts] = [join(root, 'data'), join(root, 'folders')]
  for (const folder of [dataFolder, join(mounts, 'Projekte'), join(mounts, 'Archiv')]) mkdirSync(folder, { recursive: true })
  const workspace = await new FakeWorkspace().start()
  onTestFinished(() => workspace.stop())
  const begin = (env: Record<string, string> = {}) => prepareContainer({ dataFolder, mounts, env: { FILE_SERVER_CODE: GOOD_CODE, FILE_SERVER_WORKSPACE: workspace.url, ...env } })
  return { dataFolder, workspace, begin }
}

test('mounts, names to hide and the code come from the compose file; the code is spent once', async () => {
  const { dataFolder, workspace, begin } = await container()
  await begin({ FILE_SERVER_HIDE: '99_Intern, Personal', FILE_SERVER_SAVES: 'Projekte' })
  await begin()
  expect(workspace.connects).toHaveLength(1)
  expect(readConfig(dataFolder)).toMatchObject({ hidden: ['99_Intern', 'Personal'], folders: [{ name: 'Archiv', saves: false }, { name: 'Projekte', saves: false }] })
})

test('after the office disconnected it, a new code in the compose file connects it again', async () => {
  const { dataFolder, workspace, begin } = await container()
  await begin()
  const now = new Date().toISOString()
  writeStatus(dataFolder, { state: 'revoked', since: now, at: now, pid: 1, version: PROGRAM_VERSION, problem: null, lastContactAt: now, folders: [], reading: null })
  await begin({ FILE_SERVER_CODE: 'AAAAA-AAAAA-AAAAA-AAAAA' })
  await begin()
  expect(workspace.connects).toHaveLength(3)
})
