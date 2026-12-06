'use client'

import { useState, type JSX } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

/** A guest's "Mark done", with where the fix is when it is not on this sheet: "M-102, issued 9 Dec". */
export function FixedIn({ busy, onDone }: { busy: boolean; onDone: (place: string | null) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [place, setPlace] = useState('')
  return (
    <div className="flex w-full items-center gap-2" data-testid="guest-fixed-in">
      <Input
        value={place}
        onChange={(event) => setPlace(event.target.value)}
        maxLength={120}
        placeholder={t('review.guest.fixedInHint')}
        aria-label={t('review.guest.fixedIn')}
        className="h-8 min-w-0 flex-1 text-sm pointer-coarse:h-11"
      />
      <Button type="button" size="sm" disabled={busy} onClick={() => onDone(place.trim() || null)} className="pointer-coarse:min-h-11" data-attr="thread-guest-mark-done">
        <Check className="size-3.5" aria-hidden />
        {t('review.ballActions.markDone')}
      </Button>
    </div>
  )
}
