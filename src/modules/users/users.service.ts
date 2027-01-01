import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { UserRepository } from './users.repository';
import { UserDTO } from './dto/users.dto';
import { BaseService } from 'src/common/classes/service';
import { QueryDTO } from 'src/common/dto/query.dto';
import { hashPassword } from 'src/common/utils/password';

@Injectable()
export class UserService extends BaseService<UserDTO> {
  constructor(protected userRepository: UserRepository, protected prisma: PrismaService) {
    super(userRepository,prisma,'users');
  }

  async create(data: UserDTO): Promise<any> {
    return super.create({ ...data, password: await this.hash(data.password) });
  }

  async update(id: number, data: UserDTO): Promise<any> {
    if (data.password === undefined) return super.update(id, data);
    return super.update(id, { ...data, password: await this.hash(data.password) });
  }

  async updateMany(query: QueryDTO, data: UserDTO): Promise<any> {
    if (data.password !== undefined) {
      throw new BadRequestException('Passwords can only be changed one user at a time.');
    }
    return super.updateMany(query, data);
  }

  /** Same minimum length as registration. */
  private hash(password: unknown): Promise<string> {
    if (typeof password !== 'string' || password.length < 6) {
      throw new BadRequestException('password must be a string of at least 6 characters');
    }
    return hashPassword(password);
  }
}
