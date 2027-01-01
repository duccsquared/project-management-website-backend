/**
 * One-off: replaces plain-text passwords in the database with hashes. Safe to
 * re-run, since rows that are already hashed are skipped.
 *
 *   npm run passwords:hash -- --dry-run
 *
 * Run it only once the backend that verifies hashes is deployed: older code
 * compares plain text and would reject every login.
 */
import { PrismaClient } from '@prisma/client';
import { hashPassword, isPasswordHash, verifyPassword } from '../src/common/utils/password';

const prisma = new PrismaClient();

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const users = await prisma.users.findMany({ select: { id: true, password: true } });
  const pending = users.filter((user) => !isPasswordHash(user.password));
  console.log(`${users.length} users, ${pending.length} with a plain-text password.`);
  if (dryRun) return console.log('Dry run: nothing was changed.');

  let updated = 0;
  for (const { id, password } of pending) {
    const hash = await hashPassword(password);
    // The original is unrecoverable once overwritten, so check the hash first.
    if (!(await verifyPassword(password, hash))) throw new Error(`Hash check failed for user ${id}`);
    // Matching on the old value skips anyone who changed it in the meantime.
    const { count } = await prisma.users.updateMany({ where: { id, password }, data: { password: hash } });
    updated += count;
  }
  console.log(`Hashed ${updated} passwords.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
