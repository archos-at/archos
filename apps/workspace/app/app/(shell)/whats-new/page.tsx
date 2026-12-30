import type { JSX } from 'react'
import { type Metadata } from 'next'
import { BackLink, ShellContent } from '@/components/shell'
import { PageHeader } from '@/components/ui/page-header'
import { CadOffer } from '@/features/cad'
import { WhatsNewList } from '@/features/whats-new/components'
import { getLocale, getTranslations } from '@/i18n/server'
import { whatsNewCopy } from '@/i18n/namespaces/whats-new'
import { withPageSession } from '@/lib/auth/require-auth'
import { listReleaseNotes, localizeReleaseNotes } from '@/lib/release-notes/release-notes'
import { releaseNoteListQuerySchema } from '@/lib/release-notes/release-notes-wire'

interface WhatsNewPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(whatsNewCopy)
  return { title: t('title') }
}

export default async function WhatsNewPage({ searchParams }: WhatsNewPageProps): Promise<JSX.Element> {
  return withPageSession(async () => {
    const t = await getTranslations(whatsNewCopy)
    const locale = await getLocale()
    const parsed = releaseNoteListQuerySchema.safeParse(await searchParams)
    const list = localizeReleaseNotes(listReleaseNotes(parsed.success ? parsed.data : {}), locale)

    return (
      <ShellContent data-titled-above="">
        <BackLink fallbackHref="/app" fallbackLabel={t('backToApp')} />
        <PageHeader className="mb-6" title={t('title')} subtitle={t('subtitle')} />
        <CadOffer place="news" className="mb-6" />
        <WhatsNewList list={list} />
      </ShellContent>
    )
  })
}
