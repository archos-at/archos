'use client'

import { useRef, type JSX } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileUp, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { NEW_PERSONAL_CHAT_HREF } from '@/components/shell/rail-mode'
import { carryFilesToChat } from '@/shared/carried-files'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'

const LOOK_FILES = '.docx,.pptx,.pdf'

/** The way to a look: a new chat with the request written, where the person can still add a file or a wish. */
export function DesignInChat({
  projectId,
  own,
}: {
  projectId?: string
  /** Whether this office or project already has a look of its own, so the chat changes it. */
  own: boolean
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const router = useRouter()
  const fileInput = useRef<HTMLInputElement>(null)
  const kind = own ? 'change' : 'create'
  const chat = projectId
    ? `/app/projects/${encodeURIComponent(projectId)}/chat?new=1`
    : NEW_PERSONAL_CHAT_HREF
  const asking = (question: string): string => `${chat}&ask=${encodeURIComponent(question)}`
  return (
    <Card data-testid="design-in-chat">
      <CardHeader>
        <CardTitle>{t(`chat.${kind}.title`)}</CardTitle>
        <CardDescription className="max-w-prose text-pretty">
          {t(`chat.${kind}.description`)}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button asChild data-attr="appearance-chat-open">
          <Link
            href={asking(t(`chat.${kind}.ask.${projectId ? 'project' : 'office'}`))}
          >
            <MessageSquare className="size-4" aria-hidden />
            {t(`chat.${kind}.action`)}
          </Link>
        </Button>
        <Button
          variant="secondary"
          data-attr="appearance-chat-file"
          onClick={() => fileInput.current?.click()}
        >
          <FileUp className="size-4" aria-hidden />
          {t('chat.fromFile.action')}
        </Button>
        <input
          ref={fileInput}
          type="file"
          hidden
          data-testid="appearance-chat-file-input"
          aria-label={t('chat.fromFile.action')}
          accept={LOOK_FILES}
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            if (files.length === 0) return
            carryFilesToChat(files)
            router.push(asking(t('chat.fromFile.ask')))
          }}
        />
      </CardContent>
    </Card>
  )
}
