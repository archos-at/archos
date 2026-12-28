'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { unlinkServerFolder } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { lastStep } from '../lib/address'
import { LinkedRow } from './matching-row'

type Link = FileServerView['links'][number]
const keyOf = ({ folder, projectId }: Link): string => JSON.stringify([folder, projectId])

export function LinkedList({ server, query, onChanged }: { server: FileServerView; query: string; onChanged: () => Promise<void> }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [busy, setBusy] = useState<string | null>(null)
  const unlink = async (link: Link): Promise<void> => {
    const names = { folder: lastStep(link.folder), project: link.projectName }
    setBusy(keyOf(link))
    try {
      await unlinkServerFolder(link.projectId, { serverId: server.id, folder: link.folder })
      await onChanged()
      toast.success(t('matching.unlinked', names))
    } catch {
      toast.error(t('matching.unlinkFailed'))
    } finally {
      setBusy(null)
    }
  }
  const found = server.links.filter(({ folder, projectName }) => matchesEveryWord([folder, projectName], query))
  if (found.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-sm" role="status">
        {t(query.trim() ? 'matching.empty.search' : 'matching.empty.linked')}
      </p>
    )
  }
  return (
    <ul className="flex flex-col">
      {found.map((link) => (
        <LinkedRow key={keyOf(link)} link={link} busy={busy === keyOf(link)} onUnlink={() => void unlink(link)} />
      ))}
    </ul>
  )
}
