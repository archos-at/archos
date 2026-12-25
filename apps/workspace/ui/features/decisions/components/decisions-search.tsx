'use client'

import { useState, type JSX } from 'react'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'

/** Always there and hardly seen: a glass and a word, no box around them. A phone keeps only the glass until it is wanted. */
export function DecisionsSearch({ value, onChange, folds }: { value: string; onChange: (value: string) => void; folds: boolean }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const [unfolded, setUnfolded] = useState(false)
  const leave = (): void => {
    onChange('')
    setUnfolded(false)
  }
  if (folds && !unfolded && value === '') {
    return (
      <Button variant="ghost" size="icon" className="text-muted-foreground absolute top-3 right-2" aria-label={t('search.label')} onClick={() => setUnfolded(true)} data-testid="decisions-search-open" data-attr="decisions-search-open">
        <Search aria-hidden />
      </Button>
    )
  }
  return (
    <div role="search" className="text-muted-foreground focus-within:text-foreground flex h-9 items-center gap-2 pointer-coarse:h-11">
      <Search className="size-4 shrink-0" aria-hidden />
      <input
        type="text"
        autoFocus={folds}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && leave()}
        aria-label={t('search.label')}
        placeholder={t('search.placeholder')}
        className="placeholder:text-muted-foreground text-foreground h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none! pointer-coarse:text-base"
        data-testid="decisions-search"
      />
      {(value !== '' || folds) && (
        <Button variant="ghost" size="icon" className="-mr-2" aria-label={t('search.clear')} onClick={leave} data-attr="decisions-search-clear">
          <X aria-hidden />
        </Button>
      )}
    </div>
  )
}
