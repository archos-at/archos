'use client'

import type { ComponentProps, JSX } from 'react'
import { useState } from 'react'
import { ProjectFileWorkspace } from '@/features/documents/components/project-file-workspace'
import { InboundMailAddressDialog } from '@/features/inbound-mail/components/inbound-mail-address'

export interface ProjectFilesClientProps extends Omit<ComponentProps<typeof ProjectFileWorkspace>, 'inboundMail'> {
  inboundMailEnabled: boolean
}

export function ProjectFilesClient({ inboundMailEnabled, ...workspace }: ProjectFilesClientProps): JSX.Element {
  const { projectId, projectName } = workspace
  const [addressOpen, setAddressOpen] = useState(false)

  return (
    <>
      <ProjectFileWorkspace
        {...workspace}
        inboundMail={inboundMailEnabled ? { openAddress: () => setAddressOpen(true) } : undefined}
      />
      {inboundMailEnabled && (
        <InboundMailAddressDialog projectId={projectId} projectName={projectName} open={addressOpen} onOpenChange={setAddressOpen} />
      )}
    </>
  )
}
