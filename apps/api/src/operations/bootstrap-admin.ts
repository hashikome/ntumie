import "dotenv/config";
import { PrismaService } from "../database/prisma.service";
import { prepareAdminInvitation } from "./invitations";
import { atTerminal, terminalAuthority } from "./terminal";

// bootstrap-admin EMAIL: the only way to Ntumie's first admin. It invites that address while
// nobody is the admin, and does nothing once someone is (transfer-admin moves the role then).
const [address, ...extra] = process.argv.slice(2);
void atTerminal(async (prompt, write) => {
  if (!address || extra.length) {
    write("Usage: bun run --filter @ntumie/api admin:bootstrap-admin EMAIL\n");
    process.exitCode = 1;
    return;
  }
  const email = address.trim().toLowerCase();
  const prisma = new PrismaService();
  try {
    if (await prisma.teamMember.count({ where: { role: "admin" } })) {
      write("Ntumie has an admin already: nothing to do. transfer-admin EMAIL moves the role.\n");
      return;
    }
    write(`This invites ${email} to be Ntumie's admin.\n`);
    if (
      (await prompt.question("Type the address again to confirm: ")).trim().toLowerCase() !== email
    )
      throw new Error("Cancelled");
    await prepareAdminInvitation(prisma, email, terminalAuthority());
    write("Admin invitation sent and audited. It lasts 7 days.\n");
  } catch (error) {
    process.stderr.write(
      `No invitation sent. ${error instanceof Error && error.message === "Cancelled" ? "The addresses didn't match." : "Check the address and the database."}\n`,
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
});
