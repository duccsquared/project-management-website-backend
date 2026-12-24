import { PrismaService } from '../../../prisma/prisma.service';
import { buildNestedCreate, buildNestedSync, resolveToManyRelation } from './nestedWrites';

/**
 * Stubs only the read the util performs; the nested write itself is asserted
 * on the returned object, so no database is needed.
 */
function prismaWith(existing: Record<string, any>[], delegateName = 'taskAssignments') {
  const calls: any[] = [];
  const prisma = {
    [delegateName]: {
      findMany: (args: any) => {
        calls.push(args);
        return Promise.resolve(existing);
      },
    },
  };
  return { prisma: prisma as unknown as PrismaService, calls };
}

const relation = resolveToManyRelation('Tasks', 'assignments');

describe('resolveToManyRelation', () => {
  it('derives the foreign key and match fields from the schema', () => {
    expect(relation.childModel.name).toBe('TaskAssignments');
    expect(relation.foreignKeyFields).toEqual(['taskId']);
    expect(relation.matchFields).toEqual(['projectMemberId']);
  });

  it('rejects a field that is not a to-many relation', () => {
    expect(() => resolveToManyRelation('Tasks', 'name')).toThrow(/not a to-many relation/);
  });
});

describe('buildNestedCreate', () => {
  it('creates every listed row and drops the parent key', () => {
    const write = buildNestedCreate(relation, [
      { projectMemberId: 3 },
      { projectMemberId: 5, taskId: 999 },
    ]);
    expect(write).toEqual({ create: [{ projectMemberId: 3 }, { projectMemberId: 5 }] });
  });

  it('returns undefined for an empty list', () => {
    expect(buildNestedCreate(relation, [])).toBeUndefined();
  });

  it('rejects a non-array', () => {
    expect(() => buildNestedCreate(relation, { projectMemberId: 3 })).toThrow(/must be an array/);
  });
});

describe('buildNestedSync', () => {
  const existing = [
    { id: 1, taskId: 12, projectMemberId: 3 },
    { id: 2, taskId: 12, projectMemberId: 4 },
  ];

  it('creates only the new rows and deletes only the missing ones', async () => {
    const { prisma, calls } = prismaWith(existing);

    const write = await buildNestedSync(prisma, relation, 12, [
      { projectMemberId: 3 }, // unchanged
      { projectMemberId: 5 }, // new
    ]);

    expect(calls).toEqual([{ where: { taskId: 12 } }]);
    expect(write).toEqual({ create: [{ projectMemberId: 5 }], deleteMany: { id: { in: [2] } } });
  });

  it('updates a row whose extra field changed', async () => {
    // ProjectMembers has an editable scalar next to the unique pair: roleId.
    const members = resolveToManyRelation('Projects', 'members');
    const { prisma } = prismaWith(
      [{ id: 1, projectId: 7, userId: 3, roleId: 2 }],
      'projectMembers',
    );

    const write = await buildNestedSync(prisma, members, 7, [{ userId: 3, roleId: 5 }]);

    expect(write).toEqual({ update: [{ where: { id: 1 }, data: { roleId: 5 } }] });
  });

  it('accepts an id to address a row directly', async () => {
    const { prisma } = prismaWith(existing);

    const write = await buildNestedSync(prisma, relation, 12, [
      { id: 2, projectMemberId: 4 },
    ]);

    expect(write).toEqual({ deleteMany: { id: { in: [1] } } });
  });

  it('does nothing for an identical list', async () => {
    const { prisma } = prismaWith(existing);

    const write = await buildNestedSync(prisma, relation, 12, [
      { projectMemberId: 3 },
      { projectMemberId: 4 },
    ]);

    expect(write).toBeUndefined();
  });

  it('rejects an id that is not linked to the parent', async () => {
    const { prisma } = prismaWith(existing);

    await expect(
      buildNestedSync(prisma, relation, 12, [{ id: 42, projectMemberId: 9 }]),
    ).rejects.toThrow(/not currently linked/);
  });

  it('rejects a row that cannot be identified', async () => {
    const { prisma } = prismaWith(existing);

    await expect(buildNestedSync(prisma, relation, 12, [{}])).rejects.toThrow(
      /needs 'projectMemberId'/,
    );
  });

  it('rejects duplicates in the list', async () => {
    const { prisma } = prismaWith(existing);

    await expect(
      buildNestedSync(prisma, relation, 12, [
        { projectMemberId: 3 },
        { projectMemberId: 3 },
      ]),
    ).rejects.toThrow(/more than once/);
  });
});
