import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProjectRepository } from './projects.repository';
import { ProjectDTO } from './dto/projects.dto';
import { BaseService } from 'src/common/classes/service';
import { sanitizeScalarData } from 'src/common/utils/nestedWrites';
import { getModelMeta } from 'src/common/utils/prismaSchema';

@Injectable()
export class ProjectService extends BaseService<ProjectDTO> {
  constructor(protected projectRepository: ProjectRepository, protected prisma: PrismaService) {
    super(projectRepository,prisma,'projects');
  }

  async create(data: ProjectDTO): Promise<any> {
    return this.prisma.$transaction(async (tx) => {
      // Scalars only: a nested `owner` write could otherwise create a user
      // whose password never gets hashed.
      const scalars = sanitizeScalarData(getModelMeta('projects'), data) as unknown as ProjectDTO;
      const project = await tx.projects.create({ data: scalars });

      await tx.projectMembers.create({
        data: {
          projectId: project.id,
          userId: project.ownerId,
        },
      });

      return project;
    });
  }
}
