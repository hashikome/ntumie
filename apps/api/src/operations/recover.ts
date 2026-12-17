import "dotenv/config";
import { openSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { createInterface } from "node:readline/promises";
import { ReadStream, WriteStream } from "node:tty";
import { PrismaService } from "../database/prisma.service";
import { prepareAdminInvitation } from "./invitations";
import { officialAccount } from "./official-guides";

// Emergency recovery re-sends the ntumie. account's admin invitation, never a grant and never to
// another address: the one admin is that account.
async function main() {
  const extra = process.argv.slice(2);
  let input = process.stdin,
    output = process.stdout;
  let terminalInput: ReadStream | undefined, terminalOutput: WriteStream | undefined;
  try {
    // Bun --filter pipes package stdio. Read confirmation directly from the
    // controlling terminal so filters work without allowing unattended grants.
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
  if (extra.length) {
    process.stderr.write(
      "Usage: bun run --filter @ntumie/api admin:recover (interactive terminal required)\n",
    );
    terminalInput?.destroy();
    terminalOutput?.destroy();
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaService();
  const prompt = createInterface({ input, output });
  try {
    output.write(
      `Recovery re-sends the admin invitation to the ntumie. account (${officialAccount.email}), only when no active admin exists.\n`,
    );
    if (
      (await prompt.question("Retype that address to confirm: ")).trim().toLowerCase() !==
      officialAccount.email
    )
      throw new Error("Cancelled");
    await prepareAdminInvitation(
      prisma,
      officialAccount.email,
      true,
      `${userInfo().username}@${hostname()}`.slice(0, 128),
    );
    output.write("Admin invitation queued and audited.\n");
  } catch {
    process.stderr.write(
      "Invitation not created. Check the confirmation, the database and that no admin is active.\n",
    );
    process.exitCode = 1;
  } finally {
    prompt.close();
    terminalInput?.destroy();
    terminalOutput?.destroy();
    await prisma.$disconnect();
  }
}
void main();
