import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import assistants from '../i18n/pages/assistants';
import comparison from '../i18n/pages/comparison';
import { LOCALES } from '../i18n/paths';
import { coveredTasks, evidenceOf, isOwn, OFFICE_TASKS, PROGRAMS, programName, programsFor, programsWithEveryLaw, type OfficeTask } from './office-programs';

const COPY = join(import.meta.dir, '../i18n');
const NUMBERS = { de: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'], en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] };
const own = PROGRAMS.find(isOwn)!;
const widest = Math.max(...PROGRAMS.map(coveredTasks));

describe('the comparison of programs', () => {
  test('every claim leads to evidence', () => {
    for (const program of PROGRAMS)
      for (const task of Object.keys(program.does) as OfficeTask[]) {
        expect(OFFICE_TASKS).toContain(task);
        expect(evidenceOf(program, task, 'de').href).toMatch(isOwn(program) ? /^\// : /^https:\/\//);
      }
  });

  test.each([...LOCALES])('the figures in the copy are the figures of the data (%s)', (locale) => {
    const { title, hero, cta } = comparison[locale];
    const word = (count: number) => NUMBERS[locale][count];
    expect(title).toContain(String(PROGRAMS.length));
    expect(hero.text).toContain(`${PROGRAMS.length} `);
    for (const count of [OFFICE_TASKS.length, widest, coveredTasks(own)]) expect(hero.text).toContain(word(count));
    expect(cta.title.toLowerCase()).toContain(word(coveredTasks(own)));
  });

  test('no program covers every task, and none names the building law of both countries', () => {
    expect(widest).toBeLessThan(OFFICE_TASKS.length);
    expect(programsWithEveryLaw()).toEqual([]);
    expect(programsFor('law-de')).toHaveLength(5);
  });

  test('a competitor is named on the comparison page and nowhere else', async () => {
    const connected = JSON.stringify(assistants);
    const competitors = PROGRAMS.map(programName).filter((name) => name !== programName(own) && !connected.includes(name));
    const elsewhere = [...new Glob('**/!(*.test).ts').scanSync(COPY)].filter((file) => file !== 'pages/comparison.ts');
    const copies = await Promise.all(elsewhere.map(async (file) => ({ file, copy: JSON.stringify(await import(join(COPY, file))) })));
    expect(competitors).toContain('Veras');
    expect(copies.length).toBeGreaterThan(50);
    expect(copies.flatMap(({ file, copy }) => competitors.filter((name) => copy.includes(name)).map((name) => `${file}: ${name}`))).toEqual([]);
  });
});
