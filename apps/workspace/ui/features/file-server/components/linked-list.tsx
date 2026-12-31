'use client'

import { useState, type JSX } from 'react'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { lastStep } from '../lib/address'
import { alsoOpened } from '../lib/matching'
import { LinkedRow } from './matching-row'
import { UnlinkDialog } from './unlink-dialog'

type Link = FileServerView['links'][number]

export function LinkedList({ server, first, query, onChanged }: { server: FileServerView; first: ReadonlySet<string>; query: string; onChanged: () => Promise<void> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [leaving, setLeaving] = useState<Link | null>(null)
  const found = server.links.filter(({ folder, projectName }) => matchesEveryWord([folder, projectName], query)).toSorted((one, other) => Number(first.has(other.folder)) - Number(first.has(one.folder)))
  if (found.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-sm" role="status">
        {t(query.trim() ? 'matching.empty.search' : 'matching.empty.linked')}
      </p>
    )
  }
  return (
    <>
      <ul className="flex flex-col">
        {found.map((link) => (
          <LinkedRow key={JSON.stringify([link.folder, link.projectId])} link={link} opensToo={alsoOpened(link, server.links)} told={server.folders.length > 1} onUnlink={() => setLeaving(link)} />
        ))}
      </ul>
      <WhileOpen value={leaving}>
        {({ projectId, folder }, open) => (
          <UnlinkDialog
            projectId={projectId}
            folder={{ serverId: server.id, folder, name: lastStep(folder) }}
            open={open}
            onClose={() => setLeaving(null)}
            onUnlinked={() => void onChanged()}
          />
        )}
      </WhileOpen>
    </>
  )
}
