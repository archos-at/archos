'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { piecesOf } from '../lib/hidden-characters'

export function SpelledOutText({ children }: { children: string }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  return (
    <bdi>
      {piecesOf(children).map(({ text, hidden }, index) =>
        hidden ? (
          <bdi
            key={index}
            dir="ltr"
            title={t('call.hiddenCharacter')}
            className="bg-muted text-muted-foreground mx-0.5 rounded px-1 font-mono text-xs box-decoration-clone"
            data-testid="hidden-character"
          >
            <span className="sr-only">{t('call.hiddenCharacter')} </span>
            {text}
          </bdi>
        ) : (
          text
        )
      )}
    </bdi>
  )
}
