// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { conversationLink, passOnLink } from './share-link'

const here = { origin: 'https://example.test' }

describe('conversationLink', () => {
  test('is the project chat with the thread selected', () => {
    expect(
      conversationLink('conversation', 'c1', { ...here, pathname: '/app/projects/p1/chat' }),
    ).toBe('https://example.test/app/projects/p1/chat?session=c1')
  })

  test('works outside a project, where the chat route resolves the thread from history', () => {
    expect(conversationLink('conversation', 'c1', { ...here, pathname: '/app/chat' })).toBe(
      'https://example.test/app/chat?session=c1',
    )
  })

  test('offers no link from a page that is not a chat, rather than a wrong one', () => {
    expect(
      conversationLink('conversation', 'c1', { ...here, pathname: '/app/projects/p1/files' }),
    ).toBeNull()
  })

  test('offers none for a resource type with no address of its own here', () => {
    expect(
      conversationLink('document', 'd1', { ...here, pathname: '/app/projects/p1/chat' }),
    ).toBeNull()
  })
})

describe('passOnLink', () => {
  const nav = (parts: Partial<Navigator>): Navigator => parts as Navigator

  test('says so when neither works', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('insecure context')
    })
    const result = await passOnLink('https://x/y', 'Chat', nav({ clipboard: { writeText } as unknown as Clipboard }))
    expect(result).toBe('failed')
  })
})
