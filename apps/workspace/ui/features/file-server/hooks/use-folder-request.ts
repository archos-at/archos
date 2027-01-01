'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { askForServerFolder } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderRequest } from '@/lib/file-server/wire'

export interface FolderAsk extends FolderRequest {
  asking: boolean
  ask: () => Promise<void>
}

/** Asks the administrators of a project for its folder on the office's server, and says why when nobody could be asked. */
export function useFolderRequest(projectId: string, initial: FolderRequest): FolderAsk {
  const t = useTranslations(fileServerCopy)
  const [request, setRequest] = useState(initial)
  const [asking, setAsking] = useState(false)
  const ask = async (): Promise<void> => {
    setAsking(true)
    try {
      setRequest(await askForServerFolder(projectId))
    } catch (error) {
      toast.error(t(error instanceof ApiRequestError && error.reason === 'nobody_to_ask' ? 'place.nobodyToAsk' : 'place.askFailed'))
    } finally {
      setAsking(false)
    }
  }
  return { ...request, asking, ask }
}
