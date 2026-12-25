'use client'

import { useEffect, useRef, useState } from 'react'
import { useOnline } from '@/hooks/use-online'
import type { CitedSource } from '@/lib/pages/cited-sources-wire'
import type { NumberedCitation } from '../lib/citation-numbers'
import { pageClient } from '../lib/page-client'
import { sendPersistently } from '../lib/send-persistently'

type Answered = ReadonlyMap<string, CitedSource>

const NONE: Answered = new Map()

/** What the server knows of the sources a page cites: asked for once, and again when a save brought a citation it has not answered for or the connection is back. */
export function useCitedSources(documentId: string, contentHash: string, cited: readonly NumberedCitation[]): Answered {
  const [answered, setAnswered] = useState(NONE)
  const isMissingOne = useRef(false)
  const online = useOnline()
  useEffect(() => {
    isMissingOne.current = cited.some(({ key }) => !answered.has(key))
  })
  useEffect(() => {
    if (!isMissingOne.current) return
    const leaving = new AbortController()
    sendPersistently(() => pageClient.sources(documentId, leaving.signal)).then(
      ({ sources }) => {
        if (!leaving.signal.aborted) setAnswered((held) => new Map([...held, ...sources.map((source) => [source.key, source] as const)]))
      },
      () => undefined
    )
    return () => leaving.abort()
  }, [documentId, contentHash, online])
  return answered
}
