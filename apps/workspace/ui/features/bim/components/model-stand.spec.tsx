import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CadSharedModelView, ModelCopyStanding } from '@/lib/cad/states/state-wire'
import { bimCopy } from '@/i18n/namespaces/bim'
import { useTranslations } from '@/i18n'
import type { FiledState } from '@/lib/bim/types'
import type { BimModelHeaderView } from '../lib/model-header'
import { render } from '@/test-utils'

const listProjectModels = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/model-states-client', async (original) => ({ ...(await original<object>()), listProjectModels }))

import { ModelStand } from './model-stand'
import { model } from './model-view.fixtures'
import type { ModelViewController } from './use-model-view-controller'

const ANNA: FiledState = { version: 1, at: new Date(Date.now() - 60_000).toISOString(), by: 'Anna', copied: true }
const BEN: FiledState = { version: 2, at: new Date().toISOString(), by: 'Ben', copied: true }

type Shown = Partial<Pick<ModelViewController, 'modelId' | 'newer' | 'showNewer'>> & { drawn?: Partial<BimModelHeaderView> } & Partial<BimModelHeaderView>

function Stand({ drawn, modelId = 'm-1', newer = null, showNewer = () => undefined, ...over }: Shown) {
  const t = useTranslations(bimCopy)
  const listed = model(over)
  const controller = { t, locale: 'en', model: listed, drawn: drawn ? model(drawn) : listed, projectId: 'p-1', modelId, newer, showNewer }
  return <ModelStand model={controller as unknown as ModelViewController} />
}
const shared = ({ standing, ...over }: Partial<Omit<CadSharedModelView, 'standing'>> & { standing?: Partial<ModelCopyStanding> }): CadSharedModelView => ({
  id: 'shared-1',
  name: 'House',
  documentId: model().documentId,
  standing: { newest: { at: ANNA.at, by: 'Anna' }, copying: { kind: 'on', since: '2026-12-01T08:00:00.000Z' }, answers: { kind: 'newest' }, ...standing },
  current: true,
  ...over,
})
const said = () => screen.getByTestId('model-stand').textContent

beforeEach(() => listProjectModels.mockReset().mockResolvedValue([]))

describe('which version is drawn', () => {
  it('says in one word that it is the newest there is, from when and by whom, and claims no more for a file put there by hand', async () => {
    listProjectModels.mockResolvedValue([shared({ documentId: 'another-file' })])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(said()).toMatch(/^Current version: today, \d.*, Anna$/))
  })

  it.each([
    [true, 'same as open in Archicad now'],
    [false, 'changed in Archicad since'],
    [null, 'from Archicad'],
  ])('says how a version that came by itself stands to what its reader has open (%s)', async (current, words) => {
    listProjectModels.mockResolvedValue([shared({ current })])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(said()).toContain(`Anna · ${words}`))
  })

  it('claims nothing about the open model once somebody put a version of their own on top', async () => {
    listProjectModels.mockResolvedValue([shared({ standing: { answers: { kind: 'by-hand', at: ANNA.at, by: 'Anna' } } })])
    render(<Stand filed={{ ...ANNA, copied: false }} />)
    await waitFor(() => expect(said()).toMatch(/^Uploaded by hand: today, .*Anna$/))
  })

  it.each([
    [{ kind: 'paused', since: new Date().toISOString(), by: 'Ben' } as const, /^Last version: .*Anna · Copying switched off .*, Ben$/],
    [{ kind: 'office-off' } as const, /^Last version: .*Anna · .*office/i],
  ])('never calls a version current that no other one follows (%o)', async (copying, words) => {
    listProjectModels.mockResolvedValue([shared({ standing: { copying }, current: null })])
    render(<Stand filed={ANNA} />)
    expect(screen.queryByTestId('model-stand')).not.toBeInTheDocument()
    await waitFor(() => expect(said()).toMatch(words))
  })

  it('names the newest copy by the time the model standing gives, and calls the drawn one older while the newest is read', async () => {
    listProjectModels.mockResolvedValue([
      shared({ standing: { newest: { at: BEN.at, by: 'Ben' }, answers: { kind: 'earlier', at: ANNA.at, by: 'Anna', newer: 'reading' } }, current: null }),
    ])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(said()).toMatch(/^Older version: .*Anna · reading a new version$/))
  })

  it('names the day of one from another day, and no person who is unknown', async () => {
    render(<Stand filed={{ version: 3, at: '2025-03-04T12:00:00.000Z', by: null, copied: true }} />)
    await waitFor(() => expect(said()).toMatch(/^Current version: 4 Mar 2025, \d[^,]*$/))
  })

  it('says that a newer one is being read, or could not be', () => {
    const { rerender } = render(<Stand filed={ANNA} newerVersion="reading" />)
    expect(said()).toMatch(/^Older version: .*Anna · reading a new version$/)
    rerender(<Stand filed={ANNA} newerVersion="failed" />)
    expect(said()).toMatch(/^Older version: .*Anna · new version could not be read$/)
  })

  it('keeps naming the drawn one while the newer waits, and shows that one at a press', async () => {
    const showNewer = vi.fn()
    const drawn = { filed: ANNA, extractedAt: 't1' }
    const { rerender } = render(<Stand filed={BEN} extractedAt="t2" drawn={drawn} newer="offered" showNewer={showNewer} />)
    expect(said()).toMatch(/^Older version: .*Anna · new version readyShow$/)
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(showNewer).toHaveBeenCalledOnce()

    rerender(<Stand filed={BEN} extractedAt="t2" drawn={drawn} newer="opening" />)
    expect(said()).toMatch(/Anna · loading the new version$/)
    rerender(<Stand filed={BEN} extractedAt="t2" drawn={drawn} newer="refused" />)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    rerender(<Stand filed={BEN} extractedAt="t2" />)
    await waitFor(() => expect(said()).toMatch(/^Current version: .*Ben$/))
  })

  it('says nothing while there is no model to speak of', () => {
    render(<Stand filed={ANNA} modelId={null} />)
    expect(screen.queryByTestId('model-stand')).not.toBeInTheDocument()
  })
})
