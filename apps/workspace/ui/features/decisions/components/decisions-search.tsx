'use client'

import type { JSX } from 'react'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'

/** Unfolded from a glass, focused, and gone with one press. */
export function DecisionsSearch({ value, onChange, onClose }: { value: string; onChange: (value: string) => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  return (
    <div role="search" className="text-muted-foreground focus-within:text-foreground flex h-9 min-w-0 flex-1 items-center gap-2 pointer-coarse:h-11">
      <Search className="size-4 shrink-0" aria-hidden />
      <input
        type="text"
        autoFocus
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
        aria-label={t('search.label')}
        placeholder={t('search.placeholder')}
        className="placeholder:text-muted-foreground text-foreground h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none! pointer-coarse:text-base"
        data-testid="decisions-search"
      />
      <Button variant="ghost" size="icon" className="-mr-2" aria-label={t('search.clear')} onClick={onClose} data-attr="decisions-search-close" data-testid="decisions-search-close">
        <X aria-hidden />
      </Button>
    </div>
  )
}
