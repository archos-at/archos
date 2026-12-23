export const MAX_PAGE_CHARACTERS = 400_000
export const MAX_PAGE_TITLE = 180

export const fitForPageTitle = (text: string): string => text.replace(/[/\\]/g, '-').replace(/\p{Cc}/gu, ' ')
