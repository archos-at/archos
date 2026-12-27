export const FROM_OTHERS = 'pageFromOthers'

export const isFromOthers = (transaction: { getMeta: (key: string) => unknown }): boolean => transaction.getMeta(FROM_OTHERS) === true
