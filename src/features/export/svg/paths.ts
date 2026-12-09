/**
 * PDF path operators to SVG path data (C2 deliverable 4). The PDF writer's paths (`strokePaint`: B7f centrelines and
 * B7g outline refits) are strings of 0.1 pt numbers and `m`, `l`, `c`, `h` operators in y-down note space, the same
 * space and precision as the SVG, so each operator maps to `M`, `L`, `C` or `Z` with its numbers as they are. Any
 * other operator is dropped with its operands. Worker code.
 */

const SVG_COMMAND: Readonly<Record<string, string>> = { m: 'M', l: 'L', c: 'C', h: 'Z' };

export function svgPathData(parts: readonly string[]): string {
  let d = '';
  let operands: string[] = [];
  for (const part of parts) {
    for (const token of part.split(' ')) {
      if (token === '') continue;
      // Operands start with a digit, `-` or `.`; operators with a letter.
      if (token.charCodeAt(0) < 65) {
        operands.push(token);
        continue;
      }
      const command = SVG_COMMAND[token];
      if (command !== undefined) d += command + operands.join(' ');
      operands = [];
    }
  }
  return d;
}
