'use client'

import type { JSX, Ref } from 'react'
import { useState } from 'react'
import type { ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { cn } from '@/lib/utils'
import type { InboxItemView } from '@/lib/inbox/types'
import type { InboxMatter, InboxProjectNews } from '../lib/inbox-matters'
import { InboxRow } from './InboxRow'

const SHOWN = 4

export interface InboxNewsProps {
  arriving: readonly ArrivingUpload[]
  blocks: readonly InboxProjectNews[]
  openId: string | null
  onPick: (item: InboxItemView) => void
  onPickUpload: (upload: ArrivingUpload) => void
}

/** What came in and what became of it. Nobody waits here, so it stands below those who do. */
export function InboxNews({ arriving, blocks, openId, onPick, onPickUpload }: InboxNewsProps): JSX.Element {
  return (
    <div className="flex flex-col">
      {arriving.length > 0 && (
        <div className="flex flex-col -mx-3">
          <ul className="flex flex-col" data-testid="inbox-arriving">
            {arriving.map((upload) => (
              <li key={upload.id}>
                <Arriving upload={upload} current={openId === upload.id} onPick={() => onPickUpload(upload)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {blocks.map((block) => (
        <NewsBlock key={block.projectId ?? ''} block={block} openId={openId} onPick={onPick} />
      ))}
    </div>
  )
}

function Arriving({ upload, current, onPick }: { upload: ArrivingUpload; current: boolean; onPick: () => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const settled = upload.read + upload.failed + upload.held
  const said = t(upload.sending ? 'inbox.arriving.sending' : 'inbox.arriving.reading', { count: upload.expected })
  return (
    <div className="flex flex-col gap-1 pb-2">
      <InboxRow
        testId="inbox-arriving-entry"
        itemId={upload.id}
        current={current}
        title={said}
        under={[upload.projectName ?? t(`inbox.arriving.place.${upload.scope}`), upload.failed > 0 && t('inbox.arriving.failed', { count: upload.failed })].filter(Boolean).join(', ')}
        aside={t('inbox.arriving.of', { read: settled, expected: upload.expected })}
        onPick={onPick}
      />
      <Progress value={upload.expected > 0 ? (settled / upload.expected) * 100 : 0} aria-label={said} className="mx-3 h-1 w-auto rounded-full" />
    </div>
  )
}

function NewsBlock({ ref, block, openId, onPick }: { ref?: Ref<HTMLElement>; block: InboxProjectNews; openId: string | null; onPick: (item: InboxItemView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [all, setAll] = useState(false)
  const isOpen = (matter: InboxMatter): boolean => matter.news.some((item) => item.id === openId)
  const shown = block.matters.filter((matter, index) => all || index < SHOWN || isOpen(matter))
  const folded = block.matters.length - shown.length
  const named = block.matters.length > 1
  return (
    <section ref={ref} className={cn(named && 'py-3 first:pt-0 last:pb-0')} data-testid="inbox-news-block">
      {named && <h3 className="text-muted-foreground truncate pb-1 text-sm">{block.projectName ?? t('inbox.page.personal')}</h3>}
      <ul className="-mx-3 flex flex-col">
        {shown.map((matter) => (
          <li key={matter.key}>
            <NewsRow matter={matter} place={named ? null : block.projectName} current={isOpen(matter)} onPick={onPick} />
          </li>
        ))}
      </ul>
      {folded > 0 && (
        <Button variant="link" size="sm" className="text-muted-foreground px-0" onClick={() => setAll(true)} data-testid="inbox-news-more">
          {t('inbox.news.more', { count: folded })}
        </Button>
      )}
    </section>
  )
}

function NewsRow({ matter, place, current, onPick }: { matter: InboxMatter; place: string | null; current: boolean; onPick: (item: InboxItemView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const [item, ...earlier] = matter.news
  const { title, body } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const report = item.uploadReport
  const said = report
    ? [t('inbox.arriving.read', { read: report.read, documents: report.documents }), report.newFindings > 0 && t('inbox.arriving.findings', { count: report.newFindings })].filter(Boolean).join(', ')
    : (item.excerpt ?? body)
  return (
    <InboxRow
      testId="inbox-news-entry"
      itemId={item.id}
      current={current}
      unread={!item.read}
      title={title}
      under={[place, said ?? (earlier.length > 0 && t('inbox.entryMore', { count: earlier.length }))].filter(Boolean).join(', ')}
      aside={formatRelativeTime(item.updatedAt, locale, undefined, 'short')}
      onPick={() => onPick(item)}
    />
  )
}
