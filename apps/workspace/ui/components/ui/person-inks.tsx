'use client'

import { useInsertionEffect, type JSX } from 'react'
import { rememberInks } from '@/lib/person-inks/known'
import { personInkRule } from '@/lib/person-inks/variables'
import type { PersonInks as Inks } from '@/lib/person-inks/wire'

/** The office's inks, in the first HTML, so no avatar, pin or cursor is drawn before its person's ink is known. */
export function PersonInks({ inks }: { inks: Readonly<Inks> }): JSX.Element {
  useInsertionEffect(() => rememberInks(inks), [inks])
  return <style data-person-inks dangerouslySetInnerHTML={{ __html: personInkRule(Object.entries(inks)) }} />
}
