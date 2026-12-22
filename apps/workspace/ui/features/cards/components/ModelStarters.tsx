'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'

export interface OpenModel {
  name: string
  selected: number
}

/** First questions about the model open in the CAD program; one press puts the whole question into the message field. */
export function ModelStarters({ model }: { model: OpenModel }): JSX.Element {
  const t = useTranslations(cadCopy, 'starters')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  const kinds =
    model.selected > 0 ? ['selection', 'check', 'missing'] : ['check', 'missing', 'overview']
  return (
    <div
      role="group"
      aria-label={t('label')}
      className="flex flex-wrap justify-center gap-2"
      data-testid="model-starters"
    >
      {kinds.map((kind) => {
        const question = t(`questions.${kind}`, { model: model.name })
        return (
          <Button
            key={kind}
            type="button"
            variant="secondary"
            size="sm"
            title={question}
            onClick={() => setComposerPrefill(question)}
            data-attr="cad-model-starter-ask"
          >
            {t(`short.${kind}`)}
          </Button>
        )
      })}
    </div>
  )
}
