'use client'

import type { ComponentProps, JSX } from 'react'
import { useState } from 'react'
import { ProjectFileWorkspace } from '@/features/documents/components/project-file-workspace'
import { LinkedFolders, type ServerPlace } from '@/features/file-server'
import { InboundMailAddressDialog } from '@/features/inbound-mail/components/inbound-mail-address'

export interface ProjectFilesClientProps extends Omit<ComponentProps<typeof ProjectFileWorkspace>, 'inboundMail' | 'officeServer'> {
  inboundMailEnabled: boolean
  serverPlace?: ServerPlace | null
}

export function ProjectFilesClient({ inboundMailEnabled, serverPlace, ...workspace }: ProjectFilesClientProps): JSX.Element {
  const { projectId, projectName } = workspace
  const [addressOpen, setAddressOpen] = useState(false)

  return (
    <>
      <ProjectFileWorkspace
        {...workspace}
        officeServer={serverPlace ? <LinkedFolders projectId={projectId} projectName={projectName} place={serverPlace} /> : undefined}
        inboundMail={inboundMailEnabled ? { openAddress: () => setAddressOpen(true) } : undefined}
      />
      {inboundMailEnabled && (
        <InboundMailAddressDialog projectId={projectId} projectName={projectName} open={addressOpen} onOpenChange={setAddressOpen} />
      )}
    </>
  )
}
