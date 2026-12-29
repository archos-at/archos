'use client'

import type { ComponentProps, JSX } from 'react'
import { useState } from 'react'
import { ProjectFileWorkspace } from '@/features/documents/project-files'
import { FilesWithServer, type ServerPlace } from '@/features/file-server'
import { InboundMailAddressDialog } from '@/features/inbound-mail/components/inbound-mail-address'

export interface ProjectFilesClientProps extends Omit<ComponentProps<typeof ProjectFileWorkspace>, 'inboundMail' | 'officeServer' | 'beside'> {
  inboundMailEnabled: boolean
  serverPlace?: ServerPlace | null
}

export function ProjectFilesClient({ inboundMailEnabled, serverPlace, ...rest }: ProjectFilesClientProps): JSX.Element {
  const { projectId, projectName } = rest
  const [addressOpen, setAddressOpen] = useState(false)
  const workspace = { ...rest, inboundMail: inboundMailEnabled ? { openAddress: () => setAddressOpen(true) } : undefined }

  return (
    <>
      {serverPlace ? <FilesWithServer {...workspace} place={serverPlace} /> : <ProjectFileWorkspace {...workspace} />}
      {inboundMailEnabled && (
        <InboundMailAddressDialog projectId={projectId} projectName={projectName} open={addressOpen} onOpenChange={setAddressOpen} />
      )}
    </>
  )
}
