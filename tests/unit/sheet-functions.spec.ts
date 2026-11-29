import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { Workbook, show } from '../../src/sheet/engine';
import { FUNCTIONS, activeArg, findFunction, suggest, syntax } from '../../src/sheet/functions';
import { formulaContext } from '../../src/sheet/formulaContext';

function calc(formula: string) {
  const wb = new Workbook([{ sheetId: 'S', rows: 20, cols: 10, cells: { J20: formula } }]);
  return show(wb.value('S', 19, 9), formula).text;
}

test('US-014: the helper lists exactly the functions US-009 promises', () => {
  const stories = readFileSync('UserStories.md', 'utf8');
  const line = stories.split('\n').find(l => l.includes('At least these functions work'))!;
  const promised = line.split(':').slice(1).join(':').split(',').map(s => s.trim());
  expect(promised.length).toBeGreaterThan(30);
  expect(FUNCTIONS.map(f => f.name).sort()).toEqual([...promised].sort());
});

test('US-014: every example in the helper works in the real engine', () => {
  for (const f of FUNCTIONS) {
    expect(f.example.startsWith(`=${f.name}(`), f.name).toBe(true);
    const out = calc(f.example);
    expect(out, f.example).not.toMatch(/^#(NAME\?|ERROR!|VALUE!)$/);
    if (f.result !== undefined) expect(out, f.example).toBe(f.result);
    expect(f.desc.length, f.name).toBeGreaterThan(5);
  }
});

test('US-014: suggestions, syntax and the bold argument', () => {
  expect(suggest('su').map(f => f.name)).toEqual(['SUM', 'SUMIF']);
  expect(suggest('A1')).toEqual([]);
  expect(suggest('')).toEqual([]);
  const sumif = findFunction('sumif')!;
  expect(syntax(sumif)).toBe('SUMIF(range, criteria, [sum_range])');
  expect(activeArg(sumif, 2)).toBe(2);
  expect(activeArg(sumif, 5)).toBe(-1);
  const sum = findFunction('SUM')!;
  expect(syntax(sum)).toBe('SUM(number1, [number2], ...)');
  expect(activeArg(sum, 0)).toBe(0);
  expect(activeArg(sum, 7)).toBe(1); // stays on the repeating argument
  expect(activeArg(findFunction('TODAY')!, 0)).toBe(-1);
});

test('US-014: reading a formula at the caret', () => {
  const at = (s: string) => formulaContext(s.replace('|', ''), s.indexOf('|'));
  expect(at('hello|')).toBeNull();
  expect(at('=SU|')).toMatchObject({ word: { start: 1, end: 3, text: 'SU' }, call: null, canInsertRef: false });
  expect(at('=SU|M(A1)')!.word).toEqual({ start: 1, end: 4, text: 'SU' });
  expect(at('=SUMIF(|')).toMatchObject({ word: null, call: { name: 'SUMIF', arg: 0 }, canInsertRef: true });
  expect(at('=SUMIF(A1:A5, ">3", |')).toMatchObject({ call: { name: 'SUMIF', arg: 2 }, canInsertRef: true });
  // Nested: the hint follows the inner function, then the outer one again.
  expect(at('=IF(SUM(1, |')!.call).toEqual({ name: 'SUM', arg: 1 });
  expect(at('=IF(SUM(1, 2), |')!.call).toEqual({ name: 'IF', arg: 1 });
  // A plain bracket doesn't hide the function around it.
  expect(at('=SUM((1+|')!.call).toEqual({ name: 'SUM', arg: 0 });
  // Commas and brackets inside "text" don't count; no suggestions inside text.
  expect(at('=CONCAT("a,(b", |')!.call).toEqual({ name: 'CONCAT', arg: 1 });
  expect(at('=CONCAT("su|')).toMatchObject({ word: null, canInsertRef: false });
  expect(at('=CONCAT("say ""hi"", ok", |')!.call).toEqual({ name: 'CONCAT', arg: 1 });
  // Sheet references and numbers aren't function names being typed.
  expect(at('=Budget!A|')!.word).toBeNull();
  expect(at('=$A|')!.word).toBeNull();
  expect(at('=1E|')!.word).toBeNull();
  expect(at("='My sheet'!A1+|")).toMatchObject({ canInsertRef: true });
  // Where a reference can go.
  for (const s of ['=|', '=A1+|', '=A1:|', '=(|', '=1*|', '=A1<|', '=A1>=|', '="a"&|', '=SUM(1, |'])
    expect(at(s)!.canInsertRef, s).toBe(true);
  for (const s of ['=A1|', '=SUM(A1)|', '=5|', '="x"|'])
    expect(at(s)!.canInsertRef, s).toBe(false);
});
