'use client'

import type { JSX } from 'react'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'

function asMath(formula: string): string {
  const longest = Math.max(0, ...[...formula.matchAll(/\$+/g)].map(([run]) => run.length))
  const fence = '$'.repeat(longest + 1)
  return `${fence} ${formula.replace(/\s+/g, ' ')} ${fence}`
}

export function Formula({ value }: { value: string }): JSX.Element {
  return <MarkdownRenderer content={asMath(value.trim() || '\\square')} className="inline [&_p]:mb-0 [&_p]:inline" />
}
