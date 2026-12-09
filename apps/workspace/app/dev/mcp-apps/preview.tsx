'use client'

import { useMemo } from 'react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import { askCall, proposalCall } from './doors'
import { ANSWERED_ASK, FILE_PROPOSAL, HOST_STYLES, OPERATION_PROPOSAL, READ_ONLY_PROPOSAL, WORKING_ASK } from './fixtures'
import { HostFrame } from './host-frame'

const styles = { variables: HOST_STYLES }

const LIGHT: McpUiHostContext = { theme: 'light', locale: 'en-US', styles }
const DARK: McpUiHostContext = { theme: 'dark', locale: 'en-US', styles }
const PLAIN: McpUiHostContext = { theme: 'light', locale: 'en-US' }
const GERMAN: McpUiHostContext = { theme: 'light', locale: 'de-AT', styles }
const GERMAN_DARK: McpUiHostContext = { theme: 'dark', locale: 'de-AT', styles }

export function McpAppsPreview({ proposalHtml, answerHtml }: { proposalHtml: string | null; answerHtml: string | null }) {
  const calls = useMemo(
    () => ({
      operation: proposalCall(OPERATION_PROPOSAL),
      file: proposalCall(FILE_PROPOSAL),
      readOnly: proposalCall(READ_ONLY_PROPOSAL),
      answered: askCall(ANSWERED_ASK, ANSWERED_ASK),
      working: askCall(WORKING_ASK, ANSWERED_ASK),
    }),
    [],
  )
  return (
    <main className="bg-background flex min-h-screen flex-col gap-10 p-8">
      {answerHtml ? (
        <section className="flex flex-wrap items-start gap-8" data-testid="answer-card-frames">
          <HostFrame label="answer, German host" html={answerHtml} call={calls.answered} hostContext={GERMAN} />
          <HostFrame label="answer, German host, dark" html={answerHtml} call={calls.answered} hostContext={GERMAN_DARK} />
          <HostFrame label="answer in the works, English host" html={answerHtml} call={calls.working} hostContext={LIGHT} />
        </section>
      ) : null}
      {proposalHtml ? (
        <section className="flex flex-wrap items-start gap-8" data-testid="proposal-card-frames">
          <HostFrame label="host theme, light" html={proposalHtml} call={calls.operation} hostContext={LIGHT} />
          <HostFrame label="host theme, dark" html={proposalHtml} call={calls.operation} hostContext={DARK} />
          <HostFrame label="no host styles" html={proposalHtml} call={calls.file} hostContext={PLAIN} />
          <HostFrame label="German host" html={proposalHtml} call={calls.file} hostContext={GERMAN} />
          <HostFrame label="read only" html={proposalHtml} call={calls.readOnly} hostContext={LIGHT} />
        </section>
      ) : null}
    </main>
  )
}
