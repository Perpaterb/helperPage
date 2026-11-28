import { test, expect } from '@playwright/test';
import { Workbook, show, SheetSource } from '../../src/sheet/engine';
import { renameSheetInFormula, parseTsv, toTsv, pastedRaw, sheetIdProblem, colName, parseKey } from '../../src/sheet/refs';

function sheet(sheetId: string, cells: Record<string, string>, rows = 20, cols = 10): SheetSource {
  return { sheetId, rows, cols, cells };
}
// Shown text of one formula placed in Z-free cell J20 of a sheet holding `cells`.
function calc(formula: string, cells: Record<string, string> = {}, others: SheetSource[] = []): string {
  const wb = new Workbook([sheet('S', { ...cells, J20: formula }), ...others]);
  return show(wb.value('S', 19, 9), formula).text;
}

const DATA = { A1: '10', A2: '20', A3: '30', B1: 'apple', B2: 'Banana', B3: '', C1: '-2.5', C2: 'x' };

test('US-009: references, ranges, arithmetic, comparison and joining', () => {
  expect(calc('=A1+A2*2', DATA)).toBe('50');
  expect(calc('=$A$1/4', DATA)).toBe('2.5');
  expect(calc('=(A1+A2)^2', DATA)).toBe('900');
  expect(calc('=A1>A2', DATA)).toBe('FALSE');
  expect(calc('=A1<>A2', DATA)).toBe('TRUE');
  expect(calc('=B1&" pie"', DATA)).toBe('apple pie');
  expect(calc('=SUM(A1:A3)', DATA)).toBe('60');
  expect(calc('=ROUND(AVERAGE(A1:A3)/7,2)', DATA)).toBe('2.86');
  expect(calc('=IF(SUM(A1:A3)>50,UPPER(B1),"no")', DATA)).toBe('APPLE');
  expect(calc('=0.1+0.2')).toBe('0.3');
});

const FUNCS: [string, string][] = [
  ['=SUM(A1:A3,5)', '65'],
  ['=AVERAGE(A1:A3)', '20'],
  ['=MIN(A1:A3,C1)', '-2.5'],
  ['=MAX(A1:A3)', '30'],
  ['=COUNT(A1:C3)', '4'],
  ['=COUNTA(A1:C3)', '7'],
  ['=COUNTIF(A1:A3,">15")', '2'],
  ['=SUMIF(A1:A3,">15")', '50'],
  ['=IF(A1=10,"ten","other")', 'ten'],
  ['=IFERROR(1/0,"oops")', 'oops'],
  ['=AND(A1>5,A2>5)', 'TRUE'],
  ['=OR(A1>50,A2>50)', 'FALSE'],
  ['=NOT(A1>50)', 'TRUE'],
  ['=ROUND(2.345,2)', '2.35'],
  ['=ROUNDUP(2.341,2)', '2.35'],
  ['=ROUNDDOWN(2.349,2)', '2.34'],
  ['=ABS(C1)', '2.5'],
  ['=MOD(17,5)', '2'],
  ['=POWER(2,10)', '1024'],
  ['=SQRT(81)', '9'],
  ['=VLOOKUP(20,A1:B3,2,FALSE)', 'Banana'],
  ['=HLOOKUP("Banana",B2:C2,1,FALSE)', 'Banana'],
  ['=INDEX(A1:A3,3)', '30'],
  ['=MATCH(30,A1:A3,0)', '3'],
  ['=CONCAT(B1,"-",A1)', 'apple-10'],
  ['=LEFT(B2,3)', 'Ban'],
  ['=RIGHT(B2,2)', 'na'],
  ['=MID(B2,2,3)', 'ana'],
  ['=LEN(B2)', '6'],
  ['=UPPER(B1)', 'APPLE'],
  ['=LOWER(B2)', 'banana'],
  ['=TRIM("  a   b  ")', 'a b'],
  ['=DATE(2026,11,28)', '28 Nov 2026'],
  ['=YEAR(DATE(2026,11,28))', '2026'],
  ['=MONTH(DATE(2026,11,28))', '11'],
  ['=DAY(DATE(2026,11,28))', '28']
];
for (const [f, want] of FUNCS) {
  test(`US-009: ${f.match(/^=([A-Z]+)/)![1]} works: ${f}`, () => {
    expect(calc(f, DATA)).toBe(want);
  });
}

test('US-009: TODAY shows today as a date', () => {
  const now = new Date();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const want = `${String(now.getDate()).padStart(2, '0')} ${months[now.getMonth()]} ${now.getFullYear()}`;
  expect(calc('=TODAY()')).toBe(want);
  expect(calc('=TODAY()-DATE(2000,1,1)>9000')).toBe('TRUE');
});

test('US-009: formulas read other sheets by ID, ignoring case', () => {
  const budget = sheet('Budget', { A1: '100', B2: '5', B3: '7', B4: '=B2*B3' });
  expect(calc('=Budget!A1*2', {}, [budget])).toBe('200');
  expect(calc('=SUM(Budget!B2:B10)', {}, [budget])).toBe('47');
  expect(calc('=budget!B4+1', {}, [budget])).toBe('36');
});

test('US-009: errors show in the cell', () => {
  expect(calc('=Nope!A1')).toBe('#REF!');
  expect(calc('=SUM(Nope!A1:A3)')).toBe('#REF!');
  expect(calc('=1/0')).toBe('#DIV/0!');
  expect(calc('=FOO(1)')).toBe('#NAME?');
  expect(calc('="a"+1')).toBe('#VALUE!');
  expect(calc('=WEBSERVICE("https://example.com")')).toBe('#NAME?');
  expect(calc('=1+')).toBe('#ERROR!');
});

test('US-009: circular references show #CIRC! instead of hanging', () => {
  const wb = new Workbook([
    sheet('S', { A1: '=B1+1', B1: '=A1+1', C1: '=C1', D1: '=SUM(D2:D3)', D2: '1', D3: '=D1' }),
    sheet('T', { A1: '=S!A2', }),
  ]);
  for (const [r, c] of [[0, 0], [0, 1], [0, 2], [0, 3]]) expect(show(wb.value('S', r, c)).text).toBe('#CIRC!');
  // Cross-sheet loop.
  const wb2 = new Workbook([sheet('S', { A1: '=T!A1' }), sheet('T', { A1: '=S!A1' })]);
  expect(show(wb2.value('S', 0, 0)).text).toBe('#CIRC!');
});

test('US-009: a long chain of formulas evaluates', () => {
  const cells: Record<string, string> = { A1: '1' };
  for (let r = 2; r <= 300; r++) cells['A' + r] = `=A${r - 1}+1`;
  const wb = new Workbook([sheet('S', cells, 300, 2)]);
  expect(show(wb.value('S', 299, 0)).text).toBe('300');
});

test('US-009: renaming a sheet ID rewrites references but not text in quotes', () => {
  expect(renameSheetInFormula('=Budget!A1+SUM(budget!B1:B3)', 'Budget', 'Money')).toBe('=Money!A1+SUM(Money!B1:B3)');
  expect(renameSheetInFormula("='Budget'!A1", 'Budget', 'Money')).toBe('=Money!A1');
  expect(renameSheetInFormula('="Budget!A1"&Budget!A1', 'Budget', 'Money')).toBe('="Budget!A1"&Money!A1');
  expect(renameSheetInFormula('=MyBudget!A1+Budget2!A1', 'Budget', 'Money')).toBe('=MyBudget!A1+Budget2!A1');
  expect(renameSheetInFormula('Budget!A1', 'Budget', 'Money')).toBe('Budget!A1');
});

test('US-009: sheet ID rules', () => {
  expect(sheetIdProblem('Budget')).toBeNull();
  expect(sheetIdProblem('Q1_costs')).toBeNull();
  expect(sheetIdProblem('')).not.toBeNull();
  expect(sheetIdProblem('My Budget')).not.toBeNull();
  expect(sheetIdProblem('A1')).not.toBeNull();
  expect(sheetIdProblem('ABC12')).not.toBeNull();
  expect(sheetIdProblem('R1C1')).not.toBeNull();
  expect(sheetIdProblem('true')).not.toBeNull();
  expect(sheetIdProblem('1abc')).not.toBeNull();
});

test('US-009: clipboard text round trips, and pasted formulas stay text', () => {
  const rows = [['1', 'a\tb'], ['say "hi"', 'line1\nline2']];
  expect(parseTsv(toTsv(rows))).toEqual(rows);
  expect(parseTsv('1\t2\r\n3\t4\r\n')).toEqual([['1', '2'], ['3', '4']]);
  expect(pastedRaw('=SUM(A1:A3)')).toBe("'=SUM(A1:A3)");
  expect(pastedRaw("'quoted")).toBe("''quoted");
  expect(pastedRaw('12')).toBe('12');
  const wb = new Workbook([sheet('S', { A1: pastedRaw('=1+1') })]);
  expect(show(wb.value('S', 0, 0)).text).toBe('=1+1');
});

test('US-009: column names and keys', () => {
  expect([colName(0), colName(25), colName(26), colName(701), colName(702)]).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  expect(parseKey('AA10')).toEqual({ row: 9, col: 26 });
});

test('US-009: an error inside a range spreads to the formula using it', () => {
  expect(calc('=SUM(A1:A2)', { A1: '1', A2: '=1/0' })).toBe('#DIV/0!');
  expect(calc('=IFERROR(SUM(A1:A2),0)', { A1: '1', A2: '=1/0' })).toBe('0');
});

test('US-009: SUM and AVERAGE treat text in ranges as Excel does', () => {
  expect(calc('=SUM(A1:A3)', { A1: '1', A2: 'x', A3: 'TRUE' })).toBe('1');
  expect(calc('=SUM(1,TRUE)', {})).toBe('2');
  expect(calc('=AVERAGE(A1:A3)', { A1: '1', A2: 'x', A3: '3' })).toBe('2');
  expect(calc('=AVERAGE(A1:A2)', { A1: 'x' })).toBe('#DIV/0!');
  expect(calc('=SUM(A1:A2)', {})).toBe('0');
});
