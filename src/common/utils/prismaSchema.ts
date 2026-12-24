import { Prisma } from '@prisma/client';
// ^ If you use a custom generator `output`, import Prisma from that path instead.

export type FieldKind = 'scalar' | 'object' | 'enum' | 'unsupported';

export interface FieldMeta {
  name: string;
  kind: FieldKind;
  /** Scalar type ('String', 'Int', ...), enum name, or related model name. */
  type: string;
  isList: boolean;
  isRequired: boolean;
  isId: boolean;
  isUnique: boolean;
  isUpdatedAt: boolean;
  /** Relation name shared by both sides of a relation field. */
  relationName?: string;
  /** Fields stored on THIS model that make up the foreign key. */
  relationFromFields: string[];
  /** Fields referenced on the OTHER model by that foreign key. */
  relationToFields: string[];
}

export interface ModelMeta {
  /** Model name as written in schema.prisma, e.g. 'Project' */
  name: string;
  /** Key of the delegate on PrismaClient, e.g. 'project' */
  delegate: string;
  fields: Map<string, FieldMeta>;
  idFields: string[];
  /**
   * Field groups that identify a row uniquely: the primary key, every
   * single-field `@unique` and every `@@unique([...])` constraint.
   */
  uniqueKeys: string[][];
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const models = new Map<string, ModelMeta>();
for (const m of Prisma.dmmf.datamodel.models) {
  const fieldMetas: FieldMeta[] = m.fields.map((f) => ({
    name: f.name,
    kind: f.kind as FieldKind,
    type: f.type,
    isList: f.isList,
    isRequired: f.isRequired,
    isId: f.isId,
    isUnique: f.isUnique,
    isUpdatedAt: f.isUpdatedAt ?? false,
    relationName: f.relationName,
    relationFromFields: [...(f.relationFromFields ?? [])],
    relationToFields: [...(f.relationToFields ?? [])],
  }));

  const uniqueKeys: string[][] = [];
  const seenKeys = new Set<string>();
  const addKey = (key: string[]) => {
    if (!key.length) return;
    // Key order is irrelevant for uniqueness, so dedupe on the sorted names.
    const signature = [...key].sort().join('\u0000');
    if (seenKeys.has(signature)) return;
    seenKeys.add(signature);
    uniqueKeys.push(key);
  };
  addKey(fieldMetas.filter((f) => f.isId).map((f) => f.name));
  for (const f of fieldMetas) if (f.isUnique) addKey([f.name]);
  for (const key of m.uniqueFields ?? []) addKey([...key]);

  const fields = new Map<string, FieldMeta>();
  for (const f of fieldMetas) fields.set(f.name, f);

  models.set(m.name, {
    name: m.name,
    delegate: lowerFirst(m.name),
    fields,
    idFields: fieldMetas.filter((f) => f.isId).map((f) => f.name),
    uniqueKeys,
  });
}

const enums = new Map<string, Set<string>>();
for (const e of Prisma.dmmf.datamodel.enums) {
  enums.set(e.name, new Set(e.values.map((v) => v.name)));
}

/**
 * Accepts either the model name ('Project') or the delegate name ('project').
 * Throws (a programmer error, not a 400) if the model doesn't exist.
 */
export function getModelMeta(name: string): ModelMeta {
  const meta = models.get(name) ?? models.get(upperFirst(name));
  if (!meta) {
    throw new Error(
      `Unknown Prisma model '${name}'. Known models: ${[...models.keys()].join(', ')}`,
    );
  }
  return meta;
}

export function getEnumValues(enumName: string): Set<string> {
  return enums.get(enumName) ?? new Set();
}
