import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { bimCopy } from '@/i18n/namespaces/bim'
import { useTranslations } from '@/i18n'
import type { FiledState } from '@/lib/bim/types'
import type { BimModelHeaderView } from '../lib/model-header'
import { render } from '@/test-utils'

const listProjectModels = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/model-states-client', () => ({ listProjectModels }))

import { ModelStand } from './model-stand'
import { model } from './model-view.fixtures'
import type { ModelViewController } from './use-model-view-controller'

const ANNA: FiledState = { version: 1, at: new Date().toISOString(), by: 'Anna' }
const BEN: FiledState = { version: 2, at: new Date().toISOString(), by: 'Ben' }

function Stand({ drawn = null, modelId = 'm-1', ...over }: { drawn?: string | null; modelId?: string | null } & Partial<BimModelHeaderView>) {
  const t = useTranslations(bimCopy)
  return <ModelStand model={{ t, locale: 'en', model: model(over), projectId: 'p-1', modelId, drawnReadAt: drawn } as unknown as ModelViewController} />
}
const shared = (over: Partial<CadSharedModelView>): CadSharedModelView => ({
  id: 'shared-1',
  name: 'House',
  documentId: model().documentId,
  sharing: 'on',
  newest: { at: ANNA.at, by: 'Anna', message: null },
  switchedOff: null,
  current: true,
  fileShowsNewest: true,
  ...over,
})
const said = () => screen.getByTestId('model-stand').textContent

beforeEach(() => listProjectModels.mockReset().mockResolvedValue([]))

describe('from when the drawn model is', () => {
  it('says the time and the person, and claims nothing for a file put there by hand', async () => {
    listProjectModels.mockResolvedValue([shared({ documentId: 'another-file' })])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(listProjectModels).toHaveBeenCalled())
    expect(said()).toMatch(/^As of \d.*, Anna$/)
  })

  it.each([
    [true, 'same as open in Archicad now'],
    [false, 'changed in Archicad since'],
    [null, 'newest copy from Archicad'],
  ])('says how a copy stands to what its reader has open (%s)', async (current, words) => {
    listProjectModels.mockResolvedValue([shared({ current })])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(said()).toContain(`Anna · ${words}`))
  })

  it('claims nothing once somebody put a version of their own over the copy', async () => {
    listProjectModels.mockResolvedValue([shared({ fileShowsNewest: false })])
    render(<Stand filed={ANNA} />)
    await waitFor(() => expect(listProjectModels).toHaveBeenCalled())
    expect(said()).toMatch(/Anna$/)
  })

  it('names the day of an older state, and no person who is unknown', () => {
    render(<Stand filed={{ version: 3, at: '2025-03-04T12:00:00.000Z', by: null }} />)
    expect(said()).toMatch(/^As of 4 Mar 2025, \d/)
  })

  it('says that a newer state is being read, or could not be', () => {
    const { rerender } = render(<Stand filed={ANNA} newerVersion="reading" />)
    expect(said()).toMatch(/Anna · reading a newer state$/)
    rerender(<Stand filed={ANNA} newerVersion="failed" />)
    expect(said()).toMatch(/Anna · newer state could not be read$/)
  })

  it('names the newer state only once the stage draws it', () => {
    const { rerender } = render(<Stand filed={ANNA} extractedAt="t1" drawn="t1" />)
    rerender(<Stand filed={BEN} extractedAt="t2" drawn="t1" />)
    expect(said()).toMatch(/Anna · reading a newer state$/)
    rerender(<Stand filed={BEN} extractedAt="t2" drawn="t2" />)
    expect(said()).toMatch(/Ben$/)
  })

  it('says nothing while there is no model to speak of', () => {
    render(<Stand filed={ANNA} modelId={null} />)
    expect(screen.queryByTestId('model-stand')).not.toBeInTheDocument()
  })
})
