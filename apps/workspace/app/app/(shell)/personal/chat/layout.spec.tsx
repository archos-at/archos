import { isValidElement, type ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'

const Bridge = vi.hoisted(() => ({ children }: { children: ReactNode }) => children)
vi.mock('@/features/documents/components/file-preview-host', () => ({ FilePreviewBridge: Bridge }))
vi.mock('@/i18n/server', () => ({ getTranslations: async () => (key: string) => key }))

import PersonalChatLayout from './layout'

describe('the personal chat shows a file beside it, as a project’s chat does (KAN-107: „Datei anzeigen“ did nothing)', () => {
  test('the chat renders inside the file preview', () => {
    const page = PersonalChatLayout({ children: 'chat' })
    expect(isValidElement(page) && page.type).toBe(Bridge)
    expect((page.props as { children: ReactNode }).children).toBe('chat')
  })
})
