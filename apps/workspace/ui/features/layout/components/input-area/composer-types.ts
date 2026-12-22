import type { TextToHold } from '../../hooks/use-held-message'
import type { MaskedText } from '@/lib/upload-screening/content-screen'

export interface ScreeningHold {
  original: string
  masked: MaskedText
  held?: TextToHold
}

export interface ComposerNote {
  text: string
  tone: 'error' | 'info'
}

export type SetComposerNote = (note: ComposerNote | null) => void
