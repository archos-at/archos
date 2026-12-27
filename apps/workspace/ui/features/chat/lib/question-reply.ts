export interface GivenAnswer {
  question: string
  answer: string
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

const lines = (text: string): string =>
  text
    .split('\n')
    .map(oneLine)
    .filter(Boolean)
    .join('\n')

/** The person's answers as one readable message: each question with its answer on the next line. */
export const answersAsReply = (answers: readonly GivenAnswer[]): string =>
  answers.map(({ question, answer }) => `${oneLine(question)}\n${lines(answer)}`).join('\n\n')

export const answersFromReply = (reply: string): GivenAnswer[] =>
  reply.split('\n\n').map((pair) => {
    const [question = '', ...answer] = pair.split('\n')
    return answer.length > 0 ? { question, answer: answer.join('\n') } : { question: '', answer: question }
  })
