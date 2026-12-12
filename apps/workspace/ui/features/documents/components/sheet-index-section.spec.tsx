import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { translatorFor } from '@/i18n'
import { dossierCopy } from '@/i18n/namespaces/dossier'
import type { SheetEntry, SheetListResponse } from '@/lib/sheets/sheet-wire'
import { storeyLabel } from '@/lib/sheets/storey-label'
import { SheetIndexSection } from './sheet-index-section'

const sheet = (overrides: Partial<SheetEntry> = {}): SheetEntry => ({
  documentId: 'doc-b',
  documentName: 'Planung_alt.pdf',
  page: 2,
  kind: 'drawing',
  view: 'floor_plan',
  storey: 'ground',
  titleBlock: { x: 0.74, y: 0.73, w: 0.25, h: 0.24 },
  drawingNumber: 'EP-03',
  revisionIndex: 'B',
  scale: '1:100',
  sources: {},
  laterIndex: null,
  ...overrides,
})

const response = (sheets: SheetEntry[], more = false): SheetListResponse => ({
  sheets,
  nextCursor: more ? '200' : null,
  truncated: false,
})

const open = () => fireEvent.click(screen.getByTestId('folder-brief-sheets-toggle'))

describe('the sheet index in the folder brief', () => {
  it('folds to a count and the drawing numbers, and opens to one line per sheet', () => {
    render(
      <SheetIndexSection
        projectId="p1"
        response={response([sheet(), sheet({ documentId: 'doc-s', drawingNumber: 'EP-04', view: 'section', storey: null })])}
      />
    )

    expect(screen.getByTestId('folder-brief-sheets-toggle').textContent).toContain('2 sheets')
    expect(screen.getByTestId('folder-brief-sheets-toggle').textContent).toContain('EP-03, EP-04')
    open()
    const rows = screen.getAllByTestId('sheet-index-row')
    expect(rows[0].textContent).toContain('EP-03\u00A0· Floor plan\u00A0· Ground floor\u00A0· Index B\u00A0· 1:100')
    expect(rows[0].textContent).toContain('Planung_alt.pdf')
    expect(rows[0].textContent).toContain('p. 2')
    expect(rows[1].textContent).toContain('EP-04\u00A0· Section')
  })

  it('says where a later index of the same sheet lies', () => {
    render(
      <SheetIndexSection
        projectId="p1"
        response={response([sheet({ laterIndex: { documentId: 'doc-c', documentName: 'scan_0314.pdf', revisionIndex: 'C' } })])}
      />
    )
    open()

    expect(screen.getByTestId('sheet-later-index').textContent).toBe('Index C is in scan_0314.pdf')
  })

  it('names a sheet whose number was not read without inventing one, and says when more exist', () => {
    render(
      <SheetIndexSection
        projectId="p1"
        response={response([sheet({ drawingNumber: null, revisionIndex: null, scale: null, storey: null })], true)}
      />
    )
    open()

    expect(screen.getByTestId('sheet-index-row').textContent).toContain('No drawing number\u00A0· Floor plan')
    expect(screen.getByText(/More sheets than shown here/)).toBeTruthy()
  })

  it.each([
    ['en', 'ground', 'Ground floor'],
    ['en', 'upper_1', '1st floor'],
    ['en', 'upper_2', '2nd floor'],
    ['en', 'upper_3', '3rd floor'],
    ['en', 'upper_11', '11th floor'],
    ['en', 'upper_22', '22nd floor'],
    ['en', 'lower_2', 'Basement level 2'],
    ['en', 'attic', 'Attic'],
    ['de', 'ground', 'Erdgeschoss'],
    ['de', 'upper_1', '1. Obergeschoss'],
    ['de', 'upper_12', '12. Obergeschoss'],
    ['de', 'lower_ground', 'Untergeschoss'],
    ['de', 'basement', 'Keller'],
    ['de', 'attic', 'Dachgeschoss'],
  ] as const)('names the storey code %s %s as %s', (locale, code, name) => {
    expect(storeyLabel(translatorFor(dossierCopy, locale), locale, code)).toBe(name)
  })

  it('shows no storey it has no name for, rather than the raw value', () => {
    expect(storeyLabel(translatorFor(dossierCopy, 'en'), 'en', 'EG')).toBeNull()
  })

  it('shows nothing for a project without mapped sheets', () => {
    const { container } = render(<SheetIndexSection projectId="p1" response={response([])} />)
    expect(container.textContent).toBe('')
  })
})
