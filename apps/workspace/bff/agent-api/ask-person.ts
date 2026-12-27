import 'server-only'

import { registerAppTool } from '@modelcontextprotocol/ext-apps/server'
import { type McpServer, fromJsonSchema } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { toJsonSchema } from '@/lib/api/zod-json-schema'
import { QUESTION_CARD_URI } from './catalog/app-views'
import { offersPresses } from './app-host'
import type { McpCallContext } from './telemetry'

export const ASK_PERSON = 'ask-person'

const optionSchema = z
  .object({
    label: z.string().trim().min(1).max(200).describe('A few words.'),
    description: z.string().trim().max(300).optional().describe('What it leads to, where the label does not say it.'),
    recommended: z.boolean().optional().describe('The one you would choose. It comes first; its description says why.'),
    colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(6).optional().describe('Where the option stands for a colour. Paper, ink and accent, in that order, draw it as a page.'),
    face: z.string().trim().max(64).optional().describe('The typeface family of an option drawn as a page.'),
  })
  .strict()

export const askPersonInput = z
  .object({
    questions: z
      .array(
        z
          .object({
            question: z.string().trim().min(1).max(400).describe('One short sentence in the person’s language.'),
            header: z.string().trim().max(80).optional().describe('A word or two naming its subject.'),
            options: z
              .array(optionSchema)
              .max(6)
              .refine((options) => options.length !== 1, 'One option is no choice: name another, or give none.')
              .default([])
              .describe('Two to six things you would really do. None when only their own words can answer.'),
            multi_select: z.boolean().optional().describe('Several may hold.'),
          })
          .strict(),
      )
      .min(1)
      .max(4),
  })
  .strict()

export const ASK_PERSON_DESCRIPTION =
  'Ask the person up to four questions as a card, which they answer with one press or in their own words. Use it readily, as a ' +
  'colleague does before starting: when the work is theirs to shape (a presentation, a letter, a concept), when something only they ' +
  'know is missing, when the request fits two projects, documents or models, or when what you found needs their decision. Read what ' +
  'the workspace says first, so that you ask nothing it answers and the options come from their own material. Put everything into one ' +
  'call. Never offer "other" or "you decide": both are always there. Not for leave to do what they asked.'

export const ASK_PERSON_ANSWER =
  'The questions are put. If your app draws MCP Apps, the person sees the card now and their answers arrive as their next message: end ' +
  'your turn, and do not repeat the questions or answer them yourself. If your app draws no cards, write the questions in your reply.'

export const ASK_PERSON_INSTRUCTION = `A question to the person goes through ${ASK_PERSON}, which shows it as a card they answer with one press.`

export function registerAskPerson(server: McpServer, ctx: McpCallContext): void {
  if (!offersPresses(ctx)) return
  registerAppTool(
    server,
    ASK_PERSON,
    {
      title: 'Ask the person',
      description: ASK_PERSON_DESCRIPTION,
      inputSchema: fromJsonSchema(toJsonSchema(askPersonInput) as Parameters<typeof fromJsonSchema>[0]),
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: QUESTION_CARD_URI } },
    },
    (args: unknown) => {
      const asked = askPersonInput.safeParse(args ?? {})
      if (asked.success) return { content: [{ type: 'text' as const, text: ASK_PERSON_ANSWER }] }
      const [issue] = asked.error.issues
      return { isError: true, content: [{ type: 'text' as const, text: `${ASK_PERSON}: ${issue?.path.join('.')}: ${issue?.message}` }] }
    },
  )
}
