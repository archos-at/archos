/**
 * @vitest-environment node
 */
import { zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const uploadDocument = vi.hoisted(() => vi.fn())
const answers = vi.hoisted(() => new Map<string, () => Response>())
const close = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('./shelf-upload', () => ({ uploadDocument }))
vi.mock('@/lib/connectors/outbound', () => ({
  openOutbound: () => ({
    fetch: async (url: string) => {
      const answer = answers.get(url)
      if (!answer) throw new TypeError('fetch failed')
      return answer()
    },
    close,
  }),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { BaseUrlRefused } from '@/lib/llm-credentials/base-url'
import { importLinkedFiles, linkedFileName } from './link-import'
import { linkImportRequestSchema } from './link-import-wire'

const SESSION = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const PROJECT = '11111111-1111-4111-8111-111111111111'
const AT = 'https://tenders.example.com'

const file = (type: string, headers: Record<string, string> = {}, body: BodyInit = 'bytes') => () => new Response(body, { headers: { 'content-type': type, ...headers } })
const importing = (...urls: string[]) =>
  importLinkedFiles(SESSION, PROJECT, { links: urls.map((url) => ({ url })) }, new Request('https://app.example.test'))
const filedNames = () => uploadDocument.mock.calls.map(([, input]) => input.file.name)

beforeEach(() => {
  answers.clear()
  close.mockClear()
  uploadDocument.mockReset()
  uploadDocument.mockImplementation(async (_session, { file: given }) => ({ documentId: `d-${given.name}`, filename: given.name }))
})

describe('fetching the files a page links', () => {
  it('files each under the name its server gives, and says which could not be had', async () => {
    answers.set(`${AT}/a`, file('application/pdf', { 'content-disposition': "attachment; filename*=UTF-8''Pl%C3%A4ne.pdf" }))
    answers.set(`${AT}/download`, file('application/pdf; charset=binary'))
    answers.set(`${AT}/login`, file('text/html; charset=utf-8'))
    answers.set(`${AT}/closed`, () => new Response(null, { status: 403 }))
    answers.set(`${AT}/inside`, () => {
      throw new TypeError('fetch failed', { cause: new BaseUrlRefused('resolves-private') })
    })

    const { filed, failed } = await importing(`${AT}/a`, `${AT}/download`, `${AT}/login`, `${AT}/closed`, `${AT}/inside`)

    expect(filed.map(({ filename }) => filename)).toEqual(['Pläne.pdf', 'download.pdf'])
    expect(failed.map(({ url, reason }) => [url, reason])).toEqual([
      [`${AT}/login`, expect.stringContaining('web page')],
      [`${AT}/closed`, expect.stringContaining('sign-in')],
      [`${AT}/inside`, 'The address is not on the public web'],
    ])
    expect(close).toHaveBeenCalledOnce()
  })

  it('files what an archive holds, by plain names, without its folders and hidden files', async () => {
    const zip = zipSync({ 'docs/Brief.pdf': new Uint8Array([1]), 'annex/Annex.pdf': new Uint8Array([2]), '__MACOSX/docs/._Brief.pdf': new Uint8Array([3]) })
    answers.set(`${AT}/all.zip`, file('application/zip', {}, zip as BodyInit))

    await importing(`${AT}/all.zip`)

    expect(filedNames().sort()).toEqual(['Annex.pdf', 'Brief.pdf'])
  })

  it('refuses an archive of too many files before it files one', async () => {
    const zip = zipSync(Object.fromEntries(Array.from({ length: 61 }, (_, index) => [`${index}.pdf`, new Uint8Array([1])])))
    answers.set(`${AT}/all.zip`, file('application/zip', {}, zip as BodyInit))

    const { failed } = await importing(`${AT}/all.zip`)

    expect(failed).toEqual([{ url: `${AT}/all.zip`, reason: expect.stringContaining('more than 60 files') }])
    expect(uploadDocument).not.toHaveBeenCalled()
  })

  it('takes https addresses only', () => {
    expect(linkImportRequestSchema.safeParse({ links: [{ url: 'http://tenders.example.com/a.pdf' }] }).success).toBe(false)
    expect(linkImportRequestSchema.safeParse({ links: [{ url: `${AT}/a.pdf` }] }).success).toBe(true)
  })

  it('keeps the ending of the file when the wanted name has none', () => {
    expect(linkedFileName(`${AT}/x/brief.pdf?v=2`, null, 'Auslobung')).toBe('Auslobung.pdf')
    expect(linkedFileName(`${AT}/x`, 'attachment; filename="..\\..\\plan.pdf"')).toBe('plan.pdf')
  })
})
