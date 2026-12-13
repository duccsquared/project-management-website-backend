import { Module } from '@nestjs/common';
import { PriorityController } from './priorities.controller';
import { PriorityService } from './priorities.service';
import { PriorityRepository } from './priorities.repository';
import { CoreModule } from '../../core/core.module';

@Module({
  imports: [CoreModule],
  controllers: [PriorityController],
  providers: [PriorityService, PriorityRepository],
  exports: [PriorityService, PriorityRepository],
})
export class PrioritiesModule {}