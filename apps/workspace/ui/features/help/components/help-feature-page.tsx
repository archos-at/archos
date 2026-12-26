import type { JSX } from 'react'
import Link from 'next/link'
import { ArrowRight, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Item, ItemContent, ItemList } from '@/components/ui/item'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'
import type { FeatureHelp, HelpLink } from '@/lib/features/help'
import type { StepPart } from '@/lib/features/help-text'
import { HelpLinks } from './help-links'
import { HelpSection, Moments } from './help-section'

export async function HelpFeaturePage({ page, askHref }: { page: FeatureHelp; askHref?: string }): Promise<JSX.Element> {
  const t = await getTranslations(helpCopy)
  const above = page.partOf ? [page.partOf] : page.useCases.slice(0, 1)
  return (
    <article className="[&>*]:max-w-2xl" data-testid="help-feature">
      <PageHeader
        crumb={above.length > 0 ? above.map(({ href, title }) => <Link key={href} href={href} className="hover:text-foreground truncate">{title}</Link>) : undefined}
        title={page.title}
        titleOnPhone
        subtitle={page.summary}
        subtitleOnPhone
        action={
          page.opens && (
            <Button asChild>
              <Link href={page.opens} data-attr="help-feature-open">
                {t('open')}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          )
        }
      />
      <HelpSection heading={t('whenHeading')}>
        <Moments when={page.when} />
      </HelpSection>
      <HelpSection heading={t('stepsHeading')}>
        <ol className="space-y-3">
          {page.steps.map((parts, at) => (
            <Step key={at} number={at + 1} parts={parts} />
          ))}
        </ol>
      </HelpSection>
      {page.ask && askHref && (
        <HelpSection heading={t('askHeading')}>
          <ItemList className="bg-card">
            <Item asChild>
              <Link href={askHref} data-attr="help-feature-ask">
                <MessageSquare className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <ItemContent>{page.ask}</ItemContent>
                <span className="text-muted-foreground shrink-0 text-sm max-sm:hidden">{t('askAction')}</span>
              </Link>
            </Item>
          </ItemList>
        </HelpSection>
      )}
      {page.parts.length > 0 && (
        <HelpSection heading={t('partsHeading')}>
          <HelpLinks links={page.parts} label={t('partsHeading')} />
        </HelpSection>
      )}
      {page.related.length > 0 && (
        <HelpSection heading={t('relatedHeading')}>
          <Named links={page.related} />
        </HelpSection>
      )}
      {page.useCases.length > 0 && (
        <HelpSection heading={t('useCasesHeading')}>
          <Named links={page.useCases} />
        </HelpSection>
      )}
    </article>
  )
}

function Step({ number, parts }: { number: number; parts: readonly StepPart[] }): JSX.Element {
  return (
    <li className="flex gap-3">
      <span className="bg-muted text-muted-foreground mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums" aria-hidden>
        {number}
      </span>
      <p className="min-w-0 leading-7">
        {parts.map((part, at) =>
          'control' in part ? (
            <span key={at} className="bg-card text-foreground rounded-md border px-1.5 py-0.5 text-sm font-medium" data-testid="help-control">
              {part.control}
            </span>
          ) : (
            part.words
          ),
        )}
      </p>
    </li>
  )
}

function Named({ links }: { links: readonly HelpLink[] }): JSX.Element {
  return (
    <ul className="flex flex-wrap gap-2">
      {links.map(({ href, title }) => (
        <li key={href}>
          <Button asChild variant="secondary" size="sm">
            <Link href={href} data-attr="help-page-open">
              {title}
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  )
}
