import type { JSX, ReactNode } from 'react'
import { Server, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SuggestionPanel } from '@/components/ui/suggestion-panel'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'

export function OfferPanel({ text, onDismiss, children }: { text: string; onDismiss: () => void; children: ReactNode }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <SuggestionPanel className="animate-in fade-in-0 duration-snap ease-out motion-reduce:animate-none" data-testid="server-folder-offer">
      <div className="flex min-w-0 items-center gap-2 pl-2">
        <Server className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <p className="min-w-0 flex-1 basis-60 text-pretty [overflow-wrap:anywhere]" role="status">{text}</p>
          <div className="flex shrink-0 items-center gap-3">{children}</div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground size-7 shrink-0"
          onClick={onDismiss}
          aria-label={t('place.dismissOffer')}
          title={t('place.dismissOffer')}
          data-attr="server-folder-offer-dismiss"
          data-testid="server-folder-offer-dismiss"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>
    </SuggestionPanel>
  )
}
