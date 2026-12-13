/*
  Warnings:

  - You are about to drop the column `priority` on the `Tasks` table. All the data in the column will be lost.
  - You are about to drop the column `status` on the `Tasks` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Tasks" DROP COLUMN "priority",
DROP COLUMN "status",
ADD COLUMN     "priority_id" INTEGER,
ADD COLUMN     "status_id" INTEGER;

-- CreateTable
CREATE TABLE "Statuses" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "project_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Statuses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Priorities" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "project_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Priorities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Statuses_project_id_idx" ON "Statuses"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "Statuses_project_id_name_key" ON "Statuses"("project_id", "name");

-- CreateIndex
CREATE INDEX "Priorities_project_id_idx" ON "Priorities"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "Priorities_project_id_name_key" ON "Priorities"("project_id", "name");

-- AddForeignKey
ALTER TABLE "Tasks" ADD CONSTRAINT "Tasks_priority_id_fkey" FOREIGN KEY ("priority_id") REFERENCES "Statuses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tasks" ADD CONSTRAINT "Tasks_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "Priorities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Statuses" ADD CONSTRAINT "Statuses_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "Projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Priorities" ADD CONSTRAINT "Priorities_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "Projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
