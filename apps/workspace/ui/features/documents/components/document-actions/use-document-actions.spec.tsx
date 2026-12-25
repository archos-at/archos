import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { server } from '@/mocks/server'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { INGEST_ALREADY_DONE, INGEST_RUNNING } from '@/lib/documents/reingest-codes'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { NAME_TAKEN_REASON } from '@/lib/documents/name-taken'
import { FOLDER_DELETED_REASON, IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { useDocumentActions } from './use-document-actions'

const DOCUMENT = { id: 'doc-1', filename: 'Einreichplan_EG.pdf', displayName: null, status: 'processing' }

function refuseWith(details: Record<string, unknown>) {
  server.use(
    http.post('/api/documents/doc-1/reingest', () =>
      HttpResponse.json({ error: 'Conflict', code: 'CONFLICT', details }, { status: 409 })
    )
  )
}

function setup() {
  const onReingested = vi.fn()
  const changed = vi.fn()
  const unsubscribe = onDocumentsChanged(changed)
  const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'officeShelf', onReingested }))
  return { hook, onReingested, changed, unsubscribe }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useDocumentActions — reingest refusals', () => {
  it('says it is already being read, and refreshes, when the job is running', async () => {
    refuseWith({ status: 'processing', code: INGEST_RUNNING })
    const info = vi.spyOn(toast, 'info')
    const error = vi.spyOn(toast, 'error')
    const { hook, onReingested, changed, unsubscribe } = setup()

    let result: string | null = null
    await act(async () => {
      result = await hook.result.current.reingest()
    })

    expect(result).toBe('processing')
    expect(info).toHaveBeenCalledWith(expect.stringMatching(/bereits gelesen|already being read/i))
    expect(error).not.toHaveBeenCalled()
    expect(onReingested).toHaveBeenCalledWith('doc-1', 'processing')
    expect(changed).toHaveBeenCalled()
    unsubscribe()
  })

  it('says it is already finished, and reports the healed status, after a heal', async () => {
    refuseWith({ status: 'completed', code: INGEST_ALREADY_DONE })
    const info = vi.spyOn(toast, 'info')
    const error = vi.spyOn(toast, 'error')
    const { hook, onReingested, changed, unsubscribe } = setup()

    await act(async () => {
      await hook.result.current.reingest()
    })

    expect(info).toHaveBeenCalledWith(expect.stringMatching(/bereits fertig|already finished/i))
    expect(error).not.toHaveBeenCalled()
    expect(onReingested).toHaveBeenCalledWith('doc-1', 'completed')
    expect(changed).toHaveBeenCalled()
    unsubscribe()
  })

  it('keeps the generic error for a refusal it has no words for', async () => {
    refuseWith({ status: 'stored', code: 'INGEST_NOT_ELIGIBLE' })
    const error = vi.spyOn(toast, 'error')
    const { hook, onReingested, unsubscribe } = setup()

    let result: string | null = 'unset'
    await act(async () => {
      result = await hook.result.current.reingest()
    })

    expect(result).toBeNull()
    expect(error).toHaveBeenCalled()
    expect(onReingested).not.toHaveBeenCalled()
    unsubscribe()
  })
})

describe('useDocumentActions — move refusals', () => {
  const refusedMove = async (details: Record<string, unknown>) => {
    server.use(http.patch('/api/documents/doc-1/folder', () => HttpResponse.json({ error: 'refused', code: 'CONFLICT', details }, { status: 409 })))
    const error = vi.spyOn(toast, 'error')
    const onMoved = vi.fn()
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'files', onMoved }))
    let moved: boolean | null = null
    await act(async () => {
      moved = await hook.result.current.move('f-restricted', 'Verwaltung')
    })
    expect(moved).toBe(false)
    expect(onMoved).not.toHaveBeenCalled()
    return error.mock.lastCall?.[0]
  }

  it.each([
    ['an IFC model cannot go into a restricted folder (ADR-0087)', { code: IFC_IN_RESTRICTED_FOLDER }, /not everyone may read yet/],
    ['the folder holds a document of that name the person may not see', { reason: NAME_TAKEN_REASON }, '“Verwaltung” already has a document named “Einreichplan_EG.pdf”.'],
    ['a legal hold keeps it from becoming a revision of another', { reason: LEGAL_HOLD_REASON }, /“Einreichplan_EG\.pdf” is under a legal hold/],
    ['the folder was deleted', { reason: FOLDER_DELETED_REASON }, /that folder no longer exists/],
    ['something it has no words for', {}, 'The document could not be moved. Please try again.'],
  ])('says so when %s', async (_why, details, words) => {
    expect(await refusedMove(details)).toEqual(typeof words === 'string' ? expect.stringContaining(words) : expect.stringMatching(words))
  })
})

describe('useDocumentActions: undoing a move from the menu', () => {
  it('puts the document back in the folder it came from', async () => {
    const sent: unknown[] = []
    server.use(
      http.patch('/api/documents/doc-1/folder', async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ ok: true })
      })
    )
    const success = vi.spyOn(toast, 'success')
    const onMoved = vi.fn()
    const hook = renderHook(() => useDocumentActions({ document: { ...DOCUMENT, folderId: 'f-from' }, scope: 'files', onMoved }))

    await act(async () => {
      await hook.result.current.move('f-to', 'Korrespondenz')
    })
    const said = success.mock.calls.at(-1)?.[1] as unknown as { action: { onClick: () => void } }
    await act(async () => said.action.onClick())

    await waitFor(() => expect(onMoved).toHaveBeenLastCalledWith('doc-1', 'f-from'))
    expect(sent).toEqual([{ folderId: 'f-to' }, { folderId: 'f-from', expectedFolderId: 'f-to' }])
  })

  it('leaves the document where a colleague has moved it since, and says so', async () => {
    let calls = 0
    server.use(
      http.patch('/api/documents/doc-1/folder', () =>
        ++calls === 1 ? HttpResponse.json({ ok: true }) : HttpResponse.json({ details: { reason: 'moved_since' } }, { status: 409 })
      )
    )
    const success = vi.spyOn(toast, 'success')
    const error = vi.spyOn(toast, 'error')
    const onMoved = vi.fn()
    const hook = renderHook(() => useDocumentActions({ document: { ...DOCUMENT, folderId: 'f-from' }, scope: 'files', onMoved }))
    await act(async () => {
      await hook.result.current.move('f-to', 'Korrespondenz')
    })
    const said = success.mock.calls.at(-1)?.[1] as unknown as { action: { onClick: () => void } }
    await act(async () => said.action.onClick())

    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringMatching(/moved to another folder in the meantime/)))
    expect(onMoved).toHaveBeenCalledTimes(1)
  })
})

describe('useDocumentActions — deleting', () => {
  it('moves a project document to the bin and says until when it can be restored', async () => {
    const permanent = vi.fn()
    server.use(
      http.post('/api/documents/doc-1/bin', () =>
        HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-04T10:00:00.000Z' })
      ),
      http.delete('/api/documents/doc-1', () => {
        permanent()
        return new HttpResponse(null, { status: 204 })
      })
    )
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const onDeleted = vi.fn()
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'files', onDeleted }))

    let removed = false
    await act(async () => {
      removed = await hook.result.current.remove()
    })

    expect(removed).toBe(true)
    expect(permanent).not.toHaveBeenCalled()
    expect(onDeleted).toHaveBeenCalledWith('doc-1')
    expect(success).toHaveBeenCalledWith(
      expect.stringMatching(/^“Einreichplan_EG\.pdf” is in the bin\. Restorable until .*2026\.$/),
      expect.objectContaining({ action: expect.anything() })
    )
  })

  it('moves an office shelf document to the Bürobibliothek’s bin and says until when (KAN-90)', async () => {
    const binned = vi.fn()
    const permanent = vi.fn()
    server.use(
      http.post('/api/documents/doc-1/bin', () => {
        binned()
        return HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-08T10:00:00.000Z' })
      }),
      http.delete('/api/documents/doc-1', () => {
        permanent()
        return new HttpResponse(null, { status: 204 })
      })
    )
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'officeShelf' }))

    await act(async () => {
      await hook.result.current.remove()
    })

    expect(binned).toHaveBeenCalledTimes(1)
    expect(permanent).not.toHaveBeenCalled()
    expect(success).toHaveBeenCalledWith(expect.stringMatching(/Einreichplan_EG\.pdf.*(bin|Papierkorb)/), expect.objectContaining({ action: expect.anything() }))
  })

  it('deletes a held project file for good, so its name never shows in the project bin', async () => {
    const binned = vi.fn()
    const permanent = vi.fn()
    server.use(
      http.post('/api/documents/doc-1/bin', () => {
        binned()
        return HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-04T10:00:00.000Z' })
      }),
      http.delete('/api/documents/doc-1', () => {
        permanent()
        return new HttpResponse(null, { status: 204 })
      })
    )
    vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const held = { ...DOCUMENT, status: 'quarantined' }
    const hook = renderHook(() => useDocumentActions({ document: held, scope: 'files' }))

    expect(hook.result.current.erases).toBe(true)
    await act(async () => {
      await hook.result.current.remove()
    })

    expect(binned).not.toHaveBeenCalled()
    expect(permanent).toHaveBeenCalledTimes(1)
  })

  it('moves a file in Meine Ablage to that shelf’s bin, never deleting it for good', async () => {
    const binned = vi.fn()
    const permanent = vi.fn()
    server.use(
      http.post('/api/documents/doc-1/bin', () => {
        binned()
        return HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-04T10:00:00.000Z' })
      }),
      http.delete('/api/documents/doc-1', () => {
        permanent()
        return new HttpResponse(null, { status: 204 })
      })
    )
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'personal' }))

    expect(hook.result.current.erases).toBe(false)
    let removed = false
    await act(async () => {
      removed = await hook.result.current.remove()
    })

    expect(removed).toBe(true)
    expect(binned).toHaveBeenCalledTimes(1)
    expect(permanent).not.toHaveBeenCalled()
    expect(success).toHaveBeenCalledWith(expect.stringMatching(/bin/), expect.anything())
  })

  it('says a legal hold keeps the document, when the bin refuses for that', async () => {
    server.use(
      http.post('/api/documents/doc-1/bin', () =>
        HttpResponse.json({ error: 'Conflict', code: 'CONFLICT', details: { reason: 'legal_hold' } }, { status: 409 })
      )
    )
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 'id')
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'files' }))

    let removed = true
    await act(async () => {
      removed = await hook.result.current.remove()
    })

    expect(removed).toBe(false)
    expect(error).toHaveBeenCalledWith('The document is under a legal hold and cannot be deleted')
  })
})

describe('useDocumentActions — taking it back from the toast', () => {
  const lastAction = (spy: ReturnType<typeof vi.spyOn>) =>
    (spy.mock.lastCall as unknown as [string, { action?: { onClick: () => void } } | undefined])[1]?.action

  it('a binned document offers „Rückgängig“, which restores it from the bin', async () => {
    const restored = vi.fn()
    server.use(
      http.post('/api/documents/doc-1/bin', () =>
        HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-04T10:00:00.000Z' })
      ),
      http.post('/api/documents/doc-1/restore', () => {
        restored()
        return HttpResponse.json({ documentId: 'doc-1', folderId: null, restoredTo: 'original' })
      })
    )
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'files' }))
    await act(async () => {
      await hook.result.current.remove()
    })

    const action = lastAction(success)
    expect(action).toBeDefined()
    await act(async () => {
      action?.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(restored).toHaveBeenCalledTimes(1)
    expect(success).toHaveBeenLastCalledWith(expect.stringMatching(/restored/))
  })

  it('a held file is deleted for good and offers nothing to take back', async () => {
    server.use(http.delete('/api/documents/doc-1', () => new HttpResponse(null, { status: 204 })))
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const hook = renderHook(() => useDocumentActions({ document: { ...DOCUMENT, status: 'quarantined' }, scope: 'personal' }))
    await act(async () => {
      await hook.result.current.remove()
    })
    expect(lastAction(success)).toBeUndefined()
  })

  it('a rename offers „Rückgängig“, which gives the file its previous name back', async () => {
    const sent: unknown[] = []
    server.use(
      http.patch('/api/documents/doc-1', async ({ request }) => {
        const body = (await request.json()) as { displayName: string | null }
        sent.push(body.displayName)
        return HttpResponse.json({ displayName: body.displayName })
      })
    )
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
    const onRenamed = vi.fn()
    const hook = renderHook(() => useDocumentActions({ document: DOCUMENT, scope: 'files', onRenamed }))
    await act(async () => {
      await hook.result.current.rename('Einreichplan EG Index B')
    })
    await act(async () => {
      lastAction(success)?.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(sent).toEqual(['Einreichplan EG Index B', null])
    expect(onRenamed).toHaveBeenLastCalledWith('doc-1', null)
  })
})
