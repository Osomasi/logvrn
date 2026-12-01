import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

/**
 * Yield lines from a readable stream without buffering the whole file.
 *
 * Time: O(n) over bytes read. Space: O(1) auxiliary relative to file size
 * (readline keeps at most one incomplete line buffer).
 */
export async function* linesFromStream(
  stream: Readable,
): AsyncGenerator<string, void, undefined> {
  const rl = createInterface({
    input: stream,
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    yield line;
  }
}

/**
 * Yield lines from an async iterable of string chunks (e.g. tests, pipes).
 * Splits on `\n` / `\r\n` and carries a trailing partial line across chunks.
 *
 * Time: O(n) over total characters. Space: O(L) where L is the longest line.
 */
export async function* linesFromChunks(
  chunks: AsyncIterable<string> | Iterable<string>,
): AsyncGenerator<string, void, undefined> {
  let buffer = "";

  for await (const chunk of chunks) {
    buffer += chunk;
    let newlineIndex = buffer.indexOf("\n");

    while (newlineIndex !== -1) {
      let line = buffer.slice(0, newlineIndex);
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }
      yield line;
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf("\n");
    }
  }

  if (buffer.length > 0) {
    yield buffer;
  }
}
