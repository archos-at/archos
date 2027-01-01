'use client'

import type { JSX, MouseEvent } from 'react'
import { History } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatDate } from '@/lib/format'
import { openServerFile } from '@/shared/navigation/server-file-link'
import { serverHref } from '@/shared/navigation/server-href'
import { isPlainClick } from '@/shared/utils/plain-click'
import type { DocumentViewState } from './use-document-view-state'

/** Says over the open document that the office's own server has something newer, so that nobody works from the old one unknowingly. */
export function ServerNewerLine({ state }: { state: DocumentViewState }): JSX.Element {
  const found = newerThan(state)
  return <Arrival key={state.file.id} className="shrink-0">{found && <NewerLine state={state} found={found} />}</Arrival>
}

interface Found {
  path: string
  modified: string | null | undefined
  /** It lies under another name or in another place, so it may be something else. */
  perhaps: boolean
}

function newerThan({ serverOrigin, file }: DocumentViewState): Found | null {
  const { origin, standing } = serverOrigin ?? {}
  if (!serverOrigin || file.revision?.supersededBy) return null
  const [alike] = serverOrigin.alike ?? []
  const likely = standing?.likely ?? (alike && { ...alike, newer: alike.newer || alike.perhapsNewer === true })
  if (standing?.state === 'newer' && origin?.at) return { path: origin.at, modified: standing.modified, perhaps: Boolean(likely) }
  return likely?.newer ? { path: likely.path, modified: likely.modified, perhaps: true } : null
}

function NewerLine({ state, found }: { state: DocumentViewState; found: Found }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { serverOrigin, canManage, projectId } = state
  const { perhaps } = found
  if (!serverOrigin) return null
  const name = found.path.slice(found.path.lastIndexOf('/') + 1)
  const look = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (isPlainClick(event) && openServerFile(event.currentTarget.getAttribute('href') ?? '')) event.preventDefault()
  }
  return (
    <div role="status" className="bg-info-subtle mx-3 mb-2.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border px-3 py-2 text-sm phone:py-0.5 phone:pr-1" data-testid="server-newer-line">
      <span className="flex min-w-0 flex-1 basis-56 items-start phone:basis-0 gap-2">
        <History className="text-muted-foreground mt-[3px] size-3.5 shrink-0 phone:hidden" aria-hidden />
        <span className="hidden phone:inline">{t(perhaps ? 'origin.linePerhaps' : 'origin.lineShort')}</span>
        <span className="min-w-0 text-pretty tabular-nums [overflow-wrap:anywhere] phone:hidden">
          {t(perhaps ? 'origin.lineNamed' : 'origin.line', { name, modified: found.modified ? formatDate(found.modified, locale) : '' })}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {projectId && (
          <Button asChild size="sm" variant="ghost" data-attr="server-newer-look">
            <a href={serverHref(projectId, found.path)} onClick={look} aria-label={t('origin.lookNamed', { name })} data-testid="server-newer-look">
              {t('origin.look')}
            </a>
          </Button>
        )}
        {canManage && (
          <BusyButton type="button" size="sm" className="phone:hidden" variant="secondary" busy={serverOrigin.taking} busyLabel={t('origin.taking')} aria-label={t(perhaps ? 'origin.takeLikely' : 'origin.take')} onClick={() => void serverOrigin.take(found.path)} data-attr="server-newer-take" data-testid="server-newer-take">
            {t(perhaps ? 'origin.takeWord' : 'origin.take')}
          </BusyButton>
        )}
      </span>
    </div>
  )
}
