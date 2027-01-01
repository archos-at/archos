'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect } from 'react'
import { DocumentSidePanel } from '@/components/ui/document-frame'
import { SidePanelPresence } from '@/components/motion/side-panel-presence'
import { ViewDetailsContent } from './view-details-content'
import type { DocumentViewState } from './use-document-view-state'

export function ViewDetails({ state, detailsLead }: { state: DocumentViewState; detailsLead?: ReactNode }): JSX.Element {
  const { closeDetails, detailsOpen, detailsPanel, file, layout, t } = state
  useEffect(() => {
    const panel = detailsPanel.current
    if (detailsOpen && panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
  }, [detailsOpen, detailsPanel])
  const side = layout.width === 'wide'
  return (
    <SidePanelPresence open={detailsOpen} side={side}>
      <DocumentSidePanel
        panelRef={detailsPanel}
        id={`document-details-${file.id}`}
        side={side}
        label={t('preview.view.details')}
        heading={t('preview.view.details')}
        onClose={closeDetails}
        closeLabel={t('preview.view.closeDetails')}
        testId="document-details"
      >
        <ViewDetailsContent state={state} detailsLead={detailsLead} />
      </DocumentSidePanel>
    </SidePanelPresence>
  )
}
