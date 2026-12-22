import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { bimCopy } from '@/i18n/namespaces/bim'
import { useTranslations } from '@/i18n'
import type { FiledState } from '@/lib/bim/types'
import type { BimModelHeaderView } from '../lib/model-header'
import { render } from '@/test-utils'
import { ModelStand } from './model-stand'
import { model } from './model-view.fixtures'
import type { ModelViewController } from './use-model-view-controller'

const ANNA: FiledState = { version: 1, at: new Date().toISOString(), by: 'Anna' }
const BEN: FiledState = { version: 2, at: new Date().toISOString(), by: 'Ben' }

function Stand({ drawn = null, modelId = 'm-1', ...over }: { drawn?: string | null; modelId?: string | null } & Partial<BimModelHeaderView>) {
  const t = useTranslations(bimCopy)
  return <ModelStand model={{ t, locale: 'en', model: model(over), modelId, drawnReadAt: drawn } as unknown as ModelViewController} />
}
const said = () => screen.getByTestId('model-stand').textContent

describe('from when the drawn model is', () => {
  it('says the time, the person and that it is current', () => {
    render(<Stand filed={ANNA} />)
    expect(said()).toMatch(/^As of \d.*, Anna · current$/)
  })

  it('names the day of an older state, and no person who is unknown', () => {
    render(<Stand filed={{ version: 3, at: '2025-03-04T12:00:00.000Z', by: null }} />)
    expect(said()).toBe('As of 4 Mar 2025 · current')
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
    expect(said()).toMatch(/Ben · current$/)
  })

  it('says nothing while there is no model to speak of', () => {
    render(<Stand filed={ANNA} modelId={null} />)
    expect(screen.queryByTestId('model-stand')).not.toBeInTheDocument()
  })
})
