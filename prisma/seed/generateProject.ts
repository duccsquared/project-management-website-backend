/**
 * Builds a random but reproducible project as plain data. Nothing here touches
 * the database: rows refer to each other by email, name or array index, and
 * seedProject.ts turns those into real ids.
 */

/** Every seeded account and project is marked, so `--clean` can find them. */
export const SEED_EMAIL_DOMAIN = 'seed.taskflow.test';
export const SEED_PROJECT_PREFIX = '[Seed] ';
/** The login password for seeded users. seedProject.ts hashes it before saving. */
export const SEED_PASSWORD = '123456';

/**
 * ASSUMPTION: the real shape of role metadata isn't decided, and the Roles
 * table has no column for it yet, so this is generated but not stored.
 */
export interface RoleMetadata {
  permissions: {
    manageProject: boolean;
    manageMembers: boolean;
    editTasks: boolean;
    comment: boolean;
  };
}

export interface GenerateOptions {
  seed: number;
  /** Total members, including the owner. */
  members: number;
  tasks: number;
}

const FIRST_NAMES = ['Alex', 'Bima', 'Citra', 'Dana', 'Eko', 'Farah', 'Gita', 'Hugo', 'Indra', 'Jules', 'Kira', 'Liam', 'Maya', 'Nadia', 'Omar', 'Priya', 'Jeff', 'Alyssa', 'Clara', 'Darren', 'Jasmine', 'Ned', 'Kyra', 'Fatima', 'Syed', 'Zoe', 'Aaron', 'Mikhail', 'Yvonne'];
const LAST_NAMES = ['Anders', 'Baker', 'Chen', 'Dewi', 'Evans', 'Fischer', 'Garcia', 'Hartono', 'Ito', 'Jansen', 'Khan', 'Lopez', 'Black', 'Fletcher', 'Teele', 'Huang', 'Yang', 'Henderson', 'Ki', 'Beshear', 'Khanna', 'Warren', 'Sanders'];
const ADJECTIVES = ['Amber', 'Brisk', 'Cobalt', 'Quiet', 'Rapid', 'Solar', 'Velvet', 'Northern', 'Southern', 'Golden', 'Auburn', 'Scarlet', 'Midnight'];
const NOUNS = ['Falcon', 'Harbor', 'Lantern', 'Meadow', 'Orbit', 'Summit', 'Compass', 'Reef', 'Field', 'Valley', 'Depth', 'Peak', 'Horizon', 'Canyon', 'Aurora', 'Oasis', 'Pinnacle', 'Crest', 'Haven', 'Vista'];
const PRODUCTS = ['mobile app', 'customer portal', 'marketing site', 'billing service', 'analytics dashboard', 'internal tool', 'API service', 'e-commerce platform', 'social network', 'game engine'];
const VERBS = ['Design', 'Implement', 'Fix', 'Review', 'Test', 'Document', 'Refactor', 'Deploy', 'Optimize', 'Integrate', 'Validate', 'Configure', 'Analyze', 'Research', 'Plan', 'Prototype', 'Update', 'Migrate', 'Automate', 'Monitor'];
const FEATURES = ['login flow', 'search filters', 'email notifications', 'settings page', 'file upload', 'onboarding screens', 'API rate limits', 'dark mode', 'export to CSV', 'audit log', 'payment gateway', 'user profile', 'dashboard widgets', 'real-time chat', 'analytics reports', 'multi-language support', 'push notifications', 'data backup', 'role-based access control', 'two-factor authentication'];
const COMMENTS = ['I can pick this up tomorrow.', 'Blocked until the API is ready.', 'Looks good to me.', 'Can we split this into smaller tasks?', 'Pushed a first draft, please review.', 'Reproduced it on my machine.', 'I think we need to refactor this module.', 'Added some unit tests.', 'Let\'s discuss this in the next stand-up.', 'I\'m not sure about this approach, any suggestions?', 'This might be a duplicate of task #42.', 'Please add more context to the description.', 'I\'ll take care of the documentation.', 'Can we prioritize this for the next sprint?', 'I\'ve updated the dependencies, please check.', 'This is a critical bug, needs immediate attention.', 'I\'ve assigned this to you, please confirm.', 'Let\'s schedule a meeting to go over this.', 'I\'ve added comments inline in the code review.', 'This feature is ready for QA testing.'];

const STATUSES = ['Backlog', 'To Do', 'In Progress', 'In Review', 'Done'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];

const role = (name: string, description: string, [manageProject, manageMembers, editTasks, comment]: boolean[]) => ({
  name,
  description,
  metadata: { permissions: { manageProject, manageMembers, editTasks, comment } } as RoleMetadata,
});

const ROLES = [
  role('Admin', 'Full control of the project.', [true, true, true, true]),
  role('Manager', 'Manages members and tasks.', [false, true, true, true]),
  role('Contributor', 'Works on tasks.', [false, false, true, true]),
  role('Viewer', 'Can read and comment.', [false, false, false, true]),
];

/** mulberry32: a tiny seeded PRNG, so the same seed gives the same project. */
function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
  const chance = (probability: number) => next() < probability;
  const sample = <T>(list: readonly T[], count: number): T[] => {
    const pool = [...list];
    return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(int(0, pool.length - 1), 1)[0]);
  };
  return { int, pick, chance, sample };
}

export function generateProject({ seed, members, tasks }: GenerateOptions) {
  const random = createRandom(seed);
  const DAY = 24 * 60 * 60 * 1000;

  const users = Array.from({ length: members }, (_, i) => {
    const first = random.pick(FIRST_NAMES);
    const last = random.pick(LAST_NAMES);
    return {
      // Seed and index keep addresses unique, and re-running a seed reuses them.
      email: `${first}.${last}.${seed}.${i}@${SEED_EMAIL_DOMAIN}`.toLowerCase(),
      name: `${first} ${last}`,
      password: SEED_PASSWORD,
    };
  });

  // Members are identified by their index in `users`; index 0 is the owner.
  const memberRoles = users.map((_, i) => (i === 0 ? 'Admin' : random.pick(ROLES.slice(1)).name));
  const memberIndexes = users.map((_, i) => i);

  const taskList = Array.from({ length: tasks }, (_, i) => {
    const feature = random.pick(FEATURES);
    return {
      name: `${random.pick(VERBS)} ${feature}`,
      description: random.chance(0.8) ? `Work needed on the ${feature}. Generated test data.` : null,
      position: i + 1,
      // Some tasks have no status, priority or due date, to exercise empty states.
      status: random.chance(0.95) ? random.pick(STATUSES) : null,
      priority: random.chance(0.9) ? random.pick(PRIORITIES) : null,
      dueDate: random.chance(0.75) ? new Date(Date.now() + random.int(-14, 45) * DAY) : null,
      assignees: random.sample(memberIndexes, random.pick([0, 1, 1, 1, 2, 3])),
      comments: Array.from({ length: random.pick([0, 0, 0, 1, 2, 3]) }, () => ({
        member: random.pick(memberIndexes),
        content: random.pick(COMMENTS),
      })),
      attachments: random.chance(0.15)
        ? [`https://files.${SEED_EMAIL_DOMAIN}/${seed}/task-${i + 1}.pdf`]
        : [],
    };
  });

  const product = random.pick(PRODUCTS);
  return {
    name: `${SEED_PROJECT_PREFIX}${random.pick(ADJECTIVES)} ${random.pick(NOUNS)}`,
    description: `Procedurally generated ${product} project (seed ${seed}).`,
    users,
    roles: ROLES,
    memberRoles,
    statuses: STATUSES,
    priorities: PRIORITIES,
    tasks: taskList,
  };
}

export type GeneratedProject = ReturnType<typeof generateProject>;
