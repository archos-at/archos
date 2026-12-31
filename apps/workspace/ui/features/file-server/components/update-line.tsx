import { type JSX } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { ServerUpdate } from '@/lib/file-server/wire'

const hintFor = ({ state, problem, host }: ServerUpdate) => {
  if (state !== 'stuck') return null
  if (problem === 'update_untrusted') return 'update.changedOnTheWay' as const
  return host ? ('update.notReached' as const) : ('update.notStarted' as const)
}

export function UpdateLine({ update, onDownload }: { update: ServerUpdate | null; onDownload: (() => void) | null }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  if (!update || update.state === 'current') return null
  const { state, version, host } = update
  const hint = hintFor(update)
  return (
    <div className="flex flex-col items-start gap-1.5" data-testid="file-server-update" data-state={state}>
      <p className="text-meta flex items-start gap-1.5 text-pretty">
        {state === 'stuck' && <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />}
        <span>
          {t(`update.${state}`, { version })} {hint && t(hint, { host: host ?? '' })}
        </span>
      </p>
      {state === 'by_hand' && onDownload && (
        <Button type="button" variant="secondary" size="sm" onClick={onDownload} data-attr="file-server-update-download" data-testid="file-server-update-download">
          {t('update.download')}
        </Button>
      )}
    </div>
  )
}
