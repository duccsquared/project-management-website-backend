import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CoreModule } from './core/core.module';
import { UsersModule } from './modules/users/users.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ProjectMembersModule } from './modules/projectMembers/projectMembers.module';
import { RolesModule } from './modules/roles/roles.module';
import { StatusesModule } from './modules/statuses/statuses.module';
import { PrioritiesModule } from './modules/priorities/priorities.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TaskAssignmentsModule } from './modules/taskAssignments/taskAssignments.module';
import { TestModule } from './modules/test/test.module';
import { AuthModule } from './modules/auth/auth.module';
import { CommentsModule } from './modules/comments/comments.module';

@Module({
  imports: [CoreModule, AuthModule, TestModule, UsersModule, ProjectsModule, ProjectMembersModule, RolesModule, StatusesModule, PrioritiesModule, TasksModule, TaskAssignmentsModule, CommentsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}