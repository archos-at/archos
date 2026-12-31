'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { askServerOrigin, fileIntoProject } from '@/adapters/api/file-server-client'
import { useOfficeServerReach } from '@/components/shell/office-server-reach'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { OriginNow, ServerOrigin } from '@/lib/file-server/wire'
import type { RevisionRef } from '@/lib/documents/revision-links'
import { noteFollowed } from '../stores/followed-documents'
import { documentFilesHref } from '../lib/document-question'

export interface ServerOriginNow extends OriginNow {
  /** The person can look into a folder of the server through the project. */
  linked: boolean
  taking: boolean
  /** Files this file of the server as the next version of the document. */
  take: (path: string) => Promise<void>
}

const TOLD_MS = 10_000

interface Known {
  serverOrigin?: ServerOrigin | null
  serverLinked?: boolean
}

async function readKnown(documentId: string, signal: AbortSignal): Promise<Known> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/status`, { signal })
  return response.ok ? ((await response.json()) as Known) : {}
}

type Seen = OriginNow & { documentId: string; linked: boolean }

/** Where a document lies on the office's server and how it stands to it: at once what is known, then what the server says. Undefined until known, null where there is nothing to say. */
export function useServerOrigin(ofProject: string | undefined, { id: documentId, filename }: RevisionRef, onTaken: () => void): ServerOriginNow | null | undefined {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const projectId = useOfficeServerReach() ? ofProject : undefined
  const [seen, setSeen] = useState<Seen | undefined>(undefined)
  const [taking, setTaking] = useState(false)
  const [taken, setTaken] = useState(0)

  const now = seen?.documentId === documentId ? seen : undefined

  useEffect(() => {
    if (!projectId) return
    const asked = new AbortController()
    const { signal } = asked
    readKnown(documentId, signal)
      .then(async ({ serverOrigin = null, serverLinked = false }) => {
        if (signal.aborted) return
        setSeen({ documentId, origin: serverOrigin, standing: null, linked: serverLinked })
        if (!serverLinked) return
        const answer = await askServerOrigin(documentId, signal)
        if (!signal.aborted) setSeen({ documentId, ...answer, linked: true })
      })
      .catch(() => {
        if (!signal.aborted) setSeen((before) => (before?.documentId === documentId ? { ...before, standing: null } : { documentId, origin: null, standing: null, linked: false }))
      })
    return () => asked.abort()
  }, [projectId, documentId, taken])

  if (!projectId) return null
  if (!now) return undefined
  if (!now.origin && !now.linked) return null
  const take = async (path: string): Promise<void> => {
    setTaking(true)
    try {
      const { files } = await fileIntoProject(projectId, { paths: [path], documentId })
      if (files.some(({ status }) => status === 'failed')) throw new Error('not filed')
      setSeen((before) => before?.documentId === documentId ? { ...before, standing: null } : before)
      setTaken((times) => times + 1)
      const [{ documentId: filedAs, name }] = files
      const isDocumentOfItsOwn = Boolean(filedAs) && filedAs !== documentId
      toast.success(isDocumentOfItsOwn ? t('origin.filedNext', { name }) : t('place.keptNewer', { count: 1, name }), { duration: TOLD_MS })
      onTaken()
      if (!filedAs || !isDocumentOfItsOwn) return
      if (files[0].status === 'new_version') noteFollowed({ id: documentId, filename }, { id: filedAs, filename: name })
      router.push(documentFilesHref(projectId, filedAs))
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      setTaking(false)
    }
  }
  return { ...now, taking, take }
}
