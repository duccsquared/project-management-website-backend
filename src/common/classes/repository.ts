import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { QueryDTO } from 'src/common/dto/query.dto';
import {
  buildInclude,
  buildPrismaQuery,
  buildWhere,
  parsePagination,
} from 'src/common/utils/buildPrismaQuery';
import { ModelMeta, getModelMeta } from 'src/common/utils/prismaSchema';
import {
  buildNestedCreate,
  buildNestedSync,
  resolveToManyRelation,
  sanitizeScalarData,
} from 'src/common/utils/nestedWrites';

interface PrismaDelegate {
  findMany(args?: any): Promise<any[]>;
  findUnique(args: any): Promise<any>;
  count(args?: any): Promise<number>;
  create(args: any): Promise<any>;
  update(args: any): Promise<any>;
  updateMany(args: any): Promise<any>;
  delete(args: any): Promise<any>;
  deleteMany(args: any): Promise<any>;
}

export interface Page<R> {
  data: R[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

/**
 * Not decorated with @Injectable(): it takes a plain string, which Nest's DI
 * can't resolve. Subclasses are the injectable ones, e.g.
 *
 *   @Injectable()
 *   export class ProjectsRepository extends BaseRepository<Prisma.ProjectUncheckedCreateInput> {
 *     constructor(prisma: PrismaService) { super(prisma, 'Project'); }
 *   }
 *
 * `entityName` may be the model name ('Project') or delegate name ('project').
 */
export abstract class BaseRepository<T extends object> {
  protected readonly model: ModelMeta;

  /**
   * To-many relations that may be sent as a full list on create/update, e.g.
   *
   *   protected readonly syncableRelations = ['assignments'];
   *
   * The backend then diffs the list against what is stored and applies the
   * creates/updates/deletes itself, in the same query as the parent write.
   * Off by default because "replace the list" deletes rows by design.
   */
  protected readonly syncableRelations: string[] = [];

  protected constructor(
    protected readonly prisma: PrismaService,
    entityName: string,
  ) {
    // Throws at startup if the name doesn't match a model, instead of
    // failing (or silently falling back) on the first request.
    this.model = getModelMeta(entityName);
    // Same idea for the relations a subclass opted into syncing.
    for (const name of this.syncableRelations) {
      resolveToManyRelation(this.model.name, name);
    }
  }

  protected get delegate(): PrismaDelegate {
    return this.delegateOf(this.prisma);
  }

  private delegateOf(client: Prisma.TransactionClient | PrismaService): PrismaDelegate {
    return (client as unknown as Record<string, PrismaDelegate>)[this.model.delegate];
  }

  async getAll(query: QueryDTO): Promise<any[]> {
    return this.delegate.findMany(buildPrismaQuery(this.model.name, query));
  }

  /** Same as getAll, but also returns the total count for pagination UIs. */
  async getPage(query: QueryDTO): Promise<Page<any>> {
    const { page, limit } = parsePagination(query);
    const args = buildPrismaQuery(this.model.name, query);
    const [data, total] = await Promise.all([
      this.delegate.findMany(args),
      this.delegate.count({ where: args.where }),
    ]);
    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async getById(id: number, query: QueryDTO): Promise<any> {
    const record: unknown = await this.delegate.findUnique({
      where: { id },
      include: buildInclude(this.model.name, query),
    });
    if (record === null || record === undefined) {
      throw new NotFoundException(`${this.model.name} ${id} not found`);
    }
    return record;
  }

  async create(data: T): Promise<any> {
    const { scalars, relations } = this.splitData(data as Partial<T>);
    return this.delegate.create({
      data: { ...scalars, ...this.nestedCreate(relations) },
    });
  }

  async update(id: number, data: Partial<T>): Promise<any> {
    const { scalars, relations } = this.splitData(data);

    if (Object.keys(relations).length === 0) {
      // Prisma throws P2025 if the row doesn't exist; PrismaExceptionFilter maps it to a 404.
      return this.delegate.update({ where: { id }, data: scalars });
    }

    // Diffing a relation needs a read before the write, so both go in one
    // transaction to keep a concurrent request from slipping in between.
    return this.prisma.$transaction(async (tx): Promise<unknown> => {
      const nested = await this.nestedSync(tx, id, relations);
      return this.delegateOf(tx).update({
        where: { id },
        data: { ...scalars, ...(nested ?? {}) },
      });
    });
  }

  async updateMany(query: QueryDTO, data: Partial<T>): Promise<any> {
    // Nested writes are not available on updateMany, so only scalars are applied.
    return this.delegate.updateMany({
      where: this.requireFilter(query),
      data: this.sanitizeData(data),
    });
  }

  async delete(id: number): Promise<any> {
    return this.delegate.delete({ where: { id } });
  }

  async deleteMany(query: QueryDTO): Promise<any> {
    return this.delegate.deleteMany({ where: this.requireFilter(query) });
  }

  /** Bulk writes ignore page/limit, so an empty filter would hit every row. */
  private requireFilter(query: QueryDTO) {
    const where = buildWhere(this.model.name, query);
    if (Object.keys(where).length === 0) {
      throw new BadRequestException('Bulk updates/deletes require at least one filter.');
    }
    return where;
  }

  /**
   * Splits a payload into scalar fields and the to-many relations that may be
   * sent as a list. Relations that are not allowed to sync are left out
   * entirely, exactly as before.
   */
  private splitData(data: Partial<T> | null | undefined): {
    scalars: Record<string, unknown>;
    relations: Record<string, unknown>;
  } {
    const scalars = this.sanitizeData(data);
    const relations: Record<string, unknown> = {};
    if (data === null || typeof data !== 'object') return { scalars, relations };

    for (const name of this.syncableRelations) {
      const value = (data as Record<string, unknown>)[name];
      if (value !== undefined) relations[name] = value;
    }
    return { scalars, relations };
  }

  private nestedCreate(relations: Record<string, unknown>): Record<string, unknown> {
    const nested: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(relations)) {
      if (value === null) continue;
      const write = buildNestedCreate(resolveToManyRelation(this.model.name, name), value);
      if (write) nested[name] = write;
    }
    return nested;
  }

  private async nestedSync(
    tx: Prisma.TransactionClient,
    id: number,
    relations: Record<string, unknown>,
  ): Promise<Record<string, unknown> | undefined> {
    const nested: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(relations)) {
      const write =
        value === null
          ? // null clears the relation
            { deleteMany: {} }
          : await buildNestedSync(tx, resolveToManyRelation(this.model.name, name), id, value);
      if (write) nested[name] = write;
    }
    return Object.keys(nested).length ? nested : undefined;
  }

  /**
   * Keeps only fields Prisma will accept in a write, using the schema:
   * drops relations (need nested connect syntax), the id (belongs in `where`),
   * @updatedAt fields (managed by Prisma), and anything not in the model
   * (computed props the client echoed back). Scalars, enums, Json and scalar
   * lists are kept.
   */
  private sanitizeData(data: Partial<T> | null | undefined): Record<string, unknown> {
    return sanitizeScalarData(this.model, data);
  }
}
