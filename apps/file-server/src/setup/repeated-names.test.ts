import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { namesBelow, together } from './repeated-names.ts'

const never = new AbortController().signal

function disk(...folders: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'file-server-names-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  for (const folder of folders) mkdirSync(join(root, folder), { recursive: true })
  return root
}

const repeated = async (...names: ReturnType<typeof namesBelow>[]) => {
  await Promise.all(names.map(({ looked }) => looked))
  expect(names.map(({ state }) => state)).toEqual(names.map(() => 'complete'))
  return together(names).filter(({ projects }) => projects > 1).map(({ name, projects }) => [name.toUpperCase(), projects])
}

test('a name counts once for every project that has it, most frequent first, spellings together', async () => {
  const root = disk('017/99_Intern', '017/Pläne/alt', '017/Fotos/alt', '017/Pläne/a/99_Tief', '018/99_INTERN', '018/#recycle', '018/Pläne/alt', '019/99_intern', '019/#recycle')
  expect(await repeated(namesBelow(root, never))).toEqual([['99_INTERN', 3], ['PLÄNE', 2], ['ALT', 2]])
})

test('projects may lie one level down, and in several shared folders', async () => {
  const projects = disk('2024/017 Lindengasse/99_Intern', '2024/018 Huber/99_Intern', '2025/019 Schule/99_Intern', '2025/020 Bad/Pläne')
  const archive = disk('1998/99_Intern', '1998/Pläne', '1999/99_Intern', '1999/Pläne')
  expect(await repeated(namesBelow(projects, never), namesBelow(archive, never))).toEqual([['99_INTERN', 5], ['PLÄNE', 3]])
})

test('it ends when its time is over, and the page can say so', async () => {
  const names = namesBelow(disk(...Array.from({ length: 400 }, (_, number) => `${number}/99_Intern/Honorare`)), never, 1)
  expect(names.state).toBe('looking')
  await names.looked
  expect(names.state).toBe('cut short')
})
