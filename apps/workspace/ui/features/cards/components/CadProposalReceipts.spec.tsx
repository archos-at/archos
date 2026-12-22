import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { change, fakeCadClient, PROJECT_ID, SCENES } from '@/app/dev/_fixtures/cad'
import { CadClientProvider } from '@/features/cad'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import type { CadChangeView } from '@/lib/cad/wire'
import type { ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { ProposalTransportProvider, type ProposalTransport } from '../hooks/proposal-transport'
import { OperationProposalReceipt } from './operation-receipts'

const proposal = (status: ProposedChangeStatus, changeId: string): ProposedChangeView =>
  ({
    id: `proposal-${changeId}`,
    kind: 'operation',
    projectId: PROJECT_ID,
    status,
    canDecide: status === 'proposed',
    payload: {
      operation: 'cad-change-apply',
      input: { params: { id: PROJECT_ID, changeId } },
      summary: '',
    },
    results: null,
    decidedAt: null,
    decidedByName: null,
  }) as unknown as ProposedChangeView

function draw(held: CadChangeView, decided: ProposedChangeStatus) {
  const apply = vi.fn<ProposalTransport['apply']>(() =>
    Promise.resolve({ proposal: proposal('applied', held.id) })
  )
  const transport: ProposalTransport = {
    live: false,
    get: () => Promise.resolve({ proposal: proposal(decided, held.id) }),
    apply,
    dismiss: () => Promise.resolve({ proposal: proposal('dismissed', held.id) }),
  }
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de" fixedLocale>
        <CadClientProvider value={fakeCadClient(SCENES.linked, [held])}>
          <ProposalTransportProvider value={transport}>
            <OperationProposalReceipt
              proposalId={`proposal-${held.id}`}
              title={held.title}
              operation="cad-change-apply"
              input={{ params: { id: PROJECT_ID, changeId: held.id } }}
            />
          </ProposalTransportProvider>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
  return apply
}

const acceptButton = () => screen.queryByRole('button', { name: /In Archicad übernehmen/ })

afterEach(cleanup)

describe('a proposed change to the open model', () => {
  it('shows before and after, and applies only when the person accepts', async () => {
    const apply = draw(change('previewed'), 'proposed')
    expect(await screen.findByTestId('cad-change-groups')).toBeTruthy()
    expect(apply).not.toHaveBeenCalled()
    await waitFor(() => expect(acceptButton()).toBeTruthy())
    fireEvent.click(acceptButton() as HTMLElement)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })

  it('names the undo step once the model confirmed the change', async () => {
    draw(change('applied'), 'applied')
    expect(await screen.findByText(/In Archicad rückgängig unter Bearbeiten/)).toBeTruthy()
    expect(acceptButton()).toBeNull()
  })

  it('claims neither success nor failure, and offers no retry, when the outcome is unknown', async () => {
    draw(change('unknown'), 'applied')
    expect(await screen.findByText('Unklar, ob die Änderung übernommen wurde')).toBeTruthy()
    expect(screen.queryByText('In Archicad übernommen')).toBeNull()
    expect(acceptButton()).toBeNull()
  })

  it('says nothing was changed when the change never reached the model', async () => {
    draw(change('previewed'), 'failed')
    expect(await screen.findByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    expect(acceptButton()).toBeNull()
  })
})
