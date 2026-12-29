'use client'

import { type FC, useId, useState } from 'react'
import { ChevronDown, AlertTriangle, XCircle, X, RotateCw } from 'lucide-react'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { TextSwap } from '@/components/motion/text-swap'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { commonCopy } from '@/i18n/namespaces/common'
import { formatTime } from '@/shared/utils/format-time'
import { cn } from '@/lib/utils'
import type { ErrorCode } from '../types'
import { getErrorMeta } from '../lib/error-registry'

export type { ErrorCode }

export interface ErrorBannerProps {
  code: ErrorCode
  message?: string
  details?: string
  timestamp?: Date | string
  onDismiss?: () => void
  onRetry?: () => void
}

export const ErrorBanner: FC<ErrorBannerProps> = ({
  code,
  message,
  details,
  timestamp,
  onDismiss,
  onRetry,
}) => {
  const t = useTranslations(chatCopy)
  const tc = useTranslations(commonCopy)
  const { locale } = useLocale()
  const [isExpanded, setIsExpanded] = useState(false)
  const detailsId = useId()
  const errorMeta = getErrorMeta(code)

  const displayMessage =
    message || (errorMeta.messageKey ? t(errorMeta.messageKey) : errorMeta.defaultMessage)
  const displayTitle = t(errorMeta.titleKey)
  const variant = errorMeta.status === 'error' ? 'destructive' : errorMeta.status
  const StatusIcon = errorMeta.status === 'error' ? XCircle : AlertTriangle

  return (
    <div data-opens-in-view className="flex w-full flex-col gap-1">
      <Alert variant={variant} className="relative">
        <StatusIcon />
        <AlertTitle>{displayTitle}</AlertTitle>
        <AlertDescription>
          <span>
            {displayMessage}
            {details && (
              <>
                {' '}
                <button data-attr="chat-toggle-expanded"
                  type="button"
                  onClick={() => setIsExpanded(!isExpanded)}
                  aria-expanded={isExpanded}
                  aria-controls={detailsId}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-control border-none bg-transparent p-0 text-xs font-medium no-underline focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <TextSwap>{isExpanded ? t('error.hideDetails') : t('error.showDetails')}</TextSwap>
                  <ChevronDown
                    className={cn('duration-quick size-3 transition-transform ease-out motion-reduce:transition-none', isExpanded && 'rotate-180')}
                    aria-hidden="true"
                  />
                </button>
              </>
            )}
          </span>
          <AnimatePresence initial={false}>
            {isExpanded && details && (
              <HeightArrival key="details" className="w-full">
                <pre
                  id={detailsId}
                  className="text-error bg-surface-raised mt-2 max-h-48 w-full overflow-auto whitespace-pre-wrap rounded p-2 font-mono text-xs"
                >
                  {details}
                </pre>
              </HeightArrival>
            )}
          </AnimatePresence>
          {onRetry && errorMeta.retryable !== false && (
            <div className="mt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={onRetry}
                aria-label={t('error.retry')}
              >
                <RotateCw className="size-3.5" aria-hidden="true" />
                {t('error.retry')}
              </Button>
            </div>
          )}
        </AlertDescription>
        {onDismiss && (
          <button data-attr="chat-dismiss"
            type="button"
            onClick={onDismiss}
            aria-label={tc('actions.close')}
            className="text-muted-foreground hover:text-foreground duration-quick absolute right-3 top-3 rounded-control transition-colors ease-out focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </Alert>

      {timestamp && (
        <span className="text-subtle mr-2 self-end text-xs">{formatTime(timestamp, locale)}</span>
      )}
    </div>
  )
}
