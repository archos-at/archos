import { fileIntoProject } from '@/adapters/api/file-server-client'
import type { KeptFile, NewerOnServer } from '@/lib/file-server/wire'
import { byStatus, keptInTurn, notCopied } from './keeping'

/** Brings copies to the state the server has. A next index names the sheet it follows, which only a request of its own can say. */
export async function updateCopies(projectId: string, copies: readonly NewerOnServer[]): Promise<{ updated: number; failed: readonly KeptFile[] }> {
  const [following, same] = [copies.filter(({ isNextIndex }) => isNextIndex), copies.filter(({ isNextIndex }) => !isNextIndex)]
  const samePaths = same.map(({ path }) => path)
  const files = await keptInTurn(samePaths, async (paths) => (await fileIntoProject(projectId, { paths })).files).catch(() => samePaths.map(notCopied))
  for (const { documentId, path, changed } of following) {
    if (changed) {
      const [first] = await fileIntoProject(projectId, { paths: [changed] }).then((answer) => answer.files, () => [notCopied(changed)])
      if (first.status === 'failed') {
        files.push(first)
        continue
      }
    }
    files.push(...(await fileIntoProject(projectId, { paths: [path], documentId }).then((answer) => answer.files, () => [notCopied(path)])))
  }
  const { failed } = byStatus(files)
  return { updated: files.length - failed.length, failed }
}
