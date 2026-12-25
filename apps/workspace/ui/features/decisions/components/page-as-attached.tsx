'use client'

import { useEffect, useState, type JSX } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { STANDS_STILL } from './decision-window'

/** A page in the words it had when somebody attached it. */
export function PageAsAttached({ open, name, url, onClose }: { open: boolean; name: string; url: string; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then((answer) => (answer.ok ? answer.text() : Promise.reject(new Error(String(answer.status)))))
      .then(setText)
      .catch(() => !controller.signal.aborted && setFailed(true))
    return () => controller.abort()
  }, [url])
  return (
    <Dialog open={open} onOpenChange={(stays) => !stays && onClose()}>
      <DialogContent fullScreenOnMobile className={cn('sm:max-w-2xl', STANDS_STILL)} data-testid="decision-page-as-attached">
        <DialogTitle className="pr-10 text-xl">{name}</DialogTitle>
        <DialogDescription>{t('attach.asAttachedNote')}</DialogDescription>
        {failed && <p className="text-sm">{t('attach.versionFailed')}</p>}
        {text === null && !failed && (
          <div className="flex justify-center py-6" role="status" aria-label={t('loading')}>
            <Spinner size="sm" />
          </div>
        )}
        {text !== null && (text.trim() ? <MarkdownRenderer content={text} /> : <p className="text-sm">{t('attach.wasEmpty')}</p>)}
      </DialogContent>
    </Dialog>
  )
}
