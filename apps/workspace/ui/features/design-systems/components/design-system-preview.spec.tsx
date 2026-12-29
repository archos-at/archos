import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { Toaster } from '@/components/ui/sonner'
import { DesignSystemPreview } from './design-system-preview'

const ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'
const { createObjectURL, revokeObjectURL } = URL

const renderPreview = (dirty = false) =>
  render(
    <I18nProvider initialLocale="de">
      <DesignSystemPreview id={ID} dirty={dirty} />
      <Toaster />
    </I18nProvider>
  )

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:sample')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
})

it('makes the one file asked for and downloads it under its name', async () => {
  const formats: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(`/api/design-systems/${ID}/preview`)
      formats.push((JSON.parse(String(init?.body)) as { format: string }).format)
      return new Response(new Uint8Array([1]), {
        headers: { 'Content-Disposition': 'attachment; filename="Client-meeting.pptx"' },
      })
    })
  )
  const downloaded: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloaded.push(this.download)
  })
  renderPreview()
  await userEvent.click(screen.getByTestId('design-preview-pptx'))
  await waitFor(() => expect(downloaded).toEqual(['Client-meeting.pptx']))
  expect(formats).toEqual(['pptx'])
})

it('says when files cannot be made right now', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'busy' }, { status: 503 })))
  renderPreview()
  await userEvent.click(screen.getByTestId('design-preview-pdf'))
  expect(await screen.findByText(/Gerade lassen sich keine Dateien erstellen/)).toBeTruthy()
})

it('asks to save first while the form holds edits', () => {
  renderPreview(true)
  expect(screen.getByText('Speichern Sie zuerst, dann können Sie eine Beispieldatei laden.')).toBeTruthy()
  expect(screen.getByTestId('design-preview-docx').hasAttribute('disabled')).toBe(true)
})

it('puts the buttons side by side only where their words fit', () => {
  renderPreview()

  const row = screen.getByTestId('design-preview-docx').parentElement
  expect(row?.className).toContain('grid-cols-1')
  expect(row?.className).toContain('@xs:grid-cols-2')
  expect(row?.parentElement?.className).toContain('@container')
})
