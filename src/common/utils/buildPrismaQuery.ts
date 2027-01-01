/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { BadRequestException } from '@nestjs/common';
import { QueryDTO } from '../dto/query.dto';
import { FieldMeta, ModelMeta, getEnumValues, getModelMeta } from './prismaSchema';

/**
 * Query string grammar
 * --------------------
 *   <path>[$<operator>]=<value>
 *
 *   path      := segment ('.' segment)* '.' field
 *   segment   := relation ['$' (some|every|none)]   (marker only for to-many relations)
 *
 *   ?name$contains=warehouse                 flat filter
 *   ?owner.name$icontains=aria               to-one relation, case-insensitive
 *   ?members.user.name$equals=Aria           to-many relation, defaults to `some`
 *   ?members$none.user.name$equals=Aria      explicit to-many marker
 *   ?id$in=1,2,3   ?done=true   ?createdAt$gte=2026-08-01   ?roleId=null
 *
 *   ?include=owner,members.user              (relations only, max depth 3)
 *   ?sortBy=owner.name&order=desc            (to-one relations only)
 *   ?page=2&limit=20                         (limit capped at 100)
 *
 * Every field, operator and value is validated against the Prisma schema, so
 * mistakes produce a 400 with a useful message rather than a Prisma 500.
 */

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 100;
export const MAX_INCLUDE_DEPTH = 3;

const RESERVED_KEYS = ['page', 'limit', 'sortBy', 'order', 'include'];

// Filtering or sorting on these would leak their contents bit by bit.
const HIDDEN_FIELDS = new Set(['password']);

const TO_MANY_FILTERS = ['some', 'every', 'none'] as const;
type ToManyFilter = (typeof TO_MANY_FILTERS)[number];

const EQUALITY_OPS = ['equals', 'not', 'in', 'notIn'];
const RANGE_OPS = ['lt', 'lte', 'gt', 'gte'];
const TEXT_OPS = ['contains', 'startsWith', 'endsWith'];
// Case-insensitive variants -> Prisma `mode: 'insensitive'` (Postgres/Mongo only).
const INSENSITIVE_OPS: Record<string, string> = {
  icontains: 'contains',
  istartsWith: 'startsWith',
  iendsWith: 'endsWith',
};
const LIST_OPS = new Set(['in', 'notIn']);

const INT_RE = /^-?\d+$/;
const FLOAT_RE = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function fail(message: string): never {
  throw new BadRequestException(message);
}

/* ------------------------------------------------------------------ */
/* Value coercion (driven by the field's real type)                    */
/* ------------------------------------------------------------------ */

function allowedOperators(field: FieldMeta): string[] {
  if (field.isList) return [];
  if (field.kind === 'enum') return EQUALITY_OPS;
  switch (field.type) {
    case 'String':
      return [...EQUALITY_OPS, ...RANGE_OPS, ...TEXT_OPS, ...Object.keys(INSENSITIVE_OPS)];
    case 'Int':
    case 'BigInt':
    case 'Float':
    case 'Decimal':
    case 'DateTime':
      return [...EQUALITY_OPS, ...RANGE_OPS];
    case 'Boolean':
      return ['equals', 'not'];
    default:
      return []; // Json, Bytes, Unsupported, scalar lists
  }
}

function coerceOne(field: FieldMeta, raw: string, key: string): unknown {
  const bad = (expected: string): never =>
    fail(`Invalid value '${raw}' for '${key}': expected ${expected}.`);

  if (field.kind === 'enum') {
    if (!getEnumValues(field.type).has(raw)) {
      return bad(`one of ${[...getEnumValues(field.type)].join(', ')}`);
    }
    return raw;
  }

  switch (field.type) {
    case 'String':
      return raw; // never coerced, so "01234" or "123" stay strings
    case 'Int': {
      const n = Number(raw);
      return INT_RE.test(raw) && Number.isSafeInteger(n) ? n : bad('an integer');
    }
    case 'BigInt':
      return INT_RE.test(raw) ? BigInt(raw) : bad('an integer');
    case 'Float':
      return FLOAT_RE.test(raw) ? Number(raw) : bad('a number');
    case 'Decimal':
      return FLOAT_RE.test(raw) ? raw : bad('a decimal number'); // Prisma accepts strings
    case 'Boolean':
      return raw === 'true' ? true : raw === 'false' ? false : bad("'true' or 'false'");
    case 'DateTime': {
      const d = new Date(raw);
      return Number.isNaN(d.getTime()) ? bad('an ISO-8601 date') : d;
    }
    default:
      return fail(`Field '${key}' (${field.type}) cannot be filtered.`);
  }
}

function parseValue(field: FieldMeta, op: string, raw: unknown, key: string): unknown {
  if (LIST_OPS.has(op)) {
    const items =
      Array.isArray(raw) ? raw : typeof raw === 'string' ? (raw === '' ? [] : raw.split(',')) : null;
    if (!items || items.some((i) => typeof i !== 'string')) {
      return fail(`'${key}' expects a comma-separated list.`);
    }
    return (items as string[]).map((i) => coerceOne(field, i, key));
  }
  if (typeof raw !== 'string') {
    return fail(`'${key}' expects a single value.`);
  }
  // `field=null` / `field$not=null` for nullable fields
  if (raw === 'null' && !field.isRequired && (op === 'equals' || op === 'not')) {
    return null;
  }
  return coerceOne(field, raw, key);
}

function applyOperator(target: Record<string, unknown>, op: string, value: unknown) {
  if (op in INSENSITIVE_OPS) {
    target[INSENSITIVE_OPS[op]] = value;
    target['mode'] = 'insensitive';
  } else {
    target[op] = value;
  }
}

/* ------------------------------------------------------------------ */
/* where                                                               */
/* ------------------------------------------------------------------ */

interface PathStep {
  field: FieldMeta;
  marker?: ToManyFilter;
}

function resolveFilterKey(root: ModelMeta, key: string) {
  const dotted = key.split('.');
  const last = dotted.pop() as string;

  const lastParts = last.split('$');
  if (lastParts.length > 2) fail(`Invalid filter key '${key}'.`);
  const [leafName, op = 'equals'] = lastParts;

  const path: PathStep[] = [];
  let model = root;

  for (const segment of dotted) {
    const parts = segment.split('$');
    if (parts.length > 2) fail(`Invalid relation segment '${segment}' in '${key}'.`);
    const [name, marker] = parts;

    const field = model.fields.get(name);
    if (!field) fail(`Unknown field '${name}' on ${model.name}.`);
    if (field.kind !== 'object') fail(`'${name}' on ${model.name} is not a relation.`);

    let resolved: ToManyFilter | undefined;
    if (field.isList) {
      resolved = (marker ?? 'some') as ToManyFilter;
      if (!TO_MANY_FILTERS.includes(resolved)) {
        fail(`Invalid relation filter '${marker}'. Supported: ${TO_MANY_FILTERS.join(', ')}.`);
      }
    } else if (marker) {
      fail(`'${name}' is a to-one relation; '$${marker}' only applies to to-many relations.`);
    }

    path.push({ field, marker: resolved });
    model = getModelMeta(field.type);
  }

  const leaf = model.fields.get(leafName);
  if (!leaf || HIDDEN_FIELDS.has(leafName)) fail(`Unknown field '${leafName}' on ${model.name}.`);
  if (leaf.kind === 'object') {
    fail(`'${leafName}' on ${model.name} is a relation; filter on one of its fields instead.`);
  }
  const allowed = allowedOperators(leaf);
  if (!allowed.includes(op)) {
    fail(
      allowed.length
        ? `Operator '${op}' is not valid for ${model.name}.${leafName} (${leaf.type}). Allowed: ${allowed.join(', ')}.`
        : `Field ${model.name}.${leafName} (${leaf.type}) cannot be filtered.`,
    );
  }

  return { path, leaf, op };
}

/** Splits pagination/sort/include params from filter params. */
function splitQuery(query: QueryDTO) {
  const params = query as unknown as Record<string, unknown>;
  const filters: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!RESERVED_KEYS.includes(key) && value !== undefined) filters[key] = value;
  }
  return { params, filters };
}

export function buildWhere(modelName: string, query: QueryDTO): Record<string, any> {
  const model = getModelMeta(modelName);
  const { filters } = splitQuery(query);
  const where: Record<string, any> = {};

  for (const [key, raw] of Object.entries(filters)) {
    const { path, leaf, op } = resolveFilterKey(model, key);
    const value = parseValue(leaf, op, raw, key);

    // Every property name written below comes from the Prisma schema, never
    // directly from user input, so this can't be used for prototype pollution.
    let current = where;
    for (const { field, marker } of path) {
      current = current[field.name] ??= {};
      if (marker) current = current[marker] ??= {};
    }
    const leafFilter = (current[leaf.name] ??= {});
    // Repeated keys on the same field merge: ?age$gt=1&age$lt=9 -> { gt, lt }
    applyOperator(leafFilter, op, value);
  }
  return where;
}

/* ------------------------------------------------------------------ */
/* pagination / sort / include                                         */
/* ------------------------------------------------------------------ */

function parseIntParam(value: unknown, name: string, fallback: number, min: number, max: number) {
  if (value === undefined || value === null || value === '') return fallback;
  const n =
    typeof value === 'number' ? value : typeof value === 'string' && INT_RE.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    fail(`'${name}' must be an integer between ${min} and ${max}.`);
  }
  return n;
}

export function parsePagination(query: QueryDTO) {
  const { params } = splitQuery(query);
  const page = parseIntParam(params.page, 'page', 1, 1, Number.MAX_SAFE_INTEGER);
  const limit = parseIntParam(params.limit, 'limit', DEFAULT_LIMIT, 1, MAX_LIMIT);
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

export function buildOrderBy(modelName: string, query: QueryDTO) {
  const model = getModelMeta(modelName);
  const { params } = splitQuery(query);
  const { sortBy, order } = params;

  const direction = order === undefined || order === '' ? 'asc' : order;
  if (direction !== 'asc' && direction !== 'desc') fail("'order' must be 'asc' or 'desc'.");

  const orderBy: Record<string, unknown>[] = [];
  let topLevelSort: string | undefined;

  if (sortBy !== undefined && sortBy !== '') {
    if (typeof sortBy !== 'string') fail("'sortBy' must be a single field.");
    const names = sortBy.split('.');
    let current = model;
    names.forEach((name, i) => {
      const field = current.fields.get(name);
      if (!field || HIDDEN_FIELDS.has(name)) {
        fail(`Cannot sort by '${sortBy}': unknown field '${name}' on ${current.name}.`);
      }
      if (field.isList) fail(`Cannot sort by '${sortBy}': '${name}' is a list.`);
      const isLeaf = i === names.length - 1;
      if (isLeaf && field.kind === 'object') fail(`Cannot sort by relation '${name}'.`);
      if (!isLeaf) {
        if (field.kind !== 'object') fail(`Cannot sort by '${sortBy}': '${name}' is not a relation.`);
        current = getModelMeta(field.type);
      }
    });
    orderBy.push(names.reduceRight<any>((acc, name) => ({ [name]: acc }), direction));
    if (names.length === 1) topLevelSort = names[0];
  }

  // Tie-breaker so pagination is deterministic.
  for (const id of model.idFields) {
    if (id !== topLevelSort) orderBy.push({ [id]: 'asc' });
  }
  return orderBy.length ? orderBy : undefined;
}

export function buildInclude(modelName: string, query: QueryDTO): Record<string, any> | undefined {
  const model = getModelMeta(modelName);
  const { params } = splitQuery(query);
  const include = params.include;

  if (include === undefined || include === '') return undefined;
  if (typeof include !== 'string') fail("'include' must be a comma-separated list.");

  const result: Record<string, any> = {};
  for (const path of include.split(',').map((s) => s.trim()).filter(Boolean)) {
    const names = path.split('.');
    if (names.length > MAX_INCLUDE_DEPTH) {
      fail(`Include '${path}' exceeds the maximum depth of ${MAX_INCLUDE_DEPTH}.`);
    }

    let current = result;
    let currentModel = model;
    names.forEach((name, i) => {
      const field = currentModel.fields.get(name);
      if (!field || field.kind !== 'object') {
        fail(`Cannot include '${path}': '${name}' is not a relation on ${currentModel.name}.`);
      }
      if (i === names.length - 1) {
        current[name] ??= true;
      } else {
        if (current[name] === undefined || current[name] === true) {
          current[name] = { include: {} };
        }
        current = current[name].include;
      }
      currentModel = getModelMeta(field.type);
    });
  }
  return Object.keys(result).length ? result : undefined;
}

/* ------------------------------------------------------------------ */
/* Everything for a findMany                                           */
/* ------------------------------------------------------------------ */

export function buildPrismaQuery(modelName: string, query: QueryDTO) {
  const { skip, take } = parsePagination(query);
  return {
    where: buildWhere(modelName, query),
    include: buildInclude(modelName, query),
    orderBy: buildOrderBy(modelName, query),
    skip,
    take,
  };
}
