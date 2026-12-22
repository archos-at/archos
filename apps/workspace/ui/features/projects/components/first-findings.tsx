'use client'

import { useEffect, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { FirstFindings as Findings } from '@/lib/projects/first-findings-types'

const REFRESH_WHILE_READING_MS = 8000
let refreshedAt = 0

/** Mounted once per layout, desktop and phone; one of them asks. */
function useRefreshWhile(reading: boolean): void {
  const router = useRouter()
  useEffect(() => {
    if (!reading) return
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - refreshedAt < REFRESH_WHILE_READING_MS / 2) return
      refreshedAt = Date.now()
      router.refresh()
    }, REFRESH_WHILE_READING_MS)
    return () => clearInterval(timer)
  }, [reading, router])
}

export function FirstFindings({ findings, starters }: { findings: Findings; starters?: ReactNode }): JSX.Element {
  const t = useTranslations(chatCopy, 'firstFindings')
  const { projectId, documents } = findings
  useRefreshWhile(documents.some((document) => document.reading))
  return (
    <div className="flex w-full flex-col gap-5" data-testid="first-findings">
      {starters}
      <section aria-label={t('documents')}>
        <h2 className="text-foreground flex h-8 items-center text-[13px] font-medium">{t('documents')}</h2>
        <ul>
          {documents.map(({ id, name, finding, reading }) => (
            <li key={id}>
              <Link
                href={documentFilesHref(projectId, id)}
                className="hover:bg-hover focus-visible:ring-ring/60 -mx-2 flex min-h-11 min-w-0 flex-col justify-center rounded-control px-2 py-1 transition-colors duration-quick ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2"
                data-testid="first-finding"
              >
                <span className="text-foreground truncate text-[13px]" title={name}>{name}</span>
                {(reading || finding) && (
                  <span className="text-muted-foreground line-clamp-2 text-xs md:line-clamp-1" title={finding ?? undefined}>
                    {reading ? t('reading') : finding}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
