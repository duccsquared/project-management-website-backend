import { Body, Controller, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PriorityService } from './priorities.service';
import { PriorityDTO } from './dto/priorities.dto';
import { BaseController } from 'src/common/classes/controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('/priorities')
@UseGuards(JwtAuthGuard)
export class PriorityController extends BaseController<PriorityDTO> {
  constructor(protected readonly service: PriorityService, protected prisma: PrismaService) {
    super(service, prisma, 'priorities');
  }
}
