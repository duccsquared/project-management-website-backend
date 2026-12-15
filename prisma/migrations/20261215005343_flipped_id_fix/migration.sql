-- DropForeignKey
ALTER TABLE "Tasks" DROP CONSTRAINT "Tasks_priority_id_fkey";

-- DropForeignKey
ALTER TABLE "Tasks" DROP CONSTRAINT "Tasks_status_id_fkey";

-- AddForeignKey
ALTER TABLE "Tasks" ADD CONSTRAINT "Tasks_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "Statuses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tasks" ADD CONSTRAINT "Tasks_priority_id_fkey" FOREIGN KEY ("priority_id") REFERENCES "Priorities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
