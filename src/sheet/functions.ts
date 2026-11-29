// The functions the formula helper offers: every function the spreadsheet is
// tested against (US-009). Other functions the engine knows still work when
// typed; they're just not listed. `args` ending in '...' means the argument
// before it can repeat. Each example is checked against the engine in
// tests/unit/sheet-functions.spec.ts, including `result` where one is given.

export interface FnInfo {
  name: string;
  args: string[];
  desc: string;
  example: string;
  result?: string;
}

export const FUNCTIONS: FnInfo[] = [
  { name: 'ABS', args: ['number'], desc: 'The number without its sign.', example: '=ABS(-4)', result: '4' },
  { name: 'AND', args: ['logical1', '[logical2]', '...'], desc: 'TRUE if every argument is TRUE.', example: '=AND(1>0, 2>1)', result: 'TRUE' },
  { name: 'AVERAGE', args: ['number1', '[number2]', '...'], desc: 'The average of numbers or ranges.', example: '=AVERAGE(2, 4, 9)', result: '5' },
  { name: 'CONCAT', args: ['text1', '[text2]', '...'], desc: 'Joins text together.', example: '=CONCAT("Hello", " ", "there")', result: 'Hello there' },
  { name: 'COUNT', args: ['value1', '[value2]', '...'], desc: 'How many of the values are numbers.', example: '=COUNT(1, "a", 3)', result: '2' },
  { name: 'COUNTA', args: ['value1', '[value2]', '...'], desc: 'How many of the values are not empty.', example: '=COUNTA(1, "a", 3)', result: '3' },
  { name: 'COUNTIF', args: ['range', 'criteria'], desc: 'How many cells in a range meet a condition, e.g. ">10".', example: '=COUNTIF(A1:A10, ">10")' },
  { name: 'DATE', args: ['year', 'month', 'day'], desc: 'A date from a year, month and day.', example: '=DATE(2026, 6, 28)', result: '28 Jun 2026' },
  { name: 'DAY', args: ['date'], desc: 'The day of the month of a date (1 to 31).', example: '=DAY(DATE(2026, 6, 28))', result: '28' },
  { name: 'HLOOKUP', args: ['lookup_value', 'table', 'row_index', '[exact]'], desc: 'Finds a value in the top row of a table and returns one from the row given. Use FALSE for an exact match.', example: '=HLOOKUP("Mar", A1:F2, 2, FALSE)' },
  { name: 'IF', args: ['test', 'value_if_true', '[value_if_false]'], desc: 'One value if the test is TRUE, another if not.', example: '=IF(5>3, "yes", "no")', result: 'yes' },
  { name: 'IFERROR', args: ['value', 'value_if_error'], desc: 'The value, or a fallback if it is an error.', example: '=IFERROR(1/0, "none")', result: 'none' },
  { name: 'INDEX', args: ['range', 'row', '[column]'], desc: 'The value at a row and column of a range.', example: '=INDEX(A1:C5, 2, 3)' },
  { name: 'LEFT', args: ['text', '[count]'], desc: 'The first characters of text.', example: '=LEFT("Spreadsheet", 6)', result: 'Spread' },
  { name: 'LEN', args: ['text'], desc: 'How many characters the text has.', example: '=LEN("hello")', result: '5' },
  { name: 'LOWER', args: ['text'], desc: 'Text in lower case.', example: '=LOWER("HeLLo")', result: 'hello' },
  { name: 'MATCH', args: ['lookup_value', 'range', '[match_type]'], desc: 'The position of a value in a range. Use 0 for an exact match.', example: '=MATCH("pear", A1:A10, 0)' },
  { name: 'MAX', args: ['number1', '[number2]', '...'], desc: 'The largest number.', example: '=MAX(3, 9, 4)', result: '9' },
  { name: 'MID', args: ['text', 'start', 'count'], desc: 'Characters from the middle of text, starting at a position.', example: '=MID("Spreadsheet", 7, 5)', result: 'sheet' },
  { name: 'MIN', args: ['number1', '[number2]', '...'], desc: 'The smallest number.', example: '=MIN(3, 9, 4)', result: '3' },
  { name: 'MOD', args: ['number', 'divisor'], desc: 'The remainder after dividing.', example: '=MOD(10, 3)', result: '1' },
  { name: 'MONTH', args: ['date'], desc: 'The month of a date (1 to 12).', example: '=MONTH(DATE(2026, 6, 28))', result: '6' },
  { name: 'NOT', args: ['logical'], desc: 'TRUE becomes FALSE and FALSE becomes TRUE.', example: '=NOT(1>2)', result: 'TRUE' },
  { name: 'OR', args: ['logical1', '[logical2]', '...'], desc: 'TRUE if any argument is TRUE.', example: '=OR(1>2, 2>1)', result: 'TRUE' },
  { name: 'POWER', args: ['number', 'power'], desc: 'A number raised to a power.', example: '=POWER(2, 10)', result: '1024' },
  { name: 'RIGHT', args: ['text', '[count]'], desc: 'The last characters of text.', example: '=RIGHT("Spreadsheet", 5)', result: 'sheet' },
  { name: 'ROUND', args: ['number', 'digits'], desc: 'A number rounded to a number of decimal places.', example: '=ROUND(3.14159, 2)', result: '3.14' },
  { name: 'ROUNDDOWN', args: ['number', 'digits'], desc: 'A number rounded down, towards zero.', example: '=ROUNDDOWN(3.789, 1)', result: '3.7' },
  { name: 'ROUNDUP', args: ['number', 'digits'], desc: 'A number rounded up, away from zero.', example: '=ROUNDUP(3.123, 1)', result: '3.2' },
  { name: 'SQRT', args: ['number'], desc: 'The square root of a number.', example: '=SQRT(81)', result: '9' },
  { name: 'SUM', args: ['number1', '[number2]', '...'], desc: 'Adds numbers or ranges.', example: '=SUM(1, 2, 3)', result: '6' },
  { name: 'SUMIF', args: ['range', 'criteria', '[sum_range]'], desc: 'Adds the cells that meet a condition, e.g. ">10".', example: '=SUMIF(A1:A10, ">10")' },
  { name: 'TODAY', args: [], desc: "Today's date.", example: '=TODAY()' },
  { name: 'TRIM', args: ['text'], desc: 'Text with extra spaces removed.', example: '=TRIM("  a   b  ")', result: 'a b' },
  { name: 'UPPER', args: ['text'], desc: 'Text in upper case.', example: '=UPPER("hello")', result: 'HELLO' },
  { name: 'VLOOKUP', args: ['lookup_value', 'table', 'column_index', '[exact]'], desc: 'Finds a value in the first column of a table and returns one from the column given. Use FALSE for an exact match.', example: '=VLOOKUP("pear", A1:C10, 2, FALSE)' },
  { name: 'YEAR', args: ['date'], desc: 'The year of a date.', example: '=YEAR(DATE(2026, 6, 28))', result: '2026' }
];

const byName = new Map(FUNCTIONS.map(f => [f.name, f]));
export const findFunction = (name: string) => byName.get(name.toUpperCase());

// "SUMIF(range, criteria, [sum_range])"
export function syntax(f: FnInfo) {
  return `${f.name}(${f.args.join(', ')})`;
}

// Which listed argument the caret is in, for bolding in the hint. Past the end
// of a repeating list it stays on the repeating argument.
export function activeArg(f: FnInfo, index: number): number {
  const n = f.args.length;
  if (!n) return -1;
  if (index < n && f.args[index] !== '...') return index;
  if (f.args[n - 1] === '...') return n - 2;
  return -1;
}

// Functions whose name starts with the typed word, best first.
export function suggest(word: string): FnInfo[] {
  const w = word.toUpperCase();
  if (!w) return [];
  return FUNCTIONS.filter(f => f.name.startsWith(w));
}
