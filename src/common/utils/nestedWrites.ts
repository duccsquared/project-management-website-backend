import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FieldMeta, ModelMeta, getModelMeta } from './prismaSchema';

/**
 * Generic "replace this list" support for to-many relations
 * --------------------------------------------------------
 * The frontend does not need to diff a relation and fire separate
 * create/update/delete requests: it sends the list it wants the relation to
 * have and the backend works out the operations, then applies them as a single
 * atomic nested write on the parent.
 *
 *   PUT /tasks/12
 *   { "name": "Ship it", "assignments": [{ "projectMemberId": 3 },
 *                                        { "projectMemberId": 5 }] }
 *
 * Everything is derived from the Prisma schema (DMMF), so it is not specific
 * to task assignments: it works for any to-many relation whose join/child
 * model has a unique constraint combining the parent foreign key with at least
 * one other field (e.g. `@@unique([taskId, projectMemberId])`).
 *
 * Opt in per repository, because "replace the list" deletes rows by design and
 * you do not want that on every relation of a model:
 *
 *   @Injectable()
 *   export class TaskRepository extends BaseRepository<TaskDTO> {
 *     protected readonly syncableRelations = ['assignments'];
 *     constructor(prisma: PrismaService) { super(prisma, 'Tasks'); }
 *   }
 */

export type Row = Record<string, unknown>;

interface PrismaReadDelegate {
  findMany(args?: any): Promise<Row[]>;
}

export interface ToManyRelation {
  parentModel: ModelMeta;
  /** The list field on the parent, e.g. `Tasks.assignments`. */
  field: FieldMeta;
  childModel: ModelMeta;
  /** The field on the child that owns the foreign key, e.g. `TaskAssignments.task`. */
  backField: FieldMeta;
  /** Scalar columns on the child holding the parent's key, e.g. `['taskId']`. */
  foreignKeyFields: string[];
  /**
   * Child fields that, together with the parent key, identify one row of the
   * relation, e.g. `['projectMemberId']` for `@@unique([taskId, projectMemberId])`.
   */
  matchFields: string[];
}

/**
 * Keeps only fields Prisma will accept in a write, using the schema:
 * drops relations (need nested connect syntax), the id (belongs in `where`),
 * @updatedAt fields (managed by Prisma), and anything not in the model
 * (computed props the client echoed back). Scalars, enums, Json and scalar
 * lists are kept.
 */
export function sanitizeScalarData(model: ModelMeta, data: unknown): Row {
  const sanitized: Row = {};
  if (data === null || typeof data !== 'object') return sanitized;

  for (const [key, value] of Object.entries(data as Row)) {
    const field = model.fields.get(key);
    if (!field || value === undefined) continue;
    if (field.kind === 'object' || field.isId || field.isUpdatedAt) continue;
    sanitized[key] = value;
  }
  return sanitized;
}

function fail(message: string): never {
  throw new BadRequestException(message);
}

/** Resolves the schema facts needed to sync one to-many relation. */
export function resolveToManyRelation(
  parentModelName: string,
  relationFieldName: string,
): ToManyRelation {
  const parentModel = getModelMeta(parentModelName);
  const field = parentModel.fields.get(relationFieldName);

  if (!field) {
    throw new Error(`'${relationFieldName}' is not a field on ${parentModel.name}.`);
  }
  if (field.kind !== 'object' || !field.isList) {
    fail(
      `${parentModel.name}.${relationFieldName} is not a to-many relation, so it cannot be sent as a list.`,
    );
  }

  const childModel = getModelMeta(field.type);
  const backField = [...childModel.fields.values()].find(
    (f) =>
      f.kind === 'object' &&
      f.relationName === field.relationName &&
      f.relationFromFields.length > 0,
  );
  if (!backField) {
    throw new Error(
      `Cannot find the foreign key side of ${parentModel.name}.${relationFieldName}.`,
    );
  }

  const foreignKeyFields = backField.relationFromFields;
  if (foreignKeyFields.length !== 1) {
    throw new Error(
      `Cannot sync ${parentModel.name}.${relationFieldName}: composite foreign keys are not supported.`,
    );
  }

  const key = childModel.uniqueKeys.find(
    (k) =>
      foreignKeyFields.every((c) => k.includes(c)) &&
      k.some((c) => !foreignKeyFields.includes(c)),
  );
  if (!key) {
    throw new Error(
      `Cannot sync ${parentModel.name}.${relationFieldName}: ${childModel.name} needs a unique ` +
        `constraint combining (${foreignKeyFields.join(', ')}) with another field to identify rows.`,
    );
  }

  return {
    parentModel,
    field,
    childModel,
    backField,
    foreignKeyFields,
    matchFields: key.filter((c) => !foreignKeyFields.includes(c)),
  };
}

function requireItems(relation: ToManyRelation, raw: unknown): Row[] {
  if (!Array.isArray(raw)) {
    fail(`'${relation.field.name}' must be an array.`);
  }
  raw.forEach((item, i) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      fail(`'${relation.field.name}[${i}]' must be an object.`);
    }
  });
  return raw as Row[];
}

function tupleKey(row: Row, fields: string[]): string {
  return JSON.stringify(fields.map((f) => row[f] ?? null));
}

/** Stable string form of an id value, so ids can be compared and reported. */
function keyOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value) ?? '';
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date || b instanceof Date) {
    const da = a instanceof Date ? a : new Date(String(a));
    const db = b instanceof Date ? b : new Date(String(b));
    return (
      !Number.isNaN(da.getTime()) &&
      !Number.isNaN(db.getTime()) &&
      da.getTime() === db.getTime()
    );
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

/** Nested write for a brand new parent: `{ create: [...] }`. */
export function buildNestedCreate(relation: ToManyRelation, raw: unknown): Row | undefined {
  const items = requireItems(relation, raw);
  if (!items.length) return undefined;

  const parentKey = relation.foreignKeyFields[0];

  const create = items.map((item) => {
    const payload = sanitizeScalarData(relation.childModel, item);
    // The parent link is implied by the nested write.
    delete payload[parentKey];
    return payload;
  });

  return { create };
}

/**
 * Nested write that turns the child rows of `parentId` into exactly `raw`:
 * rows that are missing get created, rows that changed get updated, rows that
 * are no longer listed get deleted.
 *
 * Returns `undefined` when the payload is empty (nothing to do).
 */
export async function buildNestedSync(
  prisma: Prisma.TransactionClient,
  relation: ToManyRelation,
  parentId: number,
  raw: unknown,
): Promise<Row | undefined> {
  const items = requireItems(relation, raw);
  const parentKey = relation.foreignKeyFields[0];
  const idField =
    relation.childModel.idFields.length === 1 ? relation.childModel.idFields[0] : undefined;

  const delegate = (prisma as unknown as Record<string, PrismaReadDelegate>)[
    relation.childModel.delegate
  ];
  const existing = await delegate.findMany({ where: { [parentKey]: parentId } });

  const byId = new Map<string, Row>();
  const byMatch = new Map<string, Row>();
  for (const row of existing) {
    if (idField) byId.set(keyOf(row[idField]), row);
    byMatch.set(tupleKey(row, relation.matchFields), row);
  }

  const claimed = new Set<Row>();
  const create: Row[] = [];
  const update: Row[] = [];

  items.forEach((item, i) => {
    const payload = sanitizeScalarData(relation.childModel, item);
    delete payload[parentKey];

    let target: Row | undefined;
    if (idField && item[idField] !== undefined) {
      target = byId.get(keyOf(item[idField]));
      if (!target) {
        fail(
          `${relation.childModel.name} ${keyOf(item[idField])} is not currently linked to ` +
            `${relation.parentModel.name} ${parentId}.`,
        );
      }
    } else {
      const missing = relation.matchFields.filter((f) => payload[f] === undefined);
      if (missing.length) {
        fail(
          `'${relation.field.name}[${i}]' needs ${missing.map((f) => `'${f}'`).join(', ')} ` +
            `to identify the row.`,
        );
      }
      target = byMatch.get(tupleKey(payload, relation.matchFields));
    }

    if (!target) {
      create.push(payload);
      return;
    }

    if (claimed.has(target)) {
      fail(
        `'${relation.field.name}' lists ${relation.childModel.name} ` +
          `${idField ? keyOf(target[idField]) : tupleKey(target, relation.matchFields)} more than once.`,
      );
    }
    claimed.add(target);

    const changed: Row = {};
    for (const [key, value] of Object.entries(payload)) {
      if (!sameValue(value, target[key])) changed[key] = value;
    }
    if (Object.keys(changed).length) {
      if (!idField) {
        throw new Error(
          `Cannot update ${relation.childModel.name} through ${relation.parentModel.name}.${relation.field.name}: no single-field id.`,
        );
      }
      update.push({ where: { [idField]: target[idField] }, data: changed });
    }
  });

  const remove = existing.filter((row) => !claimed.has(row));
  const write: Row = {};

  if (create.length) write.create = create;
  if (update.length) write.update = update;
  if (remove.length) {
    const [matchField] = relation.matchFields;
    if (idField) {
      write.deleteMany = { [idField]: { in: remove.map((row) => row[idField]) } };
    } else if (relation.matchFields.length === 1) {
      write.deleteMany = { [matchField]: { in: remove.map((row) => row[matchField]) } };
    } else {
      throw new Error(
        `Cannot delete ${relation.childModel.name} through ${relation.parentModel.name}.${relation.field.name}: no single-field id.`,
      );
    }
  }

  return Object.keys(write).length ? write : undefined;
}
