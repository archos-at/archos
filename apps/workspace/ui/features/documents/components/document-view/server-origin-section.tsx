'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { FolderTree, Server } from 'lucide-react'
import { toast } from 'sonner'
import { InspectorGroup, InspectorRow, InspectorSection } from '@/components/ui/inspector-group'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { ServerOrigin } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'

async function readServerOrigin(documentId: string, signal: AbortSignal): Promise<ServerOrigin | null> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/status`, { signal })
  if (!response.ok) return null
  return ((await response.json()) as { serverOrigin?: ServerOrigin | null }).serverOrigin ?? null
}

export interface ServerOriginSectionProps {
  documentId: string
  className?: string
  /** For a document that came another way. */
  otherwise?: ReactNode
}

/** Says where on the office's own server a document was taken from. */
export function ServerOriginSection({ documentId, className, otherwise = null }: ServerOriginSectionProps): ReactNode {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [origin, setOrigin] = useState<ServerOrigin | null | undefined>(undefined)

  useEffect(() => {
    const asked = new AbortController()
    setOrigin(undefined)
    readServerOrigin(documentId, asked.signal).then(
      (found) => {
        if (!asked.signal.aborted) setOrigin(found)
      },
      () => {
        if (!asked.signal.aborted) setOrigin(null)
      }
    )
    return () => asked.abort()
  }, [documentId])

  if (origin === undefined) return null
  if (origin === null) return otherwise
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(origin.path)
      toast.success(t('origin.copied'))
    } catch {
      toast.error(t('origin.copyFailed'))
    }
  }
  return (
    <InspectorSection label={t('origin.title')} icon={Server} className={className} data-testid="server-origin">
      <InspectorGroup>
        <InspectorRow label={origin.serverName} icon={FolderTree} stacked>
          <button
            type="button"
            onClick={() => void copy()}
            title={t('origin.copy')}
            className="hover:text-foreground/80 block max-w-full text-left font-normal underline-offset-2 [overflow-wrap:anywhere] hover:underline"
            data-attr="server-origin-copy"
            data-testid="server-origin-path"
          >
            {origin.path}
          </button>
          <span className="text-muted-foreground mt-0.5 block font-normal tabular-nums">
            {t('origin.dates', { modified: formatDate(origin.modified, locale), kept: formatDate(origin.keptAt, locale) })}
          </span>
        </InspectorRow>
      </InspectorGroup>
    </InspectorSection>
  )
}
