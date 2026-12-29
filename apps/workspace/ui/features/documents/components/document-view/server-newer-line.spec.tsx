import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { OriginNow } from '@/lib/file-server/wire'
import { render, screen } from '@/test-utils'
import { showServerFiles } from '@/shared/navigation/server-file-link'
import { ServerNewerLine } from './server-newer-line'
import type { DocumentViewState } from './use-document-view-state'

const AT = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'
const NEXT = { path: '/server/2024_017 Lindengasse/Pläne/S-101_E.pdf', modified: '2026-12-21T08:00:00.000Z', newer: true }
const origin = { serverName: 'SRV-BUERO', path: 'Projekte/S-101_D.pdf', at: AT, modified: null, keptAt: '2026-10-01T08:00:00.000Z', keptBy: 'user', versionId: null }
const take = vi.fn()
beforeEach(() => take.mockClear())
const over = (standing: OriginNow['standing'], state: object = {}) =>
  render(<ServerNewerLine state={{ serverOrigin: { origin, standing, taking: false, take }, file: { revision: null }, canManage: true, projectId: 'p1', ...state } as unknown as DocumentViewState} />)

describe('the line over a document whose file on the office’s server is newer', () => {
  it('takes the newer state of the same file', async () => {
    over({ state: 'newer', modified: '2026-12-20T08:00:00.000Z', likely: null })
    expect(screen.getByRole('status')).toHaveTextContent(/Dec 20, 2026/)
    await userEvent.click(screen.getByTestId('server-newer-take'))
    expect(take).toHaveBeenCalledExactlyOnceWith(AT)
  })

  it('names the next index that lies beside it', () => {
    over({ state: 'same', modified: null, likely: NEXT })
    expect(screen.getByRole('status')).toHaveTextContent(/S-101_E\.pdf.*Dec 21, 2026/)
  })

  it('shows the newer file over the open one before anybody takes it', async () => {
    const opened = vi.fn(() => true)
    const stop = showServerFiles(opened)
    over({ state: 'same', modified: null, likely: NEXT })
    await userEvent.click(screen.getByTestId('server-newer-look'))
    stop()
    expect(opened).toHaveBeenCalledExactlyOnceWith('/app/projects/p1/files/server/2024_017%20Lindengasse/Pl%C3%A4ne/S-101_E.pdf')
    expect(take).not.toHaveBeenCalled()
  })

  it('only says so to who may not file into the project', () => {
    over({ state: 'same', modified: null, likely: NEXT }, { canManage: false })
    expect(screen.getByRole('status')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['is the same', { state: 'same', modified: null, likely: null }, {}],
    ['only differs', { state: 'differs', modified: '2026-12-20T08:00:00.000Z', likely: null }, {}],
    ['has an older one of its name elsewhere', { state: 'gone', modified: null, likely: { ...NEXT, newer: false } }, {}],
    ['is newer, but this is an earlier index already', { state: 'newer', modified: '2026-12-20T08:00:00.000Z', likely: null }, { file: { revision: { supersededBy: 'd2' } } }],
  ] as const)('is not there where the file %s', (_, standing, state) => {
    over(standing as OriginNow['standing'], state)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
