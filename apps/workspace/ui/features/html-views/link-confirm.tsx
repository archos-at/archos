'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'

export function linkHost(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'mailto:' ? parsed.pathname : parsed.host
  } catch {
    return url
  }
}

export function LinkConfirm({ url, onClose }: { url: string; onClose: () => void }) {
  const t = useTranslations(commonCopy)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="html-view-link-confirm">
        <DialogHeader>
          <DialogTitle>{t('htmlView.linkTitle')}</DialogTitle>
          <DialogDescription>{t('htmlView.linkDescription', { host: linkHost(url) })}</DialogDescription>
        </DialogHeader>
        <p className="text-muted-foreground font-mono text-xs break-all">{url}</p>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} data-testid="html-view-link-cancel">
            {t('actions.cancel')}
          </Button>
          <Button
            data-testid="html-view-link-open"
            onClick={() => {
              window.open(url, '_blank', 'noopener,noreferrer')
              onClose()
            }}
          >
            {t('htmlView.linkOpen')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
