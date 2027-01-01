'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { CodeBlock } from '@/shared/components/CodeBlock'
import { HtmlView } from './html-view'

export function HtmlCodeFence({ source, isStreaming }: { source: string; isStreaming: boolean }) {
  const t = useTranslations(commonCopy)
  const [showSource, setShowSource] = useState(false)

  if (isStreaming) {
    return (
      <figure
        className="rounded-surface bg-muted/40 text-muted-foreground my-4 flex min-h-40 items-center justify-center border text-sm"
        data-testid="html-code-fence"
        data-mode="pending"
      >
        <span role="status">{t('htmlView.writing')}</span>
      </figure>
    )
  }

  if (showSource) {
    return (
      <figure className="animate-arrive my-4 flex flex-col gap-1" data-testid="html-code-fence" data-mode="source">
        <Button
          variant="ghost"
          size="sm"
          className="self-end"
          data-testid="html-code-fence-view"
          onClick={() => setShowSource(false)}
        >
          {t('htmlView.showView')}
        </Button>
        <CodeBlock value={source} language="html" collapsible={source.split('\n').length > 15} maxLines={15} />
      </figure>
    )
  }

  return (
    <figure className="rounded-surface my-4 border" data-testid="html-code-fence" data-mode="view">
      <HtmlView title={t('htmlView.view')} source={{ html: source }} onShowSource={() => setShowSource(true)} />
    </figure>
  )
}
