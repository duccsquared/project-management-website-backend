import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CommentDTO } from './dto/comments.dto';
import { BaseRepository } from 'src/common/classes/repository';

@Injectable()
export class CommentRepository extends BaseRepository<CommentDTO> {
  constructor(protected prisma: PrismaService) {
    super(prisma, 'comments');
  }
}
