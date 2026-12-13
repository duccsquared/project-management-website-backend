import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { StatusRepository } from './statuses.repository';
import { StatusDTO } from './dto/statuses.dto';
import { BaseService } from 'src/common/classes/service';

@Injectable()
export class StatusService extends BaseService<StatusDTO> {
  constructor(protected statusRepository: StatusRepository, protected prisma: PrismaService) {
    super(statusRepository,prisma,'statuses');
  }
}
