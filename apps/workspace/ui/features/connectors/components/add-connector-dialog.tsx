'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import type { ConnectorView, DirectoryEntry } from '@/lib/connectors/wire'
import type { Adding } from '../hooks/use-adding'
import { useStoreSearch } from '../hooks/use-store-search'
import { AddConnectorForm } from './add-connector-form'
import { ADDRESS_CARD, cardOf, ConnectorStore, OWN_BUTTON } from './connector-store'

type Step = { at: 'store' } | { at: 'form'; entry: DirectoryEntry | null; address: string }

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
  const [busy, setBusy] = useState(false)
  const search = useStoreSearch(isOpen && start === 'store')
  const [step, setStep] = useState<Step>(start === 'store' ? { at: 'store' } : { at: 'form', entry: null, address: '' })
  const panel = useRef<HTMLDivElement>(null)
  const focused = useRef(step.at)
  const leftBy = useRef(OWN_BUTTON)

  const openForm = (by: string, entry: DirectoryEntry | null, address = ''): void => {
    leftBy.current = by
    setStep({ at: 'form', entry, address })
  }

  useEffect(() => {
    if (focused.current === step.at) return
    focused.current = step.at
    const control = step.at === 'store' ? leftBy.current : 'input'
    const mayFocus = step.at === 'store' || !isCoarsePointer()
    const target = mayFocus ? panel.current?.querySelector<HTMLElement>(control) : null
    ;(target ?? panel.current)?.focus({ preventScroll: true })
  }, [step.at])

  const inStore = step.at === 'store'
  return (
    <Dialog open={isOpen} onOpenChange={(next) => !busy && !next && close()}>
      <DialogContent
        ref={panel}
        aria-busy={busy || undefined}
        className={inStore ? 'flex h-[min(85dvh,46rem)] flex-col sm:max-w-4xl' : undefined}
        fullScreenOnMobile={start === 'store'}
        onCloseAutoFocus={onCloseAutoFocus}
        data-testid={inStore ? 'connector-store' : 'add-connector'}
      >
        {inStore ? (
          <ConnectorStore
            search={search}
            forOffice={forOffice}
            connectors={connectors}
            onPick={(entry) => openForm(cardOf(entry.id), entry)}
            onAddByHand={() => openForm(OWN_BUTTON, null)}
            onAddAddress={(address) => openForm(cardOf(ADDRESS_CARD), null, address)}
            onOpenConnector={onOpenConnector}
          />
        ) : (
          <AddConnectorForm
            forOffice={forOffice}
            again={again}
            onAdded={onAdded}
            onListChanged={onListChanged}
            entry={step.entry}
            address={step.address}
            onBack={start === 'store' ? () => setStep({ at: 'store' }) : null}
            busy={busy}
            onBusy={setBusy}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
