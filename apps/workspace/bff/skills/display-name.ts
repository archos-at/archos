export const skillDisplayName = (name: string): string =>
  name
    .split('-')
    .map((part) => part.charAt(0).toLocaleUpperCase('de') + part.slice(1))
    .join('-')
