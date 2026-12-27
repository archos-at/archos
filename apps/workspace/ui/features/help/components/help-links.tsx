import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Item, ItemContent, ItemList, ItemTitle } from '@/components/ui/item'
import type { HelpLink } from '@/lib/features/help'

/** Help pages as rows that say what each is good for. */
export function HelpLinks({ links, label }: { links: readonly HelpLink[]; label: string }): JSX.Element {
  return (
    <ItemList as="ul" aria-label={label} className="bg-card">
      {links.map(({ href, title, summary }) => (
        <li key={href}>
          <Item asChild>
            <Link href={href} data-attr="help-page-open">
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
                <p className="text-muted-foreground text-sm text-pretty">{summary}</p>
              </ItemContent>
              <ChevronRight className="text-subtle size-4 shrink-0" aria-hidden />
            </Link>
          </Item>
        </li>
      ))}
    </ItemList>
  )
}
