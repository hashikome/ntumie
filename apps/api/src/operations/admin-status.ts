import "dotenv/config";
import { PrismaService } from "../database/prisma.service";
import { noAdminHint } from "./official-hub";

// admin:status: who Ntumie's admin is, or how to make one. Read-only.
async function main() {
  const prisma = new PrismaService();
  try {
    const admin = await prisma.teamMember.findFirst({
      where: { role: "admin" },
      select: { user: { select: { name: true, email: true, accountState: true } } },
    });
    if (!admin) process.stdout.write(`${noAdminHint}\n`);
    else
      process.stdout.write(
        `admin: ${admin.user.name} <${admin.user.email}>${admin.user.accountState === "active" ? "" : ` (${admin.user.accountState})`}\n`,
      );
  } catch {
    process.stderr.write("Couldn't read the admin. Check the database.\n");
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
void main();
