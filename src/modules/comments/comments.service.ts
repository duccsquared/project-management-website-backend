import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CommentRepository } from './comments.repository';
import { CommentDTO } from './dto/comments.dto';
import { BaseService } from 'src/common/classes/service';

@Injectable()
export class CommentService extends BaseService<CommentDTO> {
  constructor(protected commentRepository: CommentRepository, protected prisma: PrismaService) {
    super(commentRepository,prisma,'comments');
  }
}
