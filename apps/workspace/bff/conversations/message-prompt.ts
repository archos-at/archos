export interface StoredPromptOption {
  id: string
  label: string
}

export interface StoredQuestionOption {
  label: string
  description?: string
  colors?: string[]
  recommended?: true
  /** The typeface a look is set in, by family. */
  face?: string
}

export interface StoredQuestion {
  question: string
  header?: string
  options: StoredQuestionOption[]
  multiSelect?: true
  takesFile?: true
}

export interface StoredPromptDetail {
  promptId?: string
  promptParentId?: string
  promptInputType?: 'text' | 'choice'
  promptOptions?: StoredPromptOption[]
  promptQuestions?: StoredQuestion[]
  promptPlaceholder?: string
  /** The run waits for the person's decision on this proposal, not for words. */
  promptProposalId?: string
  promptFor?: string
}

export interface StoredPromptState {
  response: string
  respondedAt: string
}

const MAX_PROMPT_OPTIONS = 32
const MAX_OPTION_CHARS = 400
const MAX_PLACEHOLDER_CHARS = 400
const MAX_RESPONSE_CHARS = 4_000
const MAX_ID_CHARS = 128
const MAX_QUESTIONS = 4
const MAX_QUESTION_OPTIONS = 6
const MAX_FACE_CHARS = 64
const FAMILY_NAME = /^[\p{L}\p{N} .-]+$/u
const HEX_COLOR = /^#[0-9a-f]{6}$/i

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const cap = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value.slice(0, max) : undefined

export function sanitizePromptOptions(input: unknown): StoredPromptOption[] | undefined {
  if (!Array.isArray(input)) return undefined
  const options = input.slice(0, MAX_PROMPT_OPTIONS).flatMap((option): StoredPromptOption[] => {
    if (!isRecord(option)) return []
    const id = cap(option.id, MAX_ID_CHARS)
    const label = cap(option.label, MAX_OPTION_CHARS)
    return id && label ? [{ id, label }] : []
  })
  return options.length > 0 ? options : undefined
}

const questionOption = (input: unknown): StoredQuestionOption[] => {
  if (!isRecord(input)) return []
  const label = cap(input.label, MAX_OPTION_CHARS)
  if (!label) return []
  const description = cap(input.description, MAX_OPTION_CHARS)
  const colors = (Array.isArray(input.colors) ? input.colors : [])
    .filter((color): color is string => typeof color === 'string' && HEX_COLOR.test(color))
    .slice(0, MAX_QUESTION_OPTIONS)
  const face = cap(input.face, MAX_FACE_CHARS)
  return [
    {
      label,
      ...(description ? { description } : {}),
      ...(colors.length > 0 ? { colors } : {}),
      ...(input.recommended === true ? { recommended: true as const } : {}),
      ...(face && FAMILY_NAME.test(face) ? { face } : {}),
    },
  ]
}

/** The questions put to the person, from the wire (`multi_select`, `takes_file`) or as stored (`multiSelect`, `takesFile`). */
export function sanitizeQuestions(input: unknown): StoredQuestion[] | undefined {
  if (!Array.isArray(input)) return undefined
  const questions = input.slice(0, MAX_QUESTIONS).flatMap((asked): StoredQuestion[] => {
    if (!isRecord(asked)) return []
    const question = cap(asked.question, MAX_OPTION_CHARS)
    if (!question) return []
    const header = cap(asked.header, MAX_ID_CHARS)
    const options = (Array.isArray(asked.options) ? asked.options : [])
      .slice(0, MAX_QUESTION_OPTIONS)
      .flatMap(questionOption)
    return [
      {
        question,
        ...(header ? { header } : {}),
        options,
        ...(asked.multi_select === true || asked.multiSelect === true ? { multiSelect: true as const } : {}),
        ...(asked.takes_file === true || asked.takesFile === true ? { takesFile: true as const } : {}),
      },
    ]
  })
  return questions.length > 0 ? questions : undefined
}

export function sanitizePromptDetail(input: unknown): StoredPromptDetail | null {
  if (!isRecord(input)) return null
  const out: StoredPromptDetail = {}

  const id = cap(input.promptId, MAX_ID_CHARS)
  if (id) out.promptId = id
  const parentId = cap(input.promptParentId, MAX_ID_CHARS)
  if (parentId) out.promptParentId = parentId
  if (input.promptInputType === 'text' || input.promptInputType === 'choice') {
    out.promptInputType = input.promptInputType
  }
  const placeholder = cap(input.promptPlaceholder, MAX_PLACEHOLDER_CHARS)
  if (placeholder) out.promptPlaceholder = placeholder
  const proposalId = cap(input.promptProposalId, MAX_ID_CHARS)
  if (proposalId) out.promptProposalId = proposalId
  const promptFor = cap(input.promptFor, MAX_ID_CHARS)
  if (promptFor) out.promptFor = promptFor

  const options = sanitizePromptOptions(input.promptOptions)
  if (options) out.promptOptions = options
  const questions = sanitizeQuestions(input.promptQuestions)
  if (questions) out.promptQuestions = questions

  return Object.keys(out).length > 0 ? out : null
}

export function sanitizePromptState(input: unknown): StoredPromptState | null {
  if (!isRecord(input)) return null
  const response = cap(input.response, MAX_RESPONSE_CHARS)
  if (response === undefined) return null
  return { response, respondedAt: new Date().toISOString() }
}
