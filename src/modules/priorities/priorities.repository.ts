import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PriorityDTO } from './dto/priorities.dto';
import { BaseRepository } from 'src/common/classes/repository';

@Injectable()
export class PriorityRepository extends BaseRepository<PriorityDTO> {
  constructor(protected prisma: PrismaService) {
    super(prisma, 'priorities');
  }
}
