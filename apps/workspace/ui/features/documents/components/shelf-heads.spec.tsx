import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { cleanup, render, screen, within } from '@/test-utils'
import { PhoneFloatingBar } from '@/components/shell/phone-floating-bar'
import { ProjectSectionActions, ProjectSectionFrame, ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { SectionPlaceScope } from '@/components/shell/section-place'
import { SectionToolRowScope } from '@/components/shell/section-tool-row'
import { CLAUSE_JOIN } from '@/lib/format'
import { OfficeShelfHeader } from './office-shelf-workspace'
import { PersonalShelfHead } from './personal-shelf-workspace'

const media = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => media.phone }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/app/projects/p1/files',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

beforeEach(() => {
  media.phone = false
})

const up = { label: 'Up to Planung', onSelect: () => {} }
const folder = (inFolder: boolean): ReactNode =>
  inFolder ? <ProjectSectionPlace title="Index_C" trail={<span>Trail</span>} levels={[{ id: 'root', label: 'Documents', onSelect: () => {} }]} up={up} count="240 items" /> : null
const tools = <button type="button">Upload</button>

type Shelf = 'project' | 'office' | 'personal'
const BAND: Record<Shelf, string> = { project: 'shelf-head', office: 'office-shelf-header', personal: 'personal-shelf-header' }

function show(shelf: Shelf, inFolder: boolean): HTMLElement {
  const phone = media.phone
  const view =
    shelf === 'project' ? (
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" pathname="/app/projects/p1/files">
        <ProjectSectionActions>{tools}</ProjectSectionActions>
        {folder(inFolder)}
      </ProjectSectionFrame>
    ) : (
      <SectionPlaceScope root="Root">
        <SectionToolRowScope enabled={!phone}>
          {shelf === 'office' ? (
            <OfficeShelfHeader controls={tools} count={12} phone={phone} organizationName="Atelier Nord" places={<nav aria-label="places">places</nav>} />
          ) : (
            <PersonalShelfHead controls={tools} count={12} phone={phone} />
          )}
          {folder(inFolder)}
        </SectionToolRowScope>
      </SectionPlaceScope>
    )
  render(<>{phone && <PhoneFloatingBar onChat={false} newChatHref="/app" back={null} />}{view}</>)
  return screen.getByTestId(BAND[shelf])
}

describe('the three shelves share one head (ShelfHead)', () => {
  for (const shelf of ['project', 'office', 'personal'] as const) {
    it(`holds the phone's tool row in the ${shelf} head until the page knows it is on a phone, and not after`, () => {
      expect(within(show(shelf, false)).getByTestId('shelf-head-tools-held')).toHaveClass('hidden', 'h-11', 'phone:block')
      cleanup()

      media.phone = true
      const known = show(shelf, false)
      expect(within(known).queryByTestId('shelf-head-tools-held')).toBeNull()
      expect(within(known).getByRole('button', { name: 'Upload' })).toBeInTheDocument()
    })
  }

  it('on a phone stands the places above the search row, their rule clear of the field', () => {
    media.phone = true
    const band = show('office', false)
    const places = within(band).getByTestId('shelf-head-places')
    const row = within(band).getByTestId('files-tool-row')
    expect(within(places).getByRole('navigation', { name: 'places' })).toBeInTheDocument()
    expect(places.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(places).toHaveClass('pb-3')
    expect(row).toHaveClass('mt-4', 'max-md:mt-0')
    expect(row).not.toHaveClass('mt-3')
  })

  it('takes the places away in a folder on a phone, where the bar holds the way back', () => {
    media.phone = true
    expect(within(show('office', true)).queryByTestId('shelf-head-places')).toBeNull()
    cleanup()

    media.phone = false
    expect(within(show('office', true)).getByTestId('shelf-head-places')).toBeInTheDocument()
  })

  it('Meine Ablage stands still in a folder: its crumb, its title and count, its tool row, the folder on the path line under the head', () => {
    const band = show('personal', true)
    expect(within(band).getByTestId('page-header-crumb')).toHaveTextContent(/^Personal · Only you$/)
    expect(within(band).getByRole('heading', { level: 1 })).toHaveTextContent(/^My files12$/)
    expect(within(band).getByTestId('shelf-head-count')).toHaveTextContent('12')
    expect(within(band).getByTestId('files-tool-row')).toContainElement(screen.getByRole('button', { name: 'Upload' }))
    expect(within(band).queryByTestId('page-header-up')).toBeNull()
    const line = screen.getByTestId('section-place-line')
    expect(band).not.toContainElement(line)
    expect(within(line).getByTestId('section-place-current')).toHaveTextContent('Index_C')
    expect(within(line).getByTestId('page-header-count')).toHaveTextContent('240 items')
  })

  for (const shelf of ['project', 'office', 'personal'] as const) {
    it(`on a phone the ${shelf} head gives the folder to the bar, and keeps only the tool row`, () => {
      media.phone = true
      const band = show(shelf, true)
      const heading = within(band).getByRole('heading', { level: 1 })
      expect(heading).toHaveAccessibleName(/^Index_C/)
      expect(heading.closest('header')?.className).toContain('max-md:sr-only')
      expect(heading).toHaveAttribute('title', ['Index_C', '240 items'].join(CLAUSE_JOIN))
      expect(within(band).queryByTestId('page-header-crumb')).toBeNull()
      expect(screen.getAllByTestId('page-header-up')).toHaveLength(1)
      expect(within(band).queryByTestId('page-header-up')).toBeNull()
      expect(screen.getByTestId('page-header-up')).toHaveAccessibleName('Up to Planung')
      expect(screen.getByTestId('phone-folder')).toHaveTextContent('240 items')
      expect(screen.queryByTestId('section-place-line')).toBeNull()
      const rows = within(band).getAllByTestId('files-tool-row')
      expect(rows).toHaveLength(1)
      expect(rows[0]).toHaveClass('mt-4', 'max-md:mt-0')
      expect(rows[0]).not.toHaveClass('h-9')
    })
  }
})
