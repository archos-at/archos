'use client'

import type { JSX, ReactNode } from 'react'
import { Copy } from 'lucide-react'
import { ReceiptGlyph } from '@/components/motion/swap'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'

const SAID_MS = 2500

export interface CopyableValueProps {
  value: string
  className?: string
  onCopied?: () => void
  children?: ReactNode
}

export function CopyableValue({ value, className, onCopied, children }: CopyableValueProps): JSX.Element {
  const t = useTranslations(commonCopy)
  const [copied, raiseCopied, lowerCopied] = useTransientFlag(SAID_MS)
  const [failed, raiseFailed, lowerFailed] = useTransientFlag(SAID_MS)
  const said = copied ? t('copyableValue.copied') : failed ? t('copyableValue.failed') : ''

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      lowerCopied()
      raiseFailed()
      return
    }
    lowerFailed()
    raiseCopied()
    onCopied?.()
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={t('copyableValue.copy', { value })}
        className={cn(
          'hover:bg-hover rounded-control -mx-1 inline-flex max-w-full items-start gap-1.5 px-1 text-right text-xs',
          PRESSABLE,
          FOCUS_RING,
          children === undefined ? 'break-all' : '[overflow-wrap:anywhere]',
          'pointer-coarse:min-h-11 pointer-coarse:items-center',
          className
        )}
      >
        <span className="select-text">{children ?? value}</span>
        <ReceiptGlyph done={copied} checkClassName="text-success size-3.5" className="pointer-coarse:mt-0 mt-0.5 shrink-0">
          <Copy className="text-muted-foreground size-3.5" aria-hidden="true" />
        </ReceiptGlyph>
        {said && (
          <span className="animate-text-lands shrink-0 font-sans font-medium break-normal" aria-hidden="true">
            {said}
          </span>
        )}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </>
  )
}
