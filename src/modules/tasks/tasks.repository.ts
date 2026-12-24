import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { TaskDTO } from './dto/tasks.dto';
import { BaseRepository } from 'src/common/classes/repository';

@Injectable()
export class TaskRepository extends BaseRepository<TaskDTO> {
  /**
   * `assignments` may be sent as a full list on create/update; the base
   * repository diffs it against what is stored and applies the creates,
   * updates and deletes in the same query as the task write.
   */
  protected readonly syncableRelations = ['assignments'];

  constructor(protected prisma: PrismaService) {
    super(prisma, 'tasks');
  }
}
