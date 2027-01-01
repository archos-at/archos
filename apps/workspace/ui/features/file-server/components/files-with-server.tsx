'use client'

import type { ComponentProps, JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { NewerOnServerProvider } from '@/features/documents'
import { ProjectFileWorkspace } from '@/features/documents/project-files'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useLinkedFolders } from '../hooks/use-linked-folders'
import { useNewerOnServer } from '../hooks/use-newer-on-server'
import type { ServerPlace } from '../lib/place'
import { CopyRuns } from './copy-runs'
import { FoundOnServer } from './found-on-server'
import { LinkedFolders } from './linked-folders'
import { OlderCopies } from './older-copies'

export interface FilesWithServerProps extends Omit<ComponentProps<typeof ProjectFileWorkspace>, 'officeServer' | 'beside'> {
  place: ServerPlace
}

/** A project's files, with the folders of the office's server that belong to it above them and searched along with them. */
export function FilesWithServer({ place, ...workspace }: FilesWithServerProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { projectId, projectName } = workspace
  const now = useLinkedFolders(projectId, place)
  const { newer, reachable, settle } = useNewerOnServer(projectId, now.folders)
  return (
    <NewerOnServerProvider newer={newer} linked={now.folders.length > 0}>
    <ProjectFileWorkspace
      {...workspace}
      officeServer={
        <>
          {place.mayKeep && <CopyRuns projectId={projectId} onFiles />}
          <Arrival>{place.mayKeep && reachable && newer.size > 0 && <OlderCopies projectId={projectId} newer={[...newer.values()]} onUpdated={settle} />}</Arrival>
          <LinkedFolders projectId={projectId} projectName={projectName} place={place} now={now} />
        </>
      }
      beside={
        now.folders.length > 0
          ? {
              heading: t('place.own'),
              search: (words) => <FoundOnServer projectId={projectId} words={words} folders={now.folders} mayKeep={place.mayKeep} />,
              whileEmpty: t('place.filedHere'),
            }
          : undefined
      }
    />
    </NewerOnServerProvider>
  )
}
