/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageRequestError } from '../../pages/lib/page-client'
import { pageImportRequests, sendPersistently } from './page-import-requests'

const failingWith = (...errors: unknown[]) => {
  const send = vi.fn(async () => {
    const error = errors[send.mock.calls.length - 1]
    if (error) throw error
    return 'sent'
  })
  return send
}

describe('sendPersistently', () => {
  it('sends again after a lost connection and a busy server', async () => {
    const send = failingWith(new TypeError('fetch failed'), new PageRequestError(503, 'UNKNOWN', 'busy'))
    await expect(sendPersistently(send, async () => {})).resolves.toBe('sent')
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('waits as long as the server asks for', async () => {
    const waited: number[] = []
    await sendPersistently(failingWith(new PageRequestError(429, 'RATE_LIMITED', 'slow down', undefined, 30)), async (ms) => void waited.push(ms))
    expect(waited).toHaveLength(1)
    expect(waited[0]).toBeGreaterThanOrEqual(30_000)
  })

  it('takes a refusal for an answer, and gives up in the end', async () => {
    const refused = failingWith(new PageRequestError(422, 'UPLOAD_SCREENED', 'screened'))
    await expect(sendPersistently(refused, async () => {})).rejects.toThrow('screened')
    expect(refused).toHaveBeenCalledTimes(1)
    const down = failingWith(...Array.from({ length: 9 }, () => new PageRequestError(500, 'UNKNOWN', 'down')))
    await expect(sendPersistently(down, async () => {})).rejects.toThrow('down')
    expect(down).toHaveBeenCalledTimes(5)
  })
})

describe('pageImportRequests', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks for the folders again when the server is busy, as long after as it says', async () => {
    vi.useFakeTimers()
    const answers = [new Response(null, { status: 429, headers: { 'Retry-After': '30' } }), Response.json({ folderIdByPath: { Pläne: 'f1' } })]
    const fetched = vi.fn(async () => answers.shift() as Response)
    vi.stubGlobal('fetch', fetched)

    const folders = pageImportRequests({ projectId: 'p1' }, '/api/projects/p1/folders', null).ensureFolders(['Pläne'])
    const settled = vi.fn()
    folders.then(settled, settled)
    await vi.advanceTimersByTimeAsync(29_000)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(10_000)
    await expect(folders).resolves.toEqual({ Pläne: 'f1' })
    expect(fetched).toHaveBeenCalledTimes(2)
  })
})
