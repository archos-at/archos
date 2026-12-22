export {
  DictationButton,
  DictationControl,
  DictationStrip,
  LiveDictationStrip,
  createDictationChannel,
  useDictationUnderWay,
  type DictationButtonProps,
  type DictationChannel,
  type DictationSnapshot,
  type DictationControlProps,
  type DictationStripProps,
} from './components/DictationButton'
export type { DictationErrorKey, DictationState } from './hooks/use-dictation'
export { DICTATION_SHORTCUT, createDictationShortcut, isDictationShortcut } from './lib/shortcut'
export {
  insertTranscript,
  textBeforeDictation,
  type ComposerCaret,
  type InsertedTranscript,
} from './lib/insert-transcript'
