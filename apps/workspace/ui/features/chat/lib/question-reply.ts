export interface GivenAnswer {
  question: string
  answer: string
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The person's answers as one readable message: each question with its answer on the next line. */
export const answersAsReply = (answers: readonly GivenAnswer[]): string =>
  answers.map(({ question, answer }) => `${oneLine(question)}\n${oneLine(answer)}`).join('\n\n')

export const answersFromReply = (reply: string): GivenAnswer[] =>
  reply.split('\n\n').map((pair) => {
    const [question = '', ...answer] = pair.split('\n')
    return answer.length > 0 ? { question, answer: answer.join(' ') } : { question: '', answer: question }
  })
