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
import { ShareOpenModel } from './model-sharing'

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
const shared = (copying: ModelCopying = ON): CadSharedModelView => ({
  id: 'm1',
  name: 'Haus B',
  documentId: 'doc',
  standing: { newest: { at: new Date().toISOString(), by: 'Anna' }, copying, answers: { kind: 'newest' } } satisfies ModelCopyStanding,
  current: true,
})

function draw(children: ReactNode, over: Partial<CadClient>) {
  const link = vi.fn<CadClient['link']>(() => Promise.resolve())
  const client: CadClient = { ...HTTP_CAD_CLIENT, live: false, sharingOn: () => Promise.resolve(true), models: () => Promise.resolve([]), link, ...over }
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={client}>{children}</CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
  return link
}

const projects = () => Promise.resolve([{ id: 'p1', name: 'Haus B' }] as ProjectListItem[])
const step = <LinkStep model={model} onLinked={() => undefined} onOpenOutside={() => undefined} loadProjects={projects} />
const pickProject = async () => fireEvent.click(await screen.findByRole('button', { name: 'Haus B' }))

describe('linking a model', () => {
  it('chooses nothing about copying for the person, and links with copying left unanswered', async () => {
    const link = draw(step, {})
    expect(await screen.findByTestId('cad-copying-after-link')).toHaveTextContent(/Bis dahin kommt von diesem Rechner nichts ins Projekt\.$/)
    expect(screen.queryByRole('switch')).toBeNull()
    await pickProject()
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', undefined))
  })

  it('asks whether a renamed file is the model the project has, and joins it only on that answer', async () => {
    const link = draw(step, { models: () => Promise.resolve([shared()]) })
    await pickProject()
    const same = await screen.findByRole('button', { name: /Ja, es ist „Haus B“/ })
    expect(link).not.toHaveBeenCalled()
    fireEvent.click(same)
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { sameModelAs: 'm1' }))
  })
})

describe('a linked model', () => {
  const linked = { ...model, linkedProjectId: 'p1', linkedProjectName: 'Haus B', linkedModelId: 'm1', shares: true }
  const unlink = vi.fn(() => Promise.resolve())
  const row = <LinkedModelRow model={linked} sharesModels onChanged={() => undefined} onUnlink={unlink} />
  const unanswered = { ...linked, linkedModelId: null, shares: null }

  it('keeps the name of the model inside what is marked as model content, its copy switch too', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    await screen.findByRole('switch')
    expect(namedOutsideModelContent([model.projectName as string])).toEqual([])
  })

  it('is halted and resumed in place', async () => {
    const pause = vi.fn<CadClient['pause']>((_project, _model, halted) => Promise.resolve([shared(halted ? paused() : ON)]))
    draw(row, { models: () => Promise.resolve([shared()]), pause })
    const copying = await screen.findByRole('switch', { name: '„Haus B neu.pln“ ins Projekt kopieren' })
    fireEvent.click(copying)
    await waitFor(() => expect(copying).not.toBeChecked())
    await waitFor(() => expect(copying).toBeEnabled())
    fireEvent.click(copying)
    await waitFor(() => expect(pause).toHaveBeenLastCalledWith('p1', 'm1', false))
  })

  it('asks before it takes the model off its project, and says what stays', async () => {
    draw(row, { models: () => Promise.resolve([shared()]) })
    fireEvent.click(await screen.findByRole('button', { name: 'Zuordnung zum Projekt aufheben' }))
    expect(await screen.findByText(/Fassungen, die schon dort liegen, bleiben/)).toBeInTheDocument()
    expect(unlink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung aufheben' }))
    await waitFor(() => expect(unlink).toHaveBeenCalledOnce())
  })

  it('has no answer yet: asks with two equal answers, and copies only after the yes', async () => {
    const link = draw(<ShareOpenModel model={unanswered} onAnswered={() => undefined} asks />, {})
    const yes = await screen.findByRole('button', { name: 'Ins Projekt kopieren' })
    expect(screen.getByText(/Bis Sie antworten, kommt nichts ins Projekt\.$/)).toBeInTheDocument()
    expect(yes.className).toBe(screen.getByRole('button', { name: 'Nicht kopieren' }).className)
    expect(link).not.toHaveBeenCalled()
    fireEvent.click(yes)
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: true }))
  })

  it('stays linked and unshared when its person says no', async () => {
    const link = draw(<ShareOpenModel model={unanswered} onAnswered={() => undefined} />, {})
    fireEvent.click(await screen.findByRole('button', { name: 'Nicht kopieren' }))
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith('p1', 'k', { shares: false }))
  })

  it('says so instead of asking where the project has switched copying of this model off', async () => {
    const link = draw(<ShareOpenModel model={{ ...linked, shares: null }} onAnswered={() => undefined} asks />, { models: () => Promise.resolve([shared(paused('Bert Zweiter'))]) })
    expect(await screen.findByTestId('cad-copying-paused-there')).toHaveTextContent('Es kommt nichts ins Projekt, bis es dort jemand wieder einschaltet.')
    expect(screen.queryByRole('button')).toBeNull()
    expect(link).not.toHaveBeenCalled()
  })
})
