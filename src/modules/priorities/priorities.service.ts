import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PriorityRepository } from './priorities.repository';
import { PriorityDTO } from './dto/priorities.dto';
import { BaseService } from 'src/common/classes/service';

@Injectable()
export class PriorityService extends BaseService<PriorityDTO> {
  constructor(protected priorityRepository: PriorityRepository, protected prisma: PrismaService) {
    super(priorityRepository,prisma,'priorities');
  }
}
