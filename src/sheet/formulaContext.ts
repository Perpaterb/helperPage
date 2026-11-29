// Reads a formula being typed, at the caret: the word being typed (for
// function suggestions), the function call the caret is inside (for the
// argument hint), and whether a cell reference can go there (for clicking
// cells to insert them).

export interface FormulaContext {
  word: { start: number; end: number; text: string } | null;
  call: { name: string; arg: number } | null;
  canInsertRef: boolean;
}

const IDENT_END = /[A-Za-z_][A-Za-z0-9_.]*$/;
const REF_SLOT = /[=(,:+\-*/^&<>]\s*$/;

export function formulaContext(text: string, caret: number): FormulaContext | null {
  if (!text.startsWith('=')) return null;
  caret = Math.max(1, Math.min(caret, text.length));
  const stack: { name: string | null; arg: number }[] = [];
  let inString = false;
  let i = 1;
  while (i < caret) {
    const ch = text[i];
    if (inString) {
      if (ch === '"') {
        if (text[i + 1] === '"' && i + 1 < caret) i++; // "" is a quote inside text
        else inString = false;
      }
      i++;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "'") {
      // 'Quoted sheet name'!A1: skip the name.
      const close = text.indexOf("'", i + 1);
      if (close === -1 || close >= caret) return { word: null, call: innermost(stack), canInsertRef: false };
      i = close + 1;
      continue;
    } else if (ch === '(') {
      const m = IDENT_END.exec(text.slice(1, i).trimEnd());
      stack.push({ name: m ? m[0].toUpperCase() : null, arg: 0 });
    } else if (ch === ',') {
      if (stack.length) stack[stack.length - 1].arg++;
    } else if (ch === ')') stack.pop();
    i++;
  }

  const before = text.slice(0, caret);
  let word: FormulaContext['word'] = null;
  if (!inString) {
    const m = IDENT_END.exec(before);
    if (m) {
      const start = caret - m[0].length;
      const prev = text[start - 1];
      // Not the column part of Sheet!A1 or $A1, and not the letters of 1E5.
      if (prev !== '!' && prev !== '$' && !/[0-9]/.test(prev)) {
        let end = caret;
        while (end < text.length && /[A-Za-z0-9_.]/.test(text[end])) end++;
        word = { start, end, text: m[0] };
      }
    }
  }
  return { word, call: innermost(stack), canInsertRef: !inString && REF_SLOT.test(before) };
}

// The nearest enclosing call that is a function (not a plain bracket).
function innermost(stack: { name: string | null; arg: number }[]) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const s = stack[i];
    if (s.name) return { name: s.name, arg: s.arg };
  }
  return null;
}
