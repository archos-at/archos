import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({ listKeepRuns: vi.fn(), startKeepRun: vi.fn(), readKeepRun: vi.fn(), continueKeepRun: vi.fn(), stopKeepRun: vi.fn(), forgetKeepRun: vi.fn() }))
const bin = vi.hoisted(() => ({ startDocumentBinRun: vi.fn(), fetchDocumentBinRun: vi.fn() }))
const push = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('@/lib/projects/document-bin-runs/client', () => bin)
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), getToasts: () => [] } }))

import type { KeepRunView } from '@/lib/file-server/keep-runs/types'
import type { KeptFile } from '@/lib/file-server/wire'
import { copyRun } from '../fixtures'
import { copyRunsOf, forgetCopyRuns } from '../lib/copy-runs'
import { hasFailed } from '../lib/keeping'
import { CopyRuns } from './copy-runs'

const PROJECT = 'lindengasse'
const kept = (at: number, more: Partial<KeptFile> = {}): KeptFile => ({ path: `/server/L/${at}.pdf`, name: `${at}.pdf`, status: 'kept', documentId: `document-${at}`, ...more })
const SOME = [kept(1), kept(2)]
const stopped = (more: Partial<KeepRunView> = {}) => copyRun({ status: 'stopped', total: 200, done: 17, left: 183, problem: 'server_away', files: SOME, ...more })

async function shows(run: KeepRunView, onFiles = false): Promise<HTMLElement> {
  api.listKeepRuns.mockResolvedValue({ runs: [{ ...run, files: [] }] })
  api.readKeepRun.mockResolvedValue(run)
  render(<CopyRuns projectId={PROJECT} onFiles={onFiles} />)
  return screen.findByTestId('copy-run')
}

beforeEach(() => {
  vi.clearAllMocks()
  forgetCopyRuns()
})

describe('a copy of many files', () => {
  it('is found again by a page opened later, and followed to its end', async () => {
    const line = await shows(copyRun({ total: 20, done: 12, files: SOME }))
    expect(line).toHaveTextContent('12 of 20 files copied')
    expect(line).toHaveTextContent('This goes on when you close the page.')
    api.readKeepRun.mockResolvedValue(copyRun({ status: 'copied', total: 20, done: 20, files: [kept(3)] }))
    await waitFor(() => expect(line).toHaveAttribute('data-status', 'copied'), { timeout: 4000 })
    expect(line).toHaveTextContent('3 copies are now in the project.')
    expect(api.readKeepRun).toHaveBeenLastCalledWith(PROJECT, 'copy-run', SOME.length)
  })

  it('says that it waits for a server that does not answer', async () => {
    expect(await shows(copyRun({ total: 20, done: 12, problem: 'server_away' }))).toHaveTextContent('goes on by itself once it does')
  })

  it('stops when told to', async () => {
    const line = await shows(copyRun({ total: 200, done: 17 }))
    api.stopKeepRun.mockResolvedValue(stopped({ problem: 'by_person' }))
    await userEvent.click(within(line).getByRole('button', { name: 'Stop' }))
    expect(api.stopKeepRun).toHaveBeenCalledExactlyOnceWith(PROJECT, 'copy-run')
    expect(line).toHaveTextContent('You stopped the copying.')
  })

  it.each([
    ['server_away', 'The office server stopped answering.'],
    ['STORAGE_QUOTA_EXCEEDED', 'The storage of your office is full.'],
    ['who_knows', 'The copying was interrupted.'],
  ])('says why it stopped (%s) and copies the rest', async (problem, why) => {
    const line = await shows(stopped({ problem }))
    expect(line).toHaveTextContent('17 of 200 files are done')
    expect(line).toHaveTextContent(why)
    api.continueKeepRun.mockResolvedValue(copyRun({ total: 200, done: 17 }))
    await userEvent.click(within(line).getByRole('button', { name: 'Copy the remaining 183' }))
    expect(api.continueKeepRun).toHaveBeenCalledExactlyOnceWith(PROJECT, 'copy-run', {})
    expect(line).toHaveAttribute('data-status', 'copying')
  })

  it('says calmly which files a project does not take, and warns only of a real failure', async () => {
    const left = (name: string, problem = 'file_type'): KeptFile => kept(0, { name, path: `/server/L/${name}`, status: 'failed', documentId: null, problem })
    const line = await shows(copyRun({ status: 'copied', total: 4, done: 4, files: [...SOME, left('plot.log'), left('S-1.bak')] }))
    expect(line).toHaveTextContent('2 copies are now in the project. 2 stay on the server only: projects do not take files like these (.bak, .log).')
    expect(line.querySelector('.text-warning')).toBeNull()
    expect(hasFailed([left('plot.log')])).toBe(false)
    expect(hasFailed([left('plot.log'), left('S-2.pdf', 'internal')])).toBe(true)
  })

  it('settles the names the project already has', async () => {
    const conflict = { reason: 'name_conflict' as const, name: '3.pdf', suggestedName: '3 (2).pdf', folderId: null, existingDocumentId: 'old', existingName: '3.pdf' }
    const line = await shows(copyRun({ status: 'copied', total: 3, done: 3, files: [...SOME, kept(3, { status: 'name_taken', documentId: null, conflict })] }))
    await userEvent.click(within(line).getByRole('button', { name: 'Decide' }))
    api.continueKeepRun.mockResolvedValue(copyRun({ total: 3, done: 2 }))
    const asked = await screen.findByRole('dialog')
    await userEvent.click(within(asked).getByRole('radio', { name: 'Replace' }))
    await userEvent.click(within(asked).getByTestId('name-conflict-confirm'))
    await waitFor(() => expect(api.continueKeepRun).toHaveBeenCalledWith(PROJECT, 'copy-run', { choices: [{ path: '/server/L/3.pdf', choice: 'replace' }] }))
  })

  it('takes the new copies back, never what the project had before, and is gone then', async () => {
    const line = await shows(copyRun({ status: 'copied', total: 3, done: 3, files: [...SOME, kept(3, { status: 'new_version' })] }))
    bin.startDocumentBinRun.mockResolvedValue({ id: 'bin', status: 'binned', binned: ['document-1', 'document-2'], refused: [] })
    api.forgetKeepRun.mockResolvedValue(undefined)
    await userEvent.click(within(line).getByRole('button', { name: 'Remove the 2 new copies' }))
    expect(bin.startDocumentBinRun.mock.calls[0]).toEqual(expect.arrayContaining([expect.anything()]))
    expect(JSON.stringify(bin.startDocumentBinRun.mock.calls)).not.toContain('document-3')
    await waitFor(() => expect(screen.queryByTestId('copy-run')).toBeNull())
  })

  it('is put away, and leads to the files only from elsewhere', async () => {
    const line = await shows(copyRun({ status: 'copied', total: 2, done: 2, files: SOME }), true)
    expect(within(line).queryByRole('button', { name: 'Show' })).toBeNull()
    api.forgetKeepRun.mockResolvedValue(undefined)
    await userEvent.click(within(line).getByRole('button', { name: 'Put away' }))
    expect(api.forgetKeepRun).toHaveBeenCalledExactlyOnceWith(PROJECT, 'copy-run')
    await waitFor(() => expect(screen.queryByTestId('copy-run')).toBeNull())
  })

  it('keeps one started here while an older list is still on its way', async () => {
    let answer: (list: { runs: KeepRunView[] }) => void = () => undefined
    api.listKeepRuns.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    api.startKeepRun.mockResolvedValue(copyRun({ total: 20 }))
    render(<CopyRuns projectId={PROJECT} />)
    await copyRunsOf(PROJECT).startCopy({ folder: '/server/L' })
    answer({ runs: [] })
    expect(await screen.findByTestId('copy-run')).toHaveTextContent('0 of 20 files copied')
  })
})
