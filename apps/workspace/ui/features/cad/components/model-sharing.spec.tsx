import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { namedOutsideModelContent } from '@/test-utils/model-content'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import type { CadSharedModelView, ModelCopyStanding, ModelCopying } from '@/lib/cad/states/state-wire'
import type { CadModelView } from '@/lib/cad/wire'
import { CadClientProvider } from '../hooks/client-context'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { LinkedModelRow } from './linked-model-row'
import { LinkStep } from './link-step'
import { CopiedOpenModel, ShareOpenModel, useCopiedHere } from './model-sharing'

const model: CadModelView = {
  deviceId: 'd',
  instanceId: 'i',
  deviceName: null,
  projectKey: 'k',
  projectName: 'Haus B neu.pln',
  projectKind: 'solo',
  cadVersion: '28',
  warning: null,
  selection: null,
  highlighted: false,
  linkedProjectId: null,
  linkedProjectName: null,
  linkedModelId: null,
    shares: null,
}
const ON: ModelCopying = { kind: 'on', since: '2026-12-01T08:00:00.000Z' }
const paused = (by: string | null = null): ModelCopying => ({ kind: 'paused', since: new Date().toISOString(), by })
const OFFICE_OFF: ModelCopying = { kind: 'office-off' }
const standing = (over: Partial<ModelCopyStanding> = {}): ModelCopyStanding => ({
  newest: { at: new Date().toISOString(), by: 'Anna' },
  copying: ON,
  answers: { kind: 'newest' },
  ...over,
})
const shared = ({ standing: own, ...over }: Partial<Omit<CadSharedModelView, 'standing'>> & { standing?: Partial<ModelCopyStanding> } = {}): CadSharedModelView => ({
  id: 'm1',
  name: 'Haus B',
  documentId: 'doc',
  standing: standing(own),
  current: true,
  ...over,
})

function draw(children: ReactNode, over: Partial<CadClient>) {
  const link = vi.fn<CadClient['link']>(() => Promise.resolve())
  const client: CadClient = {
    ...HTTP_CAD_CLIENT,
    live: false,
    sharingOn: () => Promise.resolve(true),
    models: () => Promise.resolve([]),
    link,
    ...over,
  }
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={client}>{children}</CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
  return link
}

const step = (over: Partial<CadModelView> = {}) => (
  <LinkStep
    model={{ ...model, ...over }}
    onLinked={() => undefined}
    onOpenOutside={() => undefined}
    loadProjects={projects}
  />
)
const projects = () => Promise.resolve([{ id: 'p1', name: 'Haus B' }] as ProjectListItem[])
const pickProject = async () => fireEvent.click(await screen.findByRole('button', { name: 'Haus B' }))

describe('linking a model', () => {
  it('chooses nothing about copying for the person, and says the question comes after the project', async () => {
    draw(step(), {})
    expect(await screen.findByTestId('cad-copying-after-link')).toHaveTextContent(/^Ob Fassungen von „Haus B neu\.pln“ ins Projekt kopiert werden, fragt .+ Sie gleich danach\. Bis dahin kommt von diesem Rechner nichts ins Projekt\.$/)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ins Projekt kopieren' })).toBeNull()
  })

  it('links with copying left unanswered, so nothing reaches the project yet', async () => {
    const link = draw(step(), {})
    await pickProject()
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', undefined))
  })

  it('says, in an office that switched copying off, that nothing goes into the project, and asks nothing', async () => {
    draw(step(), { sharingOn: () => Promise.resolve(false) })
    expect(await screen.findByTestId('cad-copying-after-link')).toHaveTextContent('Ihr Büro hat das Kopieren aus Archicad ausgeschaltet. Von „Haus B neu.pln“ kommt nichts ins Projekt.')
  })

  it('asks whether a renamed file is the model the project has, and joins it only on that answer', async () => {
    const link = draw(step(), { models: () => Promise.resolve([shared()]) })
    await pickProject()
    const same = await screen.findByRole('button', { name: /Ja, es ist „Haus B“/ })
    expect(link).not.toHaveBeenCalled()
    fireEvent.click(same)
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { sameModelAs: 'm1' }))
  })

  it('links one more model when the person says it is another', async () => {
    const link = draw(step(), { models: () => Promise.resolve([shared()]) })
    await pickProject()
    fireEvent.click(await screen.findByRole('button', { name: /Nein, es ist ein weiteres Modell/ }))
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', undefined))
  })

  it('does not ask about a model on a server, which names itself', async () => {
    const link = draw(step({ projectKind: 'teamwork' }), { models: () => Promise.resolve([shared()]) })
    await pickProject()
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', undefined))
  })
})

describe('a linked model', () => {
  const linked = { ...model, linkedProjectId: 'p1', linkedProjectName: 'Haus B', linkedModelId: 'm1', shares: true }
  const unlink = vi.fn(() => Promise.resolve())
  const row = <LinkedModelRow model={linked} sharesModels onChanged={() => undefined} onUnlink={unlink} />

  it('keeps the name of the model inside what is marked as model content, its copy switch too', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    await screen.findByRole('switch')
    expect(namedOutsideModelContent([model.projectName as string])).toEqual([])
  })

  it('says how far the copy is and whose it is, and is halted and resumed in place', async () => {
    const pause = vi.fn<CadClient['pause']>((_project, _model, halted) =>
      Promise.resolve([shared({ standing: { copying: halted ? paused() : ON } })])
    )
    draw(row, { models: () => Promise.resolve([shared()]), pause })
    expect(await screen.findByText(/Aktuelle Fassung: heute, \d\d:\d\d, Anna · so wie jetzt offen/)).toBeInTheDocument()
    const copying = screen.getByRole('switch', { name: '„Haus B neu.pln“ ins Projekt kopieren' })
    expect(copying).toBeChecked()
    fireEvent.click(copying)
    await waitFor(() => expect(copying).not.toBeChecked())
    await waitFor(() => expect(copying).toBeEnabled())
    fireEvent.click(copying)
    await waitFor(() => expect(pause).toHaveBeenLastCalledWith('p1', 'm1', false))
  })

  it('says when copies come and who sees them, and what stays to be seen without', async () => {
    const pause = vi.fn<CadClient['pause']>(() => Promise.resolve([shared({ standing: { copying: paused() } })]))
    draw(row, { models: () => Promise.resolve([shared()]), pause })
    expect(await screen.findByTestId('cad-copying-sentence')).toHaveTextContent(/beim Öffnen, beim Sichern und zwei Minuten nach der letzten Änderung.+Sehen kann sie nur, wer Zugang zum Projekt hat.+auch wenn es jemand anderes öffnet/)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() =>
      expect(screen.getByTestId('cad-copying-sentence')).toHaveTextContent(/keine neue Fassung ins Projekt\. Alle Fassungen bis zur letzten \(heute, .+\) sehen dort weiterhin alle/)
    )
    expect(screen.getByRole('link', { name: 'Was aus Archicad ins Projekt kopiert wird' })).toHaveAttribute('href', '/app/organization/cad#office-copies')
  })

  it('keeps every version a press away', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    expect(await screen.findByRole('link', { name: 'Alle Fassungen ansehen' })).toHaveAttribute('href', '/app/projects/p1/files?doc=doc')
  })

  it('dates copying by the project it copies to, not by this computer, whose connection may be younger', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    expect(await screen.findByTestId('cad-copying-sentence')).toHaveTextContent(/^Im Projekt eingeschaltet seit .+\. Solange das Modell offen ist/)
  })

  it('says who switched it off, so that nobody wonders about a colleague', async () => {
    draw(row, { models: () => Promise.resolve([shared({ standing: { copying: paused('Bert Zweiter') } })]) })
    expect(await screen.findByTestId('cad-copying-sentence')).toHaveTextContent(/^Im Projekt ausgeschaltet seit .+, von Bert Zweiter\. Es kommt keine neue Fassung/)
  })

  it('offers no switch where no computer sends the model, and says why nothing new comes', async () => {
    draw(row, { models: () => Promise.resolve([shared({ standing: { copying: { kind: 'not-sent' } } })]) })
    expect(await screen.findByTestId('cad-copying-sentence')).toHaveTextContent(/^Kein Rechner schickt eine 3D-Kopie aus Archicad in dieses Projekt\. Es kommt keine neue Fassung/)
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('says that the office sees nothing where no copy was made before it was switched off', async () => {
    draw(row, { models: () => Promise.resolve([shared({ standing: { copying: paused(), newest: null } })]) })
    expect(await screen.findByText(/Das Büro sieht von diesem Modell nichts/)).toBeInTheDocument()
  })

  it('claims to be current only where that was found out', async () => {
    draw(row, { models: () => Promise.resolve([shared({ current: null })]) })
    expect(await screen.findByText(/Aktuelle Fassung/)).not.toHaveTextContent('jetzt offen')
  })

  it('asks before it takes the model off its project, and says what stays', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    fireEvent.click(await screen.findByRole('button', { name: 'Zuordnung zum Projekt aufheben' }))
    expect(await screen.findByText(/Fassungen, die schon dort liegen, bleiben/)).toBeInTheDocument()
    expect(unlink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung aufheben' }))
    await waitFor(() => expect(unlink).toHaveBeenCalledOnce())
  })

  it('shows a model not copied with the same switch, off, and copies it once that is turned on', async () => {
    const notCopied = { ...linked, shares: false }
    const link = draw(<LinkedModelRow model={notCopied} sharesModels onChanged={() => undefined} onUnlink={unlink} />, { models: () => Promise.resolve([]) })
    const copying = await screen.findByRole('switch', { name: '„Haus B neu.pln“ ins Projekt „Haus B“ kopieren' })
    expect(copying).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Wird nicht ins Projekt kopiert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ins Projekt kopieren' })).toBeNull()
    fireEvent.click(copying)
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: true }))
  })

  it('offers no switch in an office that switched it off', async () => {
    draw(row, { models: () => Promise.resolve([shared({ standing: { copying: OFFICE_OFF } })]) })
    expect(await screen.findByText(/Das Büro hat das Kopieren ausgeschaltet/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('has no answer yet: asks with two equal answers, and copies only after the yes', async () => {
    const unanswered = { ...linked, linkedModelId: null, shares: null }
    const link = draw(<ShareOpenModel model={unanswered} onAnswered={() => undefined} asks />, {})
    const yes = await screen.findByRole('button', { name: 'Ins Projekt kopieren' })
    const no = screen.getByRole('button', { name: 'Nicht kopieren' })
    expect(screen.getByText(/^Soll „Haus B neu\.pln“ ins Projekt kopiert werden\?.+Bis Sie antworten, kommt nichts ins Projekt\.$/)).toBeInTheDocument()
    expect(yes.className).toBe(no.className)
    expect(link).not.toHaveBeenCalled()
    fireEvent.click(yes)
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: true }))
  })

  it('stays linked and unshared when its person says no', async () => {
    const link = draw(<ShareOpenModel model={{ ...linked, linkedModelId: null, shares: null }} onAnswered={() => undefined} />, {})
    fireEvent.click(await screen.findByRole('button', { name: 'Nicht kopieren' }))
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: false }))
  })

  it('says so instead of asking where the project has switched copying of this model off', async () => {
    const link = draw(<ShareOpenModel model={{ ...linked, shares: null }} onAnswered={() => undefined} asks />, {
      models: () => Promise.resolve([shared({ standing: { copying: paused('Bert Zweiter') } })]),
    })
    expect(await screen.findByTestId('cad-copying-paused-there')).toHaveTextContent(
      'Im Projekt hat Bert Zweiter das Kopieren für „Haus B neu.pln“ ausgeschaltet. Es kommt nichts ins Projekt, bis es dort jemand wieder einschaltet.'
    )
    expect(screen.queryByText(/^Soll /)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(link).not.toHaveBeenCalled()
  })

  it('says, where another computer copies the model already, into which project and since when, and asks only about changes from here', async () => {
    const link = draw(<ShareOpenModel model={{ ...linked, shares: null }} onAnswered={() => undefined} asks />, { models: () => Promise.resolve([shared()]) })
    expect(
      await screen.findByText(
        /^„Haus B neu\.pln“ kommt schon als 3D-Kopie ins Projekt „Haus B“, eingeschaltet seit .+, von einem anderen Rechner\. Sollen auch Ihre Änderungen von hier dorthin kommen\? Bis Sie antworten, kommt von diesem Rechner nichts dazu\.$/
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/Bis Sie antworten, kommt nichts ins Projekt/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ins Projekt kopieren' }))
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: true }))
  })
})

describe('a model this computer copies already', () => {
  const copied = { ...model, linkedProjectId: 'p1', linkedProjectName: 'Haus B', linkedModelId: 'm1', shares: true }

  function Told({ model: open, onRead }: { model: CadModelView | null; onRead: () => void }) {
    const here = useCopiedHere(open)
    return here ? <CopiedOpenModel model={copied} copied={here} onRead={onRead} /> : <p>nichts</p>
  }

  it('says into which project, since when, and whose the newest version is, instead of a question', async () => {
    draw(<Told model={copied} onRead={() => undefined} />, { models: () => Promise.resolve([shared()]) })
    expect(await screen.findByTestId('cad-copied-there')).toHaveTextContent(
      /^„Haus B neu\.pln“ kommt als 3D-Kopie ins Projekt „Haus B“, auch von diesem Rechner\. Eingeschaltet seit .+\. Aktuelle Fassung: heute, \d\d:\d\d, Anna$/
    )
    expect(screen.queryByRole('button', { name: 'Nicht kopieren' })).toBeNull()
  })

  it('has nothing to tell where the project does not get the model from any computer', async () => {
    const models = vi.fn(() => Promise.resolve([shared({ standing: { copying: { kind: 'not-sent' } } })]))
    draw(<Told model={copied} onRead={() => undefined} />, { models })
    await waitFor(() => expect(models).toHaveBeenCalled())
    expect(await screen.findByText('nichts')).toBeInTheDocument()
  })

  it('stops with its one switch, and then says since when it is off', async () => {
    const pause = vi.fn<CadClient['pause']>(() => Promise.resolve([shared({ standing: { copying: paused() } })]))
    draw(<Told model={copied} onRead={() => undefined} />, { models: () => Promise.resolve([shared()]), pause })
    const copying = await screen.findByRole('switch', { name: '„Haus B neu.pln“ ins Projekt „Haus B“ kopieren' })
    expect(copying).toBeChecked()
    fireEvent.click(copying)
    await waitFor(() => expect(pause).toHaveBeenCalledExactlyOnceWith('p1', 'm1', true))
    await waitFor(() => expect(screen.getByTestId('cad-copied-there')).toHaveTextContent(/^Im Projekt ausgeschaltet seit /))
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  it('is told once: its press says it was read', async () => {
    const onRead = vi.fn()
    draw(<Told model={copied} onRead={onRead} />, { models: () => Promise.resolve([shared()]) })
    fireEvent.click(await screen.findByRole('button', { name: 'Verstanden' }))
    expect(onRead).toHaveBeenCalledOnce()
  })
})
