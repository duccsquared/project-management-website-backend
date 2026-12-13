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
  isUpdatedAt: boolean;
}

export interface ModelMeta {
  /** Model name as written in schema.prisma, e.g. 'Project' */
  name: string;
  /** Key of the delegate on PrismaClient, e.g. 'project' */
  delegate: string;
  fields: Map<string, FieldMeta>;
  idFields: string[];
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const models = new Map<string, ModelMeta>();
for (const m of Prisma.dmmf.datamodel.models) {
  const fields = new Map<string, FieldMeta>();
  for (const f of m.fields) {
    fields.set(f.name, {
      name: f.name,
      kind: f.kind as FieldKind,
      type: f.type,
      isList: f.isList,
      isRequired: f.isRequired,
      isId: f.isId,
      isUpdatedAt: f.isUpdatedAt ?? false,
    });
  }
  models.set(m.name, {
    name: m.name,
    delegate: lowerFirst(m.name),
    fields,
    idFields: m.fields.filter((f) => f.isId).map((f) => f.name),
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
