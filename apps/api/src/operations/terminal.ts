import { openSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { createInterface, type Interface } from "node:readline/promises";
import { ReadStream, WriteStream } from "node:tty";

/** Who ran a server command, kept as the audit row's authority. */
export const terminalAuthority = () => `${userInfo().username}@${hostname()}`.slice(0, 128);

/**
 * Runs an admin command at an interactive terminal only, never unattended: with no controlling
 * terminal it refuses. Bun --filter pipes package stdio, so the terminal is opened directly.
 */
export async function atTerminal(
  run: (prompt: Interface, write: (text: string) => void) => Promise<void>,
) {
  let input = process.stdin,
    output = process.stdout;
  let terminalInput: ReadStream | undefined, terminalOutput: WriteStream | undefined;
  try {
    if (!input.isTTY) {
      terminalInput = new ReadStream(openSync("/dev/tty", "r"));
      input = terminalInput as typeof process.stdin;
    }
    if (!output.isTTY) {
      terminalOutput = new WriteStream(openSync("/dev/tty", "w"));
      output = terminalOutput as typeof process.stdout;
    }
  } catch {
    terminalInput?.destroy();
    terminalOutput?.destroy();
    process.stderr.write("An interactive controlling terminal is required.\n");
    process.exitCode = 1;
    return;
  }
  const prompt = createInterface({ input, output });
  try {
    await run(prompt, (text) => output.write(text));
  } finally {
    prompt.close();
    terminalInput?.destroy();
    terminalOutput?.destroy();
  }
}
