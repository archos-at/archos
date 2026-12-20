import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { DesignSystemPreview } from './design-system-preview'

const ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'
const NAMES = {
  pdf: 'File-note.pdf',
  docx: 'Building-description.docx',
  xlsx: 'Room-schedule.xlsx',
  pptx: 'Client-meeting.pptx',
}

const renderPreview = (dirty = false) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <DesignSystemPreview id={ID} revision="r1" dirty={dirty} />
    </I18nProvider>
  )

const { createObjectURL, revokeObjectURL } = URL

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:sample')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
})

describe('DesignSystemPreview', () => {
  it('makes one sample per format through design-system-preview and offers each to open', async () => {
    const formats: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        expect(url).toBe(`/api/design-systems/${ID}/preview`)
        const { format } = JSON.parse(String(init?.body)) as { format: keyof typeof NAMES }
        formats.push(format)
        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'Content-Disposition': `attachment; filename="${NAMES[format]}"` },
        })
      })
    )
    renderPreview()
    expect(screen.getByText(/Echte Dateien im gespeicherten Erscheinungsbild/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Beispieldateien erstellen' }))
    const link = await within(screen.getByTestId('design-preview-pptx')).findByRole('link', {
      name: 'Client-meeting.pptx öffnen',
    })
    expect(link.getAttribute('download')).toBe('Client-meeting.pptx')
    for (const [format, name] of Object.entries(NAMES)) {
      expect(
        within(screen.getByTestId(`design-preview-${format}`)).getByRole('link', {
          name: `${name} öffnen`,
        })
      ).toBeTruthy()
    }
    expect(formats.sort()).toEqual(['docx', 'pdf', 'pptx', 'xlsx'])
  })

  it('says the samples show the saved state while the form holds edits, and names an unavailable preview', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'busy' }, { status: 503 }))
    )
    renderPreview(true)
    expect(screen.getByText(/zeigt den gespeicherten Stand/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Beispieldateien erstellen' }))
    expect(
      await within(screen.getByTestId('design-preview-pdf')).findByText(/gerade nicht verfügbar/)
    ).toBeTruthy()
  })
})
