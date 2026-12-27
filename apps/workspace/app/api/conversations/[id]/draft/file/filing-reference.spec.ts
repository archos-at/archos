/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { filingReference } from '@/lib/conversations/draft-filing'

describe('filingReference — one reference per path', () => {
  it.each([
    ['the same file name in two folders', '/drafts/haus-a/raumbuch.xlsx', '/drafts/haus-b/raumbuch.xlsx'],
    ['two names that differ only in a character a reference cannot hold', '/drafts/Bericht 1.docx', '/drafts/Bericht-1.docx'],
    ['two names without a Latin letter', '/drafts/Отчёт.md', '/drafts/План.md'],
  ])('keeps %s apart', (_which, one, other) => {
    expect(filingReference('conv-1', one)).not.toBe(filingReference('conv-1', other))
  })

  it('bounds a long conversation id and keeps a hash suffix', () => {
    const ref = filingReference('c'.repeat(300), '/entwuerfe/a.md')
    expect(ref).toHaveLength(200)
    expect(ref).toMatch(/-[0-9a-f]{8}$/)
  })

  it('does not collide two long keys that share a truncated prefix', () => {
    const longId = 'c'.repeat(300)
    expect(filingReference(longId, '/entwuerfe/a.md')).not.toBe(
      filingReference(longId, '/entwuerfe/b.md'),
    )
  })

  it('treats path fringe as the same key', () => {
    expect(filingReference('conv-1', ' /entwuerfe/Aktenvermerk.md')).toBe(
      filingReference('conv-1', '/entwuerfe/Aktenvermerk.md'),
    )
  })
})
