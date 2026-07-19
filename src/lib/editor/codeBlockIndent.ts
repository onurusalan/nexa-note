/**
 * Pure line-indentation math for code blocks — deliberately separated
 * from any ProseMirror/BlockNote wiring (see `codeBlockIndentExtension.ts`)
 * so the tricky offset arithmetic is unit-testable without a real editor
 * instance. A NexaNote code block is a single BlockNote node whose text
 * content uses literal `"\n"` characters for line breaks (confirmed by
 * `@blocknote/core`'s own `codeBlock` spec, which inserts `"\n"` on
 * Enter) — there is no per-line node structure to walk.
 */

const INDENT = "    "; // 4 spaces — see docs/EDITOR_KEYBOARD_BEHAVIOR.md "Code Block Indentation"

export type IndentDirection = "indent" | "outdent";

export interface IndentLinesResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

function lineStartOffsets(lines: string[]): number[] {
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1; // +1 for the "\n" joining this line to the next
  }
  return starts;
}

function lineIndexForOffset(starts: number[], offset: number): number {
  let index = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] <= offset) index = i;
    else break;
  }
  return index;
}

/**
 * Indents or outdents every line touched by `[selectionStart,
 * selectionEnd]` (a single collapsed cursor touches just its own line)
 * by one `INDENT` (4 spaces), and returns updated selection offsets so
 * the caller can restore a sensible cursor/selection position after
 * replacing the block's text.
 *
 * - **Indent**: prepends `INDENT` to every touched line, unconditionally.
 * - **Outdent**: removes up to `INDENT.length` leading spaces from every
 *   touched line — fewer if the line has less leading whitespace than
 *   that (never removes non-whitespace characters, never goes negative).
 *
 * A selection that ends exactly at the start of a line (e.g. the user
 * selected "line one\n" including the trailing newline but nothing of
 * line two) does not touch that following line — matches the intuitive
 * "I selected one full line" expectation rather than also indenting an
 * unselected empty caret position on the next line.
 */
export function indentCodeLines(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  direction: IndentDirection,
): IndentLinesResult {
  const lines = text.split("\n");
  const starts = lineStartOffsets(lines);

  const firstLine = lineIndexForOffset(starts, selectionStart);
  let lastLine = lineIndexForOffset(starts, selectionEnd);
  if (selectionEnd > selectionStart && lastLine > firstLine && selectionEnd === starts[lastLine]) {
    lastLine -= 1;
  }

  const deltas = new Array<number>(lines.length).fill(0);
  const newLines = lines.map((line, i) => {
    if (i < firstLine || i > lastLine) return line;
    if (direction === "indent") {
      deltas[i] = INDENT.length;
      return INDENT + line;
    }
    const leadingSpaces = /^ {1,4}/.exec(line);
    const removeCount = leadingSpaces ? leadingSpaces[0].length : 0;
    deltas[i] = -removeCount;
    return line.slice(removeCount);
  });

  function adjustOffset(offset: number): number {
    const idx = lineIndexForOffset(starts, offset);
    let delta = 0;
    for (let i = 0; i < idx; i++) delta += deltas[i];
    if (idx >= firstLine && idx <= lastLine) {
      const withinLine = offset - starts[idx];
      if (direction === "indent") {
        delta += INDENT.length;
      } else {
        const removeCount = -deltas[idx];
        delta += -Math.min(removeCount, withinLine);
      }
    }
    return offset + delta;
  }

  return {
    text: newLines.join("\n"),
    selectionStart: adjustOffset(selectionStart),
    selectionEnd: adjustOffset(selectionEnd),
  };
}

export { INDENT as CODE_BLOCK_INDENT };
