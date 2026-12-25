'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { HostApp } from './host-app'

/** Puts a question about one place to the assistant, in the person's name. A host that takes no messages shows no button. */
export function AskAbout({ app, question, label, asked = false, onAsked }: { app: HostApp; question: string; label?: string; asked?: boolean; onAsked?: () => void }) {
  const t = useTranslations(mcpAppsCopy)
  const [sent, setSent] = useState<string | null>(null)
  const isAsked = asked || sent === question
  if (!app.getHostCapabilities()?.message) return null
  const ask = async () => {
    const answer = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: question }] }).catch(() => ({ isError: true }))
    if (answer.isError) return
    setSent(question)
    onAsked?.()
  }
  return (
    <Button variant="secondary" size="sm" data-testid="ask-about" disabled={isAsked} onClick={() => void ask()}>
      <MessageCircle aria-hidden />
      {isAsked ? t('ask.sent') : (label ?? t('ask.about'))}
    </Button>
  )
}
