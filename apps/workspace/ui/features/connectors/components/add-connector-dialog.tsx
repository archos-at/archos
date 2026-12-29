'use client'

import { Activity, useEffect, useRef, useState, type JSX } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import type { ConnectorView, DirectoryEntry } from '@/lib/connectors/wire'
import type { AddConnectorStart, Adding } from '../hooks/use-adding'
import { useStoreSearch } from '../hooks/use-store-search'
import { typedAddress } from '../lib/full-address'
import { AddConnectorForm, type AddingStage } from './add-connector-form'
import { ADDRESS_CARD, cardOf, ConnectorStore, OWN_BUTTON } from './connector-store'

interface Chosen {
  entry: DirectoryEntry | null
  address: string
}

export interface AddConnectorDialogProps {
  adding: Adding
  /** For whom it is follows from the place it is opened in. */
  forOffice: boolean
  /** Those of this place: a service among them opens instead of being added again. */
  connectors: readonly ConnectorView[]
  onAdded: (connector: ConnectorView) => void
  onListChanged: () => void
  onOpenConnector: (id: string) => void
  onCloseAutoFocus: (event: Event) => void
}

export function AddConnectorDialog({
  adding: { isOpen, start, again, close },
  forOffice,
  connectors,
  onAdded,
  onListChanged,
  onOpenConnector,
  onCloseAutoFocus,
}: AddConnectorDialogProps): JSX.Element {
  const [stage, setStage] = useState<AddingStage>('filling')
  const search = useStoreSearch(isOpen && start === 'store')
  const [step, setStep] = useState<AddConnectorStart>(start)
  const [chosen, setChosen] = useState<Chosen | null>(start === 'store' ? null : { entry: null, address: '' })
  const panel = useRef<HTMLDivElement>(null)
  const focused = useRef(step)
  const leftBy = useRef(OWN_BUTTON)

  const openForm = (by: string, entry: DirectoryEntry | null, address = ''): void => {
    leftBy.current = by
    setChosen({ entry, address })
    setStep('form')
  }

  useEffect(() => {
    if (focused.current === step) return
    focused.current = step
    const control = step === 'store' ? leftBy.current : 'input'
    const mayFocus = step === 'store' || !isCoarsePointer()
    const target = mayFocus ? panel.current?.querySelector<HTMLElement>(control) : null
    ;(target ?? panel.current)?.focus({ preventScroll: true })
  }, [step])

  const inStore = step === 'store'
  const searchedAddress = search.address ?? typedAddress(`${search.text.trim()}/`) ?? ''
  return (
    <Dialog open={isOpen} onOpenChange={(next) => stage !== 'leaving' && !next && close()}>
      <DialogContent
        ref={panel}
        aria-busy={stage !== 'filling' || undefined}
        className={start === 'store' ? 'flex h-[min(85dvh,46rem)] flex-col sm:max-w-4xl' : undefined}
        fullScreenOnMobile={start === 'store'}
        onCloseAutoFocus={onCloseAutoFocus}
        data-testid={inStore ? 'connector-store' : 'add-connector'}
      >
        {inStore && (
          <ConnectorStore
            search={search}
            forOffice={forOffice}
            connectors={connectors}
            onPick={(entry) => openForm(cardOf(entry.id), entry)}
            onAddByHand={() => openForm(OWN_BUTTON, null, searchedAddress)}
            onAddAddress={(address) => openForm(cardOf(ADDRESS_CARD), null, address)}
            onOpenConnector={onOpenConnector}
          />
        )}
        {chosen && (
          <Activity mode={inStore ? 'hidden' : 'visible'}>
            <div className={start === 'store' ? 'mx-auto w-full max-w-md' : 'contents'}>
              <AddConnectorForm
                key={chosen.entry?.id ?? chosen.address}
                forOffice={forOffice}
                connectors={connectors}
                again={again}
                onAdded={onAdded}
                onListChanged={onListChanged}
                entry={chosen.entry}
                address={chosen.address}
                onBack={start === 'store' ? () => setStep('store') : null}
                stage={stage}
                onStage={setStage}
              />
            </div>
          </Activity>
        )}
      </DialogContent>
    </Dialog>
  )
}
