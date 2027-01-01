import { isEmailAddress } from './enquiry';

export type FieldProblem = 'missing' | 'malformed';

/** Judges an address by the server's own rule, so no address passes the form and is then refused. */
export function fieldProblem(field: { value: string; required: boolean; type: string }): FieldProblem | undefined {
  if (field.value.trim() === '') return field.required ? 'missing' : undefined;
  return field.type === 'email' && !isEmailAddress(field.value) ? 'malformed' : undefined;
}
