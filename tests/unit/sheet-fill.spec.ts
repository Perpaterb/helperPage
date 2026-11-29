import { test, expect } from '@playwright/test';
import { fillLine, shiftFormula } from '../../src/sheet/fill';

const down = (src: string[], n: number) => fillLine(src, n, (f, d) => shiftFormula(f, d, 0));
const up = (src: string[], n: number) => fillLine([...src].reverse(), n, (f, d) => shiftFormula(f, -d, 0), true);

test('US-015: numbers continue their step; one number is copied', () => {
  expect(down(['1', '2'], 3)).toEqual(['3', '4', '5']);
  expect(down(['5', '10'], 2)).toEqual(['15', '20']);
  expect(down(['10', '7'], 3)).toEqual(['4', '1', '-2']);
  expect(down(['0.1', '0.2'], 2)).toEqual(['0.3', '0.4']);
  expect(down(['1', '2', '4'], 1)).toEqual(['5.33333333333']); // straight-line trend, as Excel
  expect(down(['7'], 3)).toEqual(['7', '7', '7']);
  // Dragging up counts backwards.
  expect(up(['1', '2'], 2)).toEqual(['0', '-1']);
});

test('US-015: text ending in a number counts up, keeping zero padding', () => {
  expect(down(['Item 1'], 3)).toEqual(['Item 2', 'Item 3', 'Item 4']);
  expect(down(['Q01', 'Q03'], 2)).toEqual(['Q05', 'Q07']);
  expect(down(['Room 9b'], 1)).toEqual(['Room 10b']);
  expect(up(['Item 5'], 2)).toEqual(['Item 4', 'Item 3']);
  // Different words before the number: not a sequence, so they repeat.
  expect(down(['a1', 'b2'], 3)).toEqual(['a1', 'b2', 'a1']);
});

test('US-015: day and month names continue, wrap round and keep their style', () => {
  expect(down(['Mon'], 3)).toEqual(['Tue', 'Wed', 'Thu']);
  expect(down(['Saturday'], 3)).toEqual(['Sunday', 'Monday', 'Tuesday']);
  expect(down(['Nov'], 3)).toEqual(['Dec', 'Jan', 'Feb']);
  expect(down(['October'], 2)).toEqual(['November', 'December']);
  expect(down(['MON'], 1)).toEqual(['TUE']);
  expect(down(['jan'], 1)).toEqual(['feb']);
  expect(down(['May'], 1)).toEqual(['Jun']);
  expect(down(['Mon', 'Wed'], 3)).toEqual(['Fri', 'Sun', 'Tue']);
  expect(up(['Mon'], 2)).toEqual(['Sun', 'Sat']);
});

test('US-015: dates written DD MMM YYYY continue by a day, a step, or a month', () => {
  expect(down(['30 Dec 2026'], 3)).toEqual(['31 Dec 2026', '1 Jan 2027', '2 Jan 2027']);
  expect(down(['1 Mar 2026', '8 Mar 2026'], 2)).toEqual(['15 Mar 2026', '22 Mar 2026']);
  expect(down(['31 Jan 2026', '28 Feb 2026'], 1)).toEqual(['28 Mar 2026']); // 28 days apart
  expect(down(['15 Jan 2026', '15 Feb 2026'], 2)).toEqual(['15 Mar 2026', '15 Apr 2026']);
  expect(down(['27 Feb 2028'], 3)).toEqual(['28 Feb 2028', '29 Feb 2028', '1 Mar 2028']);
  expect(up(['1 Jan 2027'], 1)).toEqual(['31 Dec 2026']);
  // Not a real date, so it's text ending in a number (Excel does the same).
  expect(down(['31 Feb 2026'], 1)).toEqual(['31 Feb 2027']);
});

test('US-015: anything else is copied, and a non-sequence repeats', () => {
  expect(down(['apple'], 2)).toEqual(['apple', 'apple']);
  expect(down(['a', 'b'], 3)).toEqual(['a', 'b', 'a']);
  expect(down(['TRUE'], 1)).toEqual(['TRUE']);
  expect(down(['', 'x'], 3)).toEqual(['', 'x', '']);
  expect(down(['1', 'two'], 2)).toEqual(['1', 'two']);
});

test('US-015: formulas fill with their references shifted; $ parts stay fixed', () => {
  expect(down(['=A1*2'], 2)).toEqual(['=A2*2', '=A3*2']);
  expect(fillLine(['=A1*2'], 2, (f, d) => shiftFormula(f, 0, d))).toEqual(['=B1*2', '=C1*2']);
  expect(down(['=SUM($A$1:A1)'], 1)).toEqual(['=SUM($A$1:A2)']);
  expect(down(['=$A1+A$1'], 1)).toEqual(['=$A2+A$1']);
  expect(down(['=Budget!B2+\'My sheet\'!C3'], 1)).toEqual(['=Budget!B3+\'My sheet\'!C4']);
  // Text in quotes, function names with digits and TRUE are left alone.
  expect(down(['=IF(A1>0, "A1 is up", LOG10(B1))'], 1)).toEqual(['=IF(A2>0, "A1 is up", LOG10(B2))']);
  // Past the top edge: #REF!.
  expect(up(['=A1+B2'], 1)).toEqual(['=#REF!+B1']);
  expect(fillLine(['=A1'], 1, (f, d) => shiftFormula(f, 0, -d), true)).toEqual(['=#REF!']);
  // A formula mixed with values: values copy, formulas shift by their own distance.
  expect(down(['5', '=A1+1'], 2)).toEqual(['5', '=A3+1']);
});
