import type { JSX } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { formatMomentNamingToday } from '@/lib/format'
import { openMail } from '../lib/mail'

export interface AskItProps {
  server: FileServerView
  about: 'folders' | 'folder' | 'away'
  folder?: string
}

export function AskIt({ server, about, folder = '' }: AskItProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const write = (): void => {
    const words = {
      server: server.name,
      folder,
      folders: server.folders.map(({ name }) => name).join(', ') || t('askIt.none'),
      since: formatMomentNamingToday(server.lastSeenAt, locale),
      nas: server.platform === 'linux' ? t('askIt.nas') : '',
    }
    const mail = { subject: t(`askIt.${about}.subject`, words), body: t(`askIt.${about}.body`, words) }
    openMail(mail)
    const copy = (): void => void navigator.clipboard.writeText(mail.body).then(() => toast.success(t('askIt.copied')), () => toast.error(t('connect.copyFailed')))
    toast.success(t('askIt.ready'), { description: t('askIt.notOpened'), action: { label: t('askIt.copy'), onClick: copy } })
  }
  return (
    <Button type="button" variant="inline" className="touch-target" onClick={write} data-attr="file-server-ask-it" data-testid={`file-server-ask-it-${about}`}>
      {t('askIt.write')}
    </Button>
  )
}
