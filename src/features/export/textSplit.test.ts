import { describe, expect, it } from 'vitest';
import { splitRunText } from './textSplit';

/** 10 pt per character. */
const measure = (s: string): number => Array.from(s).length * 10;

describe('splitRunText (B7 item 9)', () => {
  it('returns the whole text for one box', () => {
    expect(splitRunText('one two', [10], measure)).toEqual(['one two']);
    expect(splitRunText('one two', [], measure)).toEqual(['one two']);
  });

  it('breaks after whitespace when it can and the last box takes the rest', () => {
    expect(splitRunText('one two three', [70, 70], measure)).toEqual(['one two ', 'three']);
    expect(splitRunText('aa bb cc dd', [50, 30, 10], measure)).toEqual(['aa bb ', 'cc ', 'dd']);
  });

  it('breaks inside a word when it must and never leaves a box empty while text remains', () => {
    expect(splitRunText('abcdefgh', [40, 40], measure)).toEqual(['abcd', 'efgh']);
    expect(splitRunText('abc', [0, 100], measure)).toEqual(['a', 'bc']);
  });

  it('keeps surrogate pairs whole', () => {
    expect(splitRunText('😀😀😀', [20, 20], measure)).toEqual(['😀😀', '😀']);
  });
});
