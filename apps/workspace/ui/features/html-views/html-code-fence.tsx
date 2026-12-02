'use client'

import { useMemo, useState } from 'react'
import { Code } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { CodeBlock } from '@/shared/components/CodeBlock'
import { HtmlView } from './html-view'

export function HtmlCodeFence({ source, isStreaming }: { source: string; isStreaming: boolean }) {
  const t = useTranslations(commonCopy)
  const [showSource, setShowSource] = useState(false)
  const actions = useMemo(
    () => [
      {
        type: 'item' as const,
        id: 'source',
        label: t('htmlView.showSource'),
        icon: Code,
        onSelect: () => setShowSource(true),
        testId: 'html-code-fence-source',
        attr: 'html-code-fence-source',
      },
    ],
    [t]
  )

  if (isStreaming) {
    return (
      <figure
        className="rounded-surface bg-muted/40 text-muted-foreground my-4 flex min-h-20 items-center justify-center border text-sm"
        data-testid="html-code-fence"
        data-mode="pending"
      >
        <span role="status">{t('htmlView.writing')}</span>
      </figure>
    )
  }

  if (showSource) {
    return (
      <figure className="my-4 flex flex-col gap-1" data-testid="html-code-fence" data-mode="source">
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
      <HtmlView title={t('htmlView.view')} source={{ html: source }} actions={actions} />
    </figure>
  )
}
