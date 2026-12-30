import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { chatCopy } from '@/i18n/namespaces/chat'
import { NOT_READ_REASONS, sanitizeFilesNotRead } from '@/lib/conversations/files-not-read'
import { detailsNeedAttention } from './answer-details'
import { FilesNotReadSection } from './files-not-read'

describe('FilesNotReadSection', () => {
  it('names each file with what kept it from being read', () => {
    render(
      <FilesNotReadSection
        files={[
          { fileName: 'Statik.pdf', reason: 'too_large' },
          { fileName: 'Bescheid.pdf', reason: 'pages', pages: 3 },
        ]}
      />
    )
    const rows = within(screen.getByTestId('files-not-read')).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent(`Statik.pdf · ${chatCopy.messages.en.answerDetails.filesNotRead.reason.too_large}`)
    expect(rows[1]).toHaveTextContent('Bescheid.pdf · 3 ')
  })

  it('is not there when everything was read', () => {
    render(<FilesNotReadSection files={undefined} />)
    expect(screen.queryByTestId('files-not-read')).toBeNull()
  })

  it('marks the details for a file that did not open, not for single unread pages', () => {
    expect(detailsNeedAttention({ filesNotRead: [{ fileName: 'Statik.pdf', reason: 'missing' }] })).toBe(true)
    expect(detailsNeedAttention({ filesNotRead: [{ fileName: 'Bescheid.pdf', reason: 'pages', pages: 1 }] })).toBe(false)
  })
})

describe('sanitizeFilesNotRead', () => {
  it('takes every reason the agent sends and drops what it does not know', () => {
    const sent = NOT_READ_REASONS.map((reason) => ({ file_name: 'a.pdf', reason, pages: 2 }))
    expect(sanitizeFilesNotRead(sent)?.map((file) => file.reason)).toEqual([...NOT_READ_REASONS])
    expect(sanitizeFilesNotRead([{ file_name: 'a.pdf', reason: 'bored' }, { reason: 'missing' }])).toBeUndefined()
  })

  it('needs a page count to say that pages were not read', () => {
    expect(sanitizeFilesNotRead([{ file_name: 'a.pdf', reason: 'pages', pages: 0 }])).toBeUndefined()
  })
})
