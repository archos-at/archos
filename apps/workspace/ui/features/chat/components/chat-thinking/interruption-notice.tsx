import { AlertTriangle } from 'lucide-react'
import { AnimatePresence, motion, type motionQuick, type motionQuickExit } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'

interface InterruptionNoticeProps {
  recovering: boolean
  restarted: boolean
  onContinue?: () => void
  enter: typeof motionQuick
  leave: typeof motionQuickExit
}

export function InterruptionNotice({ recovering, restarted, onContinue, enter, leave }: InterruptionNoticeProps) {
  const t = useTranslations(chatCopy)
  return (
    <div className="relative border-t border-border px-4 pb-3 pt-2.5">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={recovering ? 'recovering' : 'interrupted'}
          className="flex flex-wrap items-start gap-2"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: enter }}
          exit={{ opacity: 0, transition: leave }}
        >
          {recovering ? (
            <Spinner size="xs" className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 basis-48 text-xs leading-relaxed text-muted-foreground" role="status">
            {t(
              recovering
                ? 'thinking.recoveringNotice'
                : restarted
                  ? 'thinking.restartedNotice'
                  : 'thinking.interruptedNotice'
            )}
          </span>
          {onContinue && !recovering && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="ml-auto shrink-0"
              data-testid="thinking-continue"
              onClick={onContinue}
            >
              {t('thinking.continue')}
            </Button>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
