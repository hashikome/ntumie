import "dotenv/config";
import { PrismaService } from "../database/prisma.service";
import { AdminTransferRefused, transferAdmin } from "./admin-transfer";
import { atTerminal, terminalAuthority } from "./terminal";

// transfer-admin EMAIL: the admin role and the ntumie. hub move to someone on the team whose
// sign-in is set up. Only here, at the server; never in the interface.
const [address, ...extra] = process.argv.slice(2);
void atTerminal(async (prompt, write) => {
  if (!address || extra.length) {
    write("Usage: bun run --filter @ntumie/api admin:transfer-admin EMAIL\n");
    process.exitCode = 1;
    return;
  }
  const email = address.trim().toLowerCase();
  const prisma = new PrismaService();
  try {
    write(
      `This makes ${email} Ntumie's admin, with the ntumie. hub. The current admin stays on the team as a manager and is signed out.\n`,
    );
    if (
      (await prompt.question("Type the address again to confirm: ")).trim().toLowerCase() !== email
    )
      throw new Error("Cancelled");
    const moved = await transferAdmin(prisma, email, terminalAuthority());
    write(
      moved ? "Admin role moved and audited.\n" : "They're the admin already: nothing changed.\n",
    );
  } catch (error) {
    process.stderr.write(
      `Nothing changed. ${error instanceof AdminTransferRefused ? error.message : "Check the confirmation and the database."}\n`,
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
});
