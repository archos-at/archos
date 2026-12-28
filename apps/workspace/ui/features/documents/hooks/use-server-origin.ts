'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { findServerFile, keepServerFiles } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { ServerOrigin } from '@/lib/file-server/wire'

export interface ServerOriginNow {
  origin: ServerOrigin
  /** How the server's file stands to the document's; null while that is not known, as when the server is away. */
  onServer: { newer: boolean; modified: string | null } | null
  taking: boolean
  /** Files the server's newer state as the next revision of the document. */
  take: () => Promise<void>
}

async function readServerOrigin(documentId: string, signal: AbortSignal): Promise<ServerOrigin | null> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/status`, { signal })
  if (!response.ok) return null
  return ((await response.json()) as { serverOrigin?: ServerOrigin | null }).serverOrigin ?? null
}

async function askServer(projectId: string, documentId: string, { at }: ServerOrigin, signal: AbortSignal): Promise<ServerOriginNow['onServer']> {
  const entry = at === null ? null : await findServerFile(projectId, at, signal)
  return entry?.in_project?.document_id === documentId ? { newer: entry.in_project.newer, modified: entry.modified ?? null } : null
}

/** Where on the office's server a document came from, and what lies there now. Undefined until known, null for a document that came another way. */
export function useServerOrigin(projectId: string | undefined, documentId: string, onTaken: () => void): ServerOriginNow | null | undefined {
  const t = useTranslations(fileServerCopy)
  const [origin, setOrigin] = useState<ServerOrigin | null | undefined>(undefined)
  const [onServer, setOnServer] = useState<ServerOriginNow['onServer']>(null)
  const [taking, setTaking] = useState(false)
  const [taken, setTaken] = useState(0)

  useEffect(() => {
    if (!projectId) return
    const asked = new AbortController()
    const still = (): boolean => !asked.signal.aborted
    readServerOrigin(documentId, asked.signal)
      .catch(() => null)
      .then((found) => {
        if (!still()) return
        setOrigin(found)
        if (!found) return
        askServer(projectId, documentId, found, asked.signal).then(
          (now) => still() && setOnServer(now),
          () => still() && setOnServer(null)
        )
      })
    return () => asked.abort()
  }, [projectId, documentId, taken])

  if (!projectId) return null
  if (!origin) return origin
  const take = async (): Promise<void> => {
    if (!origin.at) return
    setTaking(true)
    try {
      const { files } = await keepServerFiles(projectId, { paths: [origin.at] })
      if (files.some(({ status }) => status === 'failed')) throw new Error('not filed')
      setOnServer({ newer: false, modified: onServer?.modified ?? null })
      setTaken((times) => times + 1)
      toast.success(t('place.keptNewer', { count: 1, name: files[0].name }))
      onTaken()
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      setTaking(false)
    }
  }
  return { origin, onServer, taking, take }
}
