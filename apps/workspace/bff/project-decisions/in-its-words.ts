/** An earlier one for the whole project may hold beside it, so the part it is about is never left out. */
export const inItsWords = ({ appliesTo, statement }: { appliesTo: string | null; statement: string }): string => (appliesTo ? `${appliesTo}: ${statement}` : statement)
