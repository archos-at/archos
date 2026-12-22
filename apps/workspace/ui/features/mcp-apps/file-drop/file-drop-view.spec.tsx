import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { answerOf, refusalWith, specApp } from '../host/spec-app'
import { FileDropView } from './file-drop-view'
import { folderChoicesOf } from './folders-of-result'

const folder = (id: string, name: string, parentId: string | null, access = 'write') => ({ id, name, parentId, access })
const FOLDERS = { rootAccess: 'write', folders: [folder('f-2', 'Grundrisse', 'f-1'), folder('f-1', 'Einreichung', null, 'read'), folder('f-3', 'Verträge', null, 'read')] }
const INPUT = { params: { id: 'project-1' } }
const LINK = answerOf({ stagedFileId: 's-1', put: { method: 'PUT', url: 'https://app.example.test/put/s-1', headers: { 'content-type': 'application/pdf' } } })
const TAKEN = { reason: 'name_conflict', name: 'EG.pdf', existingDocumentId: 'd-0', existingName: 'EG.pdf', suggestedName: 'EG (2).pdf' }
const file = (name = 'EG.pdf') => new File(['%PDF'], name, { type: 'application/pdf' })

const send = vi.fn()
beforeEach(() => {
  send.mockReset().mockResolvedValue(new Response('{}'))
  vi.stubGlobal('fetch', send)
})
afterEach(() => vi.unstubAllGlobals())

const drop = (result: Record<string, unknown>, answer: Parameters<typeof specApp>[0]) => {
  const host = specApp(answer)
  render(<FileDropView app={host.app} input={INPUT} result={answerOf(result)} />)
  return host
}

describe('folderChoicesOf', () => {
  it('offers only folders the person may file into, by their full path', () => {
    expect(folderChoicesOf(answerOf(FOLDERS))).toEqual([{ id: null, path: '' }, { id: 'f-2', path: 'Einreichung / Grundrisse' }])
  })
})

describe('FileDropView', () => {
  it('sends the bytes to the app and files them into the chosen folder, never through the assistant', async () => {
    const { calls, told } = drop(FOLDERS, (name) => (name === 'file-drop-link' ? LINK : answerOf({ document: { id: 'd-1' } })))
    await userEvent.selectOptions(screen.getByLabelText('Folder'), 'f-2')
    await userEvent.upload(screen.getByLabelText('Choose files', { selector: 'input' }), file())
    expect(await screen.findByText('Filed')).toBeInTheDocument()
    expect(send).toHaveBeenCalledWith('https://app.example.test/put/s-1', expect.objectContaining({ method: 'PUT', body: expect.any(File), credentials: 'omit' }))
    expect(calls).toEqual([
      ['file-drop-link', { name: 'EG.pdf', size: 4, mimeType: 'application/pdf' }],
      ['file-drop-file', { projectId: 'project-1', folderId: 'f-2', stagedFileId: 's-1', name: 'EG.pdf' }],
    ])
    expect(told).toEqual(['The person filed from their computer: "EG.pdf" (document d-1) into Einreichung / Grundrisse.'])
  })

  it('asks the person about a taken name, and files the sent copy on their answer', async () => {
    const { calls, told } = drop(FOLDERS, (name, args) => (name === 'file-drop-link' ? LINK : args.onConflict ? answerOf({ document: { id: 'd-2' } }) : refusalWith(409, TAKEN)))
    await userEvent.upload(screen.getByLabelText('Choose files', { selector: 'input' }), file())
    await userEvent.click(await screen.findByRole('button', { name: 'Keep both' }))
    expect(await screen.findByText('Filed')).toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(1)
    expect(calls.at(-1)).toEqual(['file-drop-file', { projectId: 'project-1', stagedFileId: 's-1', name: 'EG.pdf', onConflict: 'keep_both' }])
    expect(told).toHaveLength(1)
  })

  it('goes on with the next file when one cannot be sent, and tells the assistant only of the filed one', async () => {
    send.mockRejectedValueOnce(new TypeError('blocked'))
    const { told } = drop(FOLDERS, (name) => (name === 'file-drop-link' ? LINK : answerOf({ document: { id: 'd-3' } })))
    await userEvent.upload(screen.getByLabelText('Choose files', { selector: 'input' }), [file('A.pdf'), file('B.pdf')])
    expect(await screen.findByText('Not filed')).toBeInTheDocument()
    await waitFor(() => expect(told).toEqual([expect.stringContaining('"B.pdf"')]))
    expect(told[0]).not.toContain('A.pdf')
  })

  it('is no drop zone for a person who may only read', () => {
    drop({ rootAccess: 'read', folders: [] }, () => answerOf({}))
    expect(screen.getByTestId('file-drop-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('file-drop-zone')).toBeNull()
  })
})
