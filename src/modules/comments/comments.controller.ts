import { Body, Controller, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CommentService } from './comments.service';
import { CommentDTO } from './dto/comments.dto';
import { BaseController } from 'src/common/classes/controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('/comments')
@UseGuards(JwtAuthGuard)
export class CommentController extends BaseController<CommentDTO> {
  constructor(protected readonly service: CommentService, protected prisma: PrismaService) {
    super(service, prisma, 'comments');
  }
}
