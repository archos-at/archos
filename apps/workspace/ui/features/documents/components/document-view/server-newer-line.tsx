'use client'

import type { JSX } from 'react'
import { History } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatDate } from '@/lib/format'
import type { DocumentViewState } from './use-document-view-state'

/** Says over the open document that the office's own server has something newer, so that nobody works from the old one unknowingly. */
export function ServerNewerLine({ state }: { state: DocumentViewState }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { serverOrigin, file, canManage } = state
  const { origin, standing } = serverOrigin ?? {}
  if (!serverOrigin || !standing || file.revision?.supersededBy) return null
  const { likely } = standing
  const found = standing.state === 'newer' && origin?.at ? { path: origin.at, modified: standing.modified } : likely?.newer ? likely : null
  if (!found) return null
  const name = found.path.slice(found.path.lastIndexOf('/') + 1)
  return (
    <div role="status" className="bg-info-subtle mx-3 mb-2.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border px-3 py-2 text-sm" data-testid="server-newer-line">
      <span className="flex min-w-0 flex-1 basis-56 items-start gap-2">
        <History className="text-muted-foreground mt-[3px] size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 text-pretty tabular-nums [overflow-wrap:anywhere]">
          {t(likely ? 'origin.lineNamed' : 'origin.line', { name, modified: found.modified ? formatDate(found.modified, locale) : '' })}
        </span>
      </span>
      {canManage && (
        <BusyButton type="button" size="sm" variant="secondary" busy={serverOrigin.taking} busyLabel={t('origin.taking')} onClick={() => void serverOrigin.take(found.path)} data-attr="server-newer-take" data-testid="server-newer-take">
          {t(likely ? 'origin.takeLikely' : 'origin.take')}
        </BusyButton>
      )}
    </div>
  )
}
