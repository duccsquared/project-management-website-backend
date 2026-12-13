import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { StatusDTO } from './dto/statuses.dto';
import { BaseRepository } from 'src/common/classes/repository';

@Injectable()
export class StatusRepository extends BaseRepository<StatusDTO> {
  constructor(protected prisma: PrismaService) {
    super(prisma, 'statuses');
  }
}
