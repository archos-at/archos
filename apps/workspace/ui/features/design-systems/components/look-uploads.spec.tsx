// @disk-inputs: shared/document-design/default/fonts/GeneralSans-Medium.ttf, shared/typefaces/EBGaramond-Regular.ttf
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { standardLook } from '../lib/example-look'
import { OfficeLookProvider } from '../office-look'
import { DesignSystemEditor } from './design-system-editor'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const OLD = 'assets/logo.svg'
const svg = (mark: string, name = 'Logo neu.svg') => new File([`<svg id="${mark}"/>`], name, { type: 'image/svg+xml' })

/** A server that keeps what it is sent, as the real one does. */
function keptOffice(edit: (design: DesignJson) => void = () => undefined, onPut: (design: DesignJson) => void = () => undefined, failures = 0) {
  let design = standardLook('Büro Berger')
  design.language = {}
  edit(design)
  let revision = 1
  const files = new Set([OLD])
  const calls: string[] = []
  const answer = () => Response.json({ designSystem: { id: 'own', scope: 'organization', revision: String(revision), design, readme: '', files: [], manifest: {} } })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const path = decodeURIComponent(url.split('/files/')[1] ?? '')
    if (method !== 'GET') calls.push(path ? `${method} ${path}` : method)
    if (url.includes('?path=')) return new Response('<svg/>')
    if (method === 'PUT') {
      files.add(path)
      revision += 1
      onPut(design)
    }
    if (method === 'DELETE') files.delete(path)
    if (method === 'PATCH' && failures-- > 0) return Response.json({ error: 'down' }, { status: 503 })
    if (method === 'PATCH') {
      const sent = JSON.parse(String(init.body)) as { design: DesignJson; revision: string }
      if (sent.revision !== String(revision)) return Response.json({ error: 'changed' }, { status: 409 })
      design = sent.design
      revision += 1
    }
    return answer()
  }))
  return { calls, files, design: () => design }
}

async function open(): Promise<void> {
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <OfficeLookProvider officeName="Büro Berger" rights={{ canManage: true, designsInChat: true, holder: 'o:u' }}>
        <DesignSystemEditor canManage designsInChat />
      </OfficeLookProvider>
    </I18nProvider>
  )
  await screen.findByTestId('design-system-basics')
}

const face = (design: DesignJson, slot = 'heading') => (design.type as Record<string, FaceSlot>)[slot]
const font = async (path: string, name: string) => new File([new Uint8Array(await readFile(join(process.cwd(), 'shared', path)))], name)
const save = () => userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
const saved = () => waitFor(() => expect(screen.queryByTestId('design-system-save-bar')).toBeNull())

beforeEach(() => vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo'))
afterEach(() => vi.unstubAllGlobals())

describe('a file given to a look', () => {
  it('leaves the saved logo alone until Save, so discarding brings it back', async () => {
    const office = keptOffice((design) => void (design.assets.logo = OLD))
    await open()
    await userEvent.upload(screen.getByTestId('file-input-logo'), svg('a'))
    expect(await screen.findByTestId('design-system-save-bar')).toBeTruthy()
    expect(office.calls).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Änderungen verwerfen' }))
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()

    await userEvent.upload(screen.getByTestId('file-input-logo'), svg('b'))
    await screen.findByTestId('design-system-save-bar')
    await save()
    await saved()
    const now = office.design().assets.logo ?? ''
    expect(now).toMatch(/^assets\/Logo-neu-[0-9a-f]{12}\.svg$/)
    expect(office.calls).toEqual([`PUT ${now}`, 'PATCH', `DELETE ${OLD}`])
    expect([...office.files]).toEqual([now])
  })

  it('does not save over a look somebody changed while a file was on its way', async () => {
    const office = keptOffice(undefined, (design) => void (design.name = 'Anders'))
    await open()
    await userEvent.upload(screen.getByTestId('file-input-logo'), svg('a'))
    await screen.findByTestId('design-system-save-bar')
    await save()
    expect(await screen.findByTestId('design-system-overtaken')).toBeTruthy()
    expect(office.calls).not.toContain('PATCH')
  })

  it('blames nobody else after a save of its own that failed halfway, and clears what it left', async () => {
    const office = keptOffice(undefined, undefined, 1)
    await open()
    await userEvent.upload(screen.getByTestId('file-input-logo'), svg('a'))
    await screen.findByTestId('design-system-save-bar')
    await save()
    await waitFor(() => expect(office.calls).toHaveLength(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Änderungen verwerfen' }))

    await userEvent.click(within(screen.getByTestId('design-system-basics')).getByRole('radio', { name: 'Mittig' }))
    await save()
    await saved()
    expect(screen.queryByTestId('design-system-overtaken')).toBeNull()
    expect([...office.files]).toEqual([OLD])
  })

  it('says at the row that a file is no SVG, and leaves nothing to save', async () => {
    keptOffice()
    await open()
    await userEvent.upload(screen.getByTestId('file-input-logo'), new File(['GIF89a'], 'Unser Logo.svg'))
    expect(await within(screen.getByTestId('design-system-file-logo')).findByText('Unser Logo.svg ist kein SVG.')).toBeTruthy()
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()
  })

  it('takes family, files and weight of an own font from the files, together', async () => {
    const office = keptOffice((design) => {
      for (const slot of ['heading', 'body']) Object.assign(face(design, slot), { family: 'Archivo', files: { '400': 'fonts/Archivo-Regular.ttf' }, weight: 400 })
    })
    await open()
    const files = [await font('document-design/default/fonts/GeneralSans-Medium.ttf', 'Haus.ttf'), await font('typefaces/EBGaramond-Regular.ttf', 'Andere.ttf'), new File(['x'], 'Notiz.ttf')]
    await userEvent.upload(screen.getByTestId('font-input-heading'), files)
    const row = within(screen.getByTestId('design-system-face-heading'))
    expect(await row.findByText('General Sans')).toBeTruthy()
    expect(row.getByText(/^Andere\.ttf .*EB Garamond.*General Sans/)).toBeTruthy()
    expect(row.getByText('Notiz.ttf lässt sich nicht verwenden. Eine TTF- oder OTF-Datei der Schrift geht.')).toBeTruthy()
    await userEvent.click(row.getByRole('checkbox'))
    await save()
    await saved()
    expect(face(office.design())).toMatchObject({
      family: 'General Sans',
      weight: 500,
      files: { '500': expect.stringMatching(/^fonts\/Haus-[0-9a-f]{12}\.ttf$/) },
      licence: { text: null, embed: true },
    })
    expect(Object.keys(face(office.design()).files)).toEqual(['500'])
  })
})
