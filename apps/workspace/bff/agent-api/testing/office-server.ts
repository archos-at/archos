import { NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import type { LinkedFolder } from '@/lib/file-server/wire'

export const OFFICE_FOLDER = '/server/2019 School'
export const PROMISE = `${OFFICE_FOLDER}/Letters/Load promise.pdf`
export const SCAN = `${OFFICE_FOLDER}/Permits/Permit.pdf`
const CHANGED = '2019-05-14T09:00:00Z'

export const linkedFolder = (over: Partial<LinkedFolder> = {}): LinkedFolder => ({
  path: OFFICE_FOLDER,
  name: '2019 School',
  folder: 'Projects/2019 School',
  serverId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b',
  serverName: 'OFFICE-NAS',
  connected: true,
  awaySince: null,
  signedOff: false,
  problem: null,
  saves: false,
  linkedAt: '2026-12-01T08:00:00Z',
  ...over,
})

export const TEXT = 'The floor above the ground level carries 5.0 kN/m².'

export const nothingLinked = () => new NotFoundError('No folder of the office’s server is linked to this project.', { reason: 'no_linked_folder' })
export const serverAway = () => new ServiceUnavailableError('The office’s server OFFICE-NAS has not been reachable since 2026-12-27 18:00 UTC.', { reason: 'server_away' })

/** What the office’s server answers in the specs: one letter with text, one scan without. */
export function officeAnswer(how: string, paths: readonly string[]): Record<string, unknown> {
  const letter = { path: PROMISE, size: 182_000, modified: CHANGED }
  const scan = { path: SCAN, size: 9_400_000, modified: CHANGED }
  switch (how) {
    case 'list':
      return {
        entries: [
          { path: `${OFFICE_FOLDER}/Permits`, kind: 'folder', files: 12, modified: CHANGED },
          { ...letter, kind: 'file' },
        ],
        total: 2,
        complete: true,
      }
    case 'glob':
      return { files: [letter, scan], total: 2, complete: true }
    case 'grep':
      return {
        files: [{ ...letter, count: 2, pages: [3], lines: [{ page: 3, text: TEXT }] }],
        total: 1,
        complete: false,
        searched: 41,
        without_text: { count: 1, paths: [SCAN] },
      }
    default:
      return {
        files: paths.map((path) => (path === PROMISE ? { ...letter, pages: 4, text: [{ page: 3, text: TEXT }] } : { ...scan, path, problem: 'no_text' })),
      }
  }
}
