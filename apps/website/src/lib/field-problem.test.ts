import { describe, expect, test } from 'bun:test';
import { fieldProblem } from './field-problem';
import { fillSubject } from './mailto';

describe('checking a field before it is sent', () => {
  test('a required field of spaces is missing, an optional one is fine', () => {
    expect(fieldProblem({ value: '  ', required: true, type: 'text' })).toBe('missing');
    expect(fieldProblem({ value: '', required: false, type: 'email' })).toBeUndefined();
  });

  test('an address the browser accepts and the server refuses is malformed', () => {
    expect(fieldProblem({ value: 'anna@buero', required: true, type: 'email' })).toBe('malformed');
    expect(fieldProblem({ value: ' anna@buero.example ', required: true, type: 'email' })).toBeUndefined();
  });
});

describe('the subject of an enquiry', () => {
  test('names the office and its size, so a request can be sorted from the inbox', () => {
    expect(fillSubject('Demo-Anfrage: {office} ({size})', { office: 'Büro Nord', size: '6–20 Mitarbeitende' })).toBe(
      'Demo-Anfrage: Büro Nord (6–20 Mitarbeitende)',
    );
  });

  test('ends without a colon when the office was left out', () => {
    expect(fillSubject('Kontaktanfrage über die Website: {office}', { office: '' })).toBe('Kontaktanfrage über die Website');
  });
});
