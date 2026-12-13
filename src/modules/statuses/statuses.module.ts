import { Module } from '@nestjs/common';
import { StatusController } from './statuses.controller';
import { StatusService } from './statuses.service';
import { StatusRepository } from './statuses.repository';
import { CoreModule } from '../../core/core.module';

@Module({
  imports: [CoreModule],
  controllers: [StatusController],
  providers: [StatusService, StatusRepository],
  exports: [StatusService, StatusRepository],
})
export class StatusesModule {}