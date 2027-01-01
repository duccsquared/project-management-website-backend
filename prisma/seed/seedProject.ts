/**
 * Inserts a procedurally generated project for testing. Run with
 * `npm run seed:project -- --help`.
 */
import { parseArgs } from 'node:util';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  GeneratedProject,
  SEED_EMAIL_DOMAIN,
  SEED_PASSWORD,
  SEED_PROJECT_PREFIX,
  generateProject,
} from './generateProject';
import { hashPassword } from '../../src/common/utils/password';

const HELP = `Usage: npm run seed:project -- [options]

  --seed <n>       Reproduce a previous project (default: random)
  --tasks <n>      Number of tasks, 0-1000 (default: 25)
  --members <n>    Members including the owner, 1-50 (default: 5)
  --owner <email>  Existing account to own the project, so it shows up when you log in
  --dry-run        Insert everything, then roll it back
  --clean          Delete all seeded projects and seeded users
`;

/** Thrown to abort the transaction of a dry run. */
class Rollback extends Error {}

const prisma = new PrismaClient();

function readInt(name: string, value: string, min: number, max: number): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isInteger(number) || number < min || number > max) {
    throw new Error(`--${name} must be a whole number from ${min} to ${max}`);
  }
  return number;
}

/** Name -> id, for the per-project lookup tables. */
const idsByName = (rows: { id: number; name: string }[]) =>
  new Map(rows.map((row) => [row.name, row.id]));

async function insertProject(
  tx: Prisma.TransactionClient,
  plan: GeneratedProject,
  ownerEmail: string | undefined,
) {
  const owner = ownerEmail
    ? await tx.users.findUnique({ where: { email: ownerEmail } })
    : null;
  if (ownerEmail && !owner) throw new Error(`No user with email ${ownerEmail}`);

  // An existing owner takes the place of the first generated user.
  const newUsers = owner ? plan.users.slice(1) : plan.users;
  await tx.users.createMany({
    data: await Promise.all(
      newUsers.map(async (user) => ({ ...user, password: await hashPassword(user.password) })),
    ),
    skipDuplicates: true,
  });
  const found = await tx.users.findMany({
    where: { email: { in: newUsers.map((user) => user.email) } },
  });
  const userIds = plan.users.map((user, i) =>
    i === 0 && owner ? owner.id : found.find((row) => row.email === user.email)!.id,
  );

  const project = await tx.projects.create({
    data: { name: plan.name, description: plan.description, ownerId: userIds[0] },
  });
  const projectId = project.id;

  // `metadata` is left out: Roles has no column for it yet.
  const roleIds = idsByName(
    await tx.roles.createManyAndReturn({
      data: plan.roles.map(({ name, description }) => ({ name, description, projectId })),
    }),
  );
  const statusIds = idsByName(
    await tx.statuses.createManyAndReturn({
      data: plan.statuses.map((name) => ({ name, projectId })),
    }),
  );
  const priorityIds = idsByName(
    await tx.priorities.createManyAndReturn({
      data: plan.priorities.map((name) => ({ name, projectId })),
    }),
  );

  const members = await tx.projectMembers.createManyAndReturn({
    data: userIds.map((userId, i) => ({
      projectId,
      userId,
      roleId: roleIds.get(plan.memberRoles[i]),
    })),
  });
  const memberIds = userIds.map((userId) => members.find((row) => row.userId === userId)!.id);

  const tasks = await tx.tasks.createManyAndReturn({
    data: plan.tasks.map((task) => ({
      projectId,
      name: task.name,
      description: task.description,
      position: task.position,
      dueDate: task.dueDate,
      statusId: task.status ? statusIds.get(task.status) : null,
      priorityId: task.priority ? priorityIds.get(task.priority) : null,
    })),
  });
  const taskIds = new Map(tasks.map((row) => [row.position, row.id]));

  const assignments = plan.tasks.flatMap((task) =>
    task.assignees.map((member) => ({
      taskId: taskIds.get(task.position)!,
      projectMemberId: memberIds[member],
    })),
  );
  const comments = plan.tasks.flatMap((task) =>
    task.comments.map((comment) => ({
      taskId: taskIds.get(task.position)!,
      userId: userIds[comment.member],
      content: comment.content,
    })),
  );
  const attachments = plan.tasks.flatMap((task) =>
    task.attachments.map((fileUrl) => ({ taskId: taskIds.get(task.position)!, fileUrl })),
  );

  await tx.taskAssignments.createMany({ data: assignments });
  await tx.comments.createMany({ data: comments });
  await tx.attachments.createMany({ data: attachments });
  await tx.activityLogs.createMany({
    data: [
      { projectId, userId: userIds[0], actionType: 'project.created' },
      ...tasks.map((task) => ({
        projectId,
        userId: userIds[0],
        taskId: task.id,
        actionType: 'task.created',
        metadata: { name: task.name },
      })),
    ],
  });

  return {
    projectId,
    name: project.name,
    owner: owner?.email ?? plan.users[0].email,
    members: members.length,
    tasks: tasks.length,
    assignments: assignments.length,
    comments: comments.length,
    attachments: attachments.length,
  };
}

async function clean(tx: Prisma.TransactionClient) {
  // Everything inside a project is removed by the schema's cascades.
  const projects = await tx.projects.deleteMany({
    where: { name: { startsWith: SEED_PROJECT_PREFIX } },
  });
  // A seeded user who owns a project you renamed is kept, along with it.
  const users = await tx.users.deleteMany({
    where: { email: { endsWith: `@${SEED_EMAIL_DOMAIN}` }, ownedProjects: { none: {} } },
  });
  return { deletedProjects: projects.count, deletedUsers: users.count };
}

async function main() {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string' },
      tasks: { type: 'string', default: '25' },
      members: { type: 'string', default: '5' },
      owner: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      clean: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return console.log(HELP);

  const seed =
    values.seed === undefined
      ? Math.floor(Math.random() * 1_000_000)
      : readInt('seed', values.seed, 0, 2 ** 31 - 1);
  const plan = values.clean
    ? null
    : generateProject({
        seed,
        tasks: readInt('tasks', values.tasks, 0, 1000),
        members: readInt('members', values.members, 1, 50),
      });

  let result: object | undefined;
  try {
    // One transaction, so a failure never leaves half a project behind.
    await prisma.$transaction(
      async (tx) => {
        result = plan ? await insertProject(tx, plan, values.owner) : await clean(tx);
        if (values['dry-run']) throw new Rollback();
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
    console.log('Dry run: rolled back, nothing was saved.');
  }

  console.log(result);
  if (plan) {
    console.log(`Seed: ${seed}. Password for newly created seed users: ${SEED_PASSWORD}`);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
