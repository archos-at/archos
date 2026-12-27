'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Laptop } from 'lucide-react'
import { CAD_PLACES } from '@/components/shell/cad-places'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { organizationCopy } from '@/i18n/namespaces/organization'

/** The way from the office's settings to setting up the CAD program for everyone, each place by its own name and path. */
export function OfficeCadWay({ canRollOut }: { canRollOut: boolean }): JSX.Element {
  const t = useTranslations(organizationCopy)
  const tCad = useTranslations(cadCopy)
  const { officeRollout, officeComputers } = CAD_PLACES
  return (
    <Card data-testid="office-cad-way">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {t('nav.cad')}
        </CardTitle>
        <CardDescription>{tCad('install.office.card')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {canRollOut && (
          <Button asChild variant="secondary" size="sm" data-attr="cad-overview-rollout-open">
            <Link href={officeRollout.path}>
              {tCad(officeRollout.title)}
            </Link>
          </Button>
        )}
        <Link href={officeComputers.path} className="text-sm underline underline-offset-4" data-attr="cad-overview-computers-open">
          {tCad(officeComputers.title)}
        </Link>
      </CardContent>
    </Card>
  )
}
