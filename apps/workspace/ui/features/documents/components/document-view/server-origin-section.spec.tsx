import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ServerOrigin } from '@/lib/file-server/wire'
import { ServerOriginSection } from './server-origin-section'

const origin: ServerOrigin = {
  serverName: 'SRV-BUERO',
  path: 'Projekte/2024_017 Lindengasse/Pläne/S-101_D.pdf',
  modified: '2026-12-02T08:00:00.000Z',
  keptAt: '2026-12-28T12:00:00.000Z',
  keptBy: 'u1',
  versionId: null,
}
const answers = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json(body, { status }))))
afterEach(() => vi.unstubAllGlobals())

describe('where a filed document came from', () => {
  it('is the server, the way there, how old the file was and when it was filed', async () => {
    answers({ id: 'd1', serverOrigin: origin })
    render(<ServerOriginSection documentId="d1" otherwise={<p>Uploaded with its folder</p>} />)
    const section = await screen.findByTestId('server-origin')
    expect(section).toHaveTextContent('SRV-BUERO')
    expect(screen.queryByText('Uploaded with its folder')).toBeNull()
    expect(screen.getByTestId('server-origin-path')).toHaveTextContent(origin.path)
    expect(section).toHaveTextContent(/2 Dec.*28 Dec|12\/2.*12\/28|Dec 2.*Dec 28/)
  })

  it.each([
    ['came another way', { serverOrigin: null }, 200],
    ['cannot be read', { error: 'no' }, 500],
  ])('makes room for what is known of a document that %s', async (_, body, status) => {
    answers(body, status)
    render(<ServerOriginSection documentId="d1" otherwise={<p>Uploaded with its folder</p>} />)
    expect(await screen.findByText('Uploaded with its folder')).toBeVisible()
    expect(screen.queryByTestId('server-origin')).toBeNull()
  })
})
