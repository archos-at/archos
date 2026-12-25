import { describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { JSX } from 'react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({ useAuth: () => ({ switchToOrganization: vi.fn() }) }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: null, signOut: vi.fn() }) }))
vi.mock('@/features/onboarding/components/product-tour', () => ({ useStartProductTour: () => vi.fn() }))
vi.mock('@/features/product-feedback/components', () => ({
  useFeedbackAvailable: () => false,
  useFeedbackUpdatedCount: () => 0,
  useOpenFeedbackThreads: () => vi.fn(),
}))

import { TooltipProvider } from '@/components/ui/tooltip'
import { TemporaryChatToggleView } from '@/features/chat/components/conversation-privacy/TemporaryChatToggle'
import { FolderCard } from '@/features/documents/components/folder-navigation'
import { FolderRow } from '@/features/documents/components/folder-table-row'
import { AttachmentFacts } from '@/features/inbound-mail/components/attachment-row'
import { I18nProvider } from '@/i18n'
import { ProjectSwitcher } from './project-switcher'
import { SidebarUserMenu } from './sidebar-user-menu'

const PROJECTS = [{ id: 'p-1', name: 'Messprojekt Lindengasse' }]
const noop = async (): Promise<boolean> => true

const FOLDER: Parameters<typeof FolderCard>[0] = {
  folder: { id: 'f-1', name: '01 Einreichung', parentId: null, path: '01 Einreichung' } as Parameters<typeof FolderCard>[0]['folder'],
  itemCount: 6,
  onOpen: vi.fn(),
  onRenameFolder: noop,
  actions: null,
  editing: false,
  onEditingChange: vi.fn(),
}

const CONTROLS: Record<string, JSX.Element> = {
  'the project switch': <ProjectSwitcher projects={PROJECTS} activeProjectId="p-1" />,
  'the project switch in the icon rail': <ProjectSwitcher projects={PROJECTS} activeProjectId="p-1" collapsed />,
  'the account menu': <SidebarUserMenu authRequired user={{ name: 'Anna Erste' }} organizations={[]} />,
  'the temporary switch, off': <TemporaryChatToggleView pressed={false} onPressedChange={vi.fn()} />,
  'the temporary switch, on': <TemporaryChatToggleView pressed onPressedChange={vi.fn()} />,
  'a folder card': <FolderCard {...FOLDER} />,
  'a folder in the list': (
    <table>
      <tbody>
        <FolderRow {...FOLDER} />
      </tbody>
    </table>
  ),
  'the preview of an attachment': (
    <AttachmentFacts
      name="Beilage_1.pdf"
      part={{ contentType: 'application/pdf', sizeBytes: 100 } as Parameters<typeof AttachmentFacts>[0]['part']}
      contentUrl="/beilage"
      onPreview={vi.fn()}
    />
  ),
}

const words = (text: string): string =>
  ` ${text.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

const shownIn = (control: Element): string => {
  const shown = control.cloneNode(true) as Element
  for (const unseen of shown.querySelectorAll('.sr-only')) unseen.remove()
  return shown.textContent ?? ''
}

describe('a control answers to the words it shows (WCAG 2.5.3)', () => {
  for (const kind of ['a folder card', 'a folder in the list']) {
    test(`${kind} is opened by the folder's name, and its tooltip holds the whole path`, () => {
      const { container } = render(
        <I18nProvider initialLocale="de" fixedLocale>
          <TooltipProvider>
            {kind === 'a folder card' ? (
              <FolderCard {...FOLDER} where="Pläne / Ausführung" />
            ) : (
              <table>
                <tbody>
                  <FolderRow {...FOLDER} />
                </tbody>
              </table>
            )}
          </TooltipProvider>
        </I18nProvider>
      )
      const open = container.querySelector('button[data-attr="files-open"]')
      expect(open).toHaveAccessibleName(/01 Einreichung/)
      expect(open).toHaveAttribute('title', expect.stringContaining(kind === 'a folder card' ? 'Pläne / Ausführung' : '01 Einreichung'))
    })
  }

  for (const locale of ['de', 'en'] as const) {
    for (const [name, control] of Object.entries(CONTROLS)) {
      test(`${name}, ${locale}`, () => {
        const { container } = render(
          <I18nProvider initialLocale={locale} fixedLocale>
            <TooltipProvider>{control}</TooltipProvider>
          </I18nProvider>
        )
        expect(container.querySelector('button')).not.toBeNull()
        for (const button of container.querySelectorAll('button')) {
          const shown = shownIn(button)
          if (!shown.trim()) continue
          expect(words(button.getAttribute('aria-label') ?? shown)).toContain(words(shown))
        }
      })
    }
  }
})
