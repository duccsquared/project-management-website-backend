export class TaskDTO {
  id?: number;
  name?: string;
  description?: string;
  statusId?: number;
  priorityId?: number;
  projectId?: number;
  position?: number;
  dueDate?: Date;
  createdAt?: Date;
  assignments?: TaskAssignmentDTO[];
}

export class TaskAssignmentDTO {
  id?: number;
  projectMemberId?: number;
}