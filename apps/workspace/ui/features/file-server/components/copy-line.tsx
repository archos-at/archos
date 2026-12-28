'use client'

import type { JSX } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptGlyph } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'

const SAID_MS = 2500

export interface CopyLineProps {
  text: string
  label: string
  copied: string
  /** Large, for something that is read out or typed at another machine. */
  large?: boolean
  'data-attr': string
}

/** A line to take elsewhere: selectable as it stands, and copied with one press. */
export function CopyLine({ text, label, copied, large = false, 'data-attr': attr }: CopyLineProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [done, raise] = useTransientFlag(SAID_MS)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      raise()
    } catch {
      toast.error(t('connect.copyFailed'))
    }
  }
  return (
    <div className="bg-desk rounded-control flex min-w-0 items-center gap-2 py-1 pr-1 pl-3">
      <code className={cn('min-w-0 flex-1 font-mono select-all [overflow-wrap:anywhere]', large ? 'py-1 text-base font-medium tracking-wide' : 'py-1 text-xs')}>{text}</code>
      <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" onClick={() => void copy()} aria-label={label} title={label} data-attr={attr} data-testid={attr}>
        <ReceiptGlyph done={done} checkClassName="text-success size-4">
          <Copy aria-hidden />
        </ReceiptGlyph>
      </Button>
      <span role="status" className="sr-only">
        {done ? copied : ''}
      </span>
    </div>
  )
}
