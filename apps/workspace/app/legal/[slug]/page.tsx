import { type ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SectionLabel } from '@/components/ui/section-label'
import { getLegalDocument, legalNavEntries } from '@/lib/legal'
import { isLegalSlug, type LegalTable } from '@/lib/legal/types'
import { getLocale, getTranslations } from '@/i18n/server'
import { legalCopy } from '@/i18n/namespaces/legal'

interface LegalPageProps {
  params: Promise<{ slug: string }>
}

/** One block per row, each value under its column's name: nothing lies beyond the edge, on a phone either. */
const Records = ({ headers: [, ...headers], rows }: LegalTable): ReactNode => (
  <ul className="mt-4 divide-y divide-border rounded-md border border-border text-sm">
    {rows.map(([name, ...values]) => (
      <li key={name} className="p-4" data-testid="legal-record">
        <h3 className="font-medium">{name}</h3>
        <dl className="mt-2 flex flex-col gap-2 sm:gap-1">
          {values.map((value, index) => (
            <div key={headers[index]} className="flex flex-col gap-x-4 sm:flex-row">
              <dt className="w-44 shrink-0 text-muted-foreground">{headers[index]}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </li>
    ))}
  </ul>
)

const LegalPage = async ({ params }: LegalPageProps): Promise<ReactNode> => {
  const { slug } = await params
  if (!isLegalSlug(slug)) notFound()

  const locale = await getLocale()
  const t = await getTranslations(legalCopy)
  const doc = getLegalDocument(locale, slug)

  return (
    <article>
      <h1 className="text-2xl font-medium sm:text-3xl">{doc.title}</h1>
      <p className="mt-2 text-xs text-muted-foreground">
        {t('updatedLabel')} {doc.updated}
      </p>
      {doc.intro ? (
        <p className="mt-6 text-sm leading-relaxed text-muted-foreground">{doc.intro}</p>
      ) : null}

      {doc.sections.map((section, index) => (
        <section key={section.heading ?? index} className="mt-8">
          {section.heading ? (
            <h2 className="text-lg font-medium">{section.heading}</h2>
          ) : null}
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph} className="mt-3 text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
          {section.list ? (
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">
              {section.list.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
          {section.table ? (
            <Records {...section.table} />
          ) : null}
          {section.notice ? (
            <p className="mt-4 rounded-md border border-border bg-muted/50 p-4 text-sm leading-relaxed">
              {section.notice}
            </p>
          ) : null}
        </section>
      ))}

      <nav aria-label={t('nav.otherDocuments')} className="mt-12 border-t border-border pt-6">
        <SectionLabel as="p">{t('nav.otherDocuments')}</SectionLabel>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {legalNavEntries(locale)
            .filter((entry) => entry.slug !== slug)
            .map((entry) => (
              <li key={entry.slug}>
                <Link
                  href={`/legal/${entry.slug}`}
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  {entry.title}
                </Link>
              </li>
            ))}
        </ul>
      </nav>
    </article>
  )
}

// Public and unauthenticated: imprint and privacy information must be reachable without signing in (ECG §5, DSGVO Art. 13).
export default LegalPage
