import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { QueryDTO } from 'src/common/dto/query.dto';
import {
  buildInclude,
  buildPrismaQuery,
  buildWhere,
  parsePagination,
} from 'src/common/utils/buildPrismaQuery';
import { ModelMeta, getModelMeta } from 'src/common/utils/prismaSchema';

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

  protected constructor(
    protected readonly prisma: PrismaService,
    entityName: string,
  ) {
    // Throws at startup if the name doesn't match a model, instead of
    // failing (or silently falling back) on the first request.
    this.model = getModelMeta(entityName);
  }

  protected get delegate(): PrismaDelegate {
    return (this.prisma as unknown as Record<string, PrismaDelegate>)[this.model.delegate];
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
    return this.delegate.create({ data: this.sanitizeData(data) });
  }

  async update(id: number, data: Partial<T>): Promise<any> {
    // Prisma throws P2025 if the row doesn't exist; PrismaExceptionFilter maps it to a 404.
    return this.delegate.update({ where: { id }, data: this.sanitizeData(data) });
  }

  async updateMany(query: QueryDTO, data: Partial<T>): Promise<any> {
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
   * Keeps only fields Prisma will accept in a write, using the schema:
   * drops relations (need nested connect syntax), the id (belongs in `where`),
   * @updatedAt fields (managed by Prisma), and anything not in the model
   * (computed props the client echoed back). Scalars, enums, Json and scalar
   * lists are kept.
   */
  private sanitizeData(data: Partial<T>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};
    if (data === null || typeof data !== 'object') return sanitized;

    for (const [key, value] of Object.entries(data)) {
      const field = this.model.fields.get(key);
      if (!field || value === undefined) continue;
      if (field.kind === 'object' || field.isId || field.isUpdatedAt) continue;
      sanitized[key] = value;
    }
    return sanitized;
  }
}
