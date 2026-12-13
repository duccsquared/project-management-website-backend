import { Body, Controller, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { StatusService } from './statuses.service';
import { StatusDTO } from './dto/statuses.dto';
import { BaseController } from 'src/common/classes/controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('/statuses')
@UseGuards(JwtAuthGuard)
export class StatusController extends BaseController<StatusDTO> {
  constructor(protected readonly service: StatusService, protected prisma: PrismaService) {
    super(service, prisma, 'statuses');
  }
}
