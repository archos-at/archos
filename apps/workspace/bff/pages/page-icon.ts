export const EMOJI = '(?:\\p{Extended_Pictographic}|\\p{Regional_Indicator}{2})(?:\\uFE0F|\\p{Emoji_Modifier})?(?:\\u200D\\p{Extended_Pictographic}\\uFE0F?)*'
export const LONGEST_ICON = 32

const ONE_EMOJI = new RegExp(`^${EMOJI}$`, 'u')

export const isPageIcon = (text: string): boolean => text.length <= LONGEST_ICON && ONE_EMOJI.test(text)
