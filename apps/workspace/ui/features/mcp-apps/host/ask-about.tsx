'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { HostApp } from './host-app'

/** Puts a question about one place to the assistant, in the person's name. A host that takes no messages shows no button. */
export function AskAbout({ app, question, label }: { app: HostApp; question: string; label?: string }) {
  const t = useTranslations(mcpAppsCopy)
  const [sent, setSent] = useState<string | null>(null)
  if (!app.getHostCapabilities()?.message) return null
  const ask = async () => {
    const answer = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: question }] }).catch(() => ({ isError: true }))
    if (!answer.isError) setSent(question)
  }
  return (
    <Button variant="secondary" size="sm" data-testid="ask-about" disabled={sent === question} onClick={() => void ask()}>
      <MessageCircle aria-hidden />
      {sent === question ? t('ask.sent') : (label ?? t('ask.about'))}
    </Button>
  )
}
