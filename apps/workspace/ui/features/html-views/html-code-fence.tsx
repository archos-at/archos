'use client'

import { useState } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { CodeBlock } from '@/shared/components/CodeBlock'
import { HtmlView } from './html-view'

export function HtmlCodeFence({ source, isStreaming }: { source: string; isStreaming: boolean }) {
  const t = useTranslations(commonCopy)
  const [mode, setMode] = useState<'source' | 'view'>('source')
  const lineCount = source.split('\n').length
  const shown = isStreaming ? 'source' : mode

  return (
    <figure className="my-4 flex flex-col gap-2" data-testid="html-code-fence" data-mode={shown}>
      <ToggleGroup
        type="single"
        segmented
        size="sm"
        className="self-end"
        value={shown}
        disabled={isStreaming}
        onValueChange={(value) => value && setMode(value === 'view' ? 'view' : 'source')}
        aria-label={t('htmlView.display')}
      >
        <ToggleGroupItem value="source" data-testid="html-code-fence-source">
          {t('htmlView.source')}
        </ToggleGroupItem>
        <ToggleGroupItem value="view" data-testid="html-code-fence-view">
          {t('htmlView.view')}
        </ToggleGroupItem>
      </ToggleGroup>
      {shown === 'view' ? (
        <div className="rounded-surface border">
          <HtmlView title={t('htmlView.view')} source={{ html: source }} />
        </div>
      ) : (
        <CodeBlock value={source} language="html" collapsible={lineCount > 15} maxLines={15} />
      )}
    </figure>
  )
}
