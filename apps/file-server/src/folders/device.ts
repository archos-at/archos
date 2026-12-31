/** What a shared folder hangs on: two shares of one network device stop answering together, so together they may keep only as many helpers busy as one of them. */
export const deviceOf = ({ name, path }: { name: string; path: string }): string => /^\\\\[^\\/?.][^\\/]*/.exec(path)?.[0].toLowerCase() ?? name
