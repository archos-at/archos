export {
  DictationButton,
  DictationControl,
  DictationStrip,
  LiveDictationStrip,
  createDictationChannel,
  useDictationUnderWay,
  type DictationButtonProps,
} from './components/DictationButton'
export type { DictationState } from './hooks/use-dictation'
export { createDictationShortcut } from './lib/shortcut'
export {
  insertTranscript,
  textBeforeDictation,
  type ComposerCaret,
} from './lib/insert-transcript'
