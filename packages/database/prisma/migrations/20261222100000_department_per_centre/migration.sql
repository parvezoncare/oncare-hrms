-- CreateEnum
CREATE TYPE "CentreType" AS ENUM ('HEAD_OFFICE', 'HOSPITAL', 'OTHER');

-- DropForeignKey
ALTER TABLE "Department" DROP CONSTRAINT "Department_parentId_fkey";

-- DropForeignKey
ALTER TABLE "Employment" DROP CONSTRAINT "Employment_departmentId_fkey";

-- DropForeignKey
ALTER TABLE "Employment" DROP CONSTRAINT "Employment_designationId_fkey";

-- DropIndex
DROP INDEX "Department_organizationId_code_key";

-- DropIndex
DROP INDEX "Designation_organizationId_code_key";

-- AlterTable
ALTER TABLE "Centre" ADD COLUMN     "type" "CentreType" NOT NULL DEFAULT 'HOSPITAL';

-- AlterTable
ALTER TABLE "Department" ADD COLUMN     "centreId" UUID NOT NULL;

-- AlterTable
ALTER TABLE "Designation" ADD COLUMN     "departmentId" UUID NOT NULL;

-- AlterTable
ALTER TABLE "Organization" ALTER COLUMN "brandColor" SET DEFAULT '#7126D9';

-- CreateIndex
CREATE UNIQUE INDEX "Department_centreId_code_key" ON "Department"("centreId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Department_id_centreId_key" ON "Department"("id", "centreId");

-- CreateIndex
CREATE UNIQUE INDEX "Designation_departmentId_code_key" ON "Designation"("departmentId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Designation_id_departmentId_key" ON "Designation"("id", "departmentId");

-- AddForeignKey
ALTER TABLE "Employment" ADD CONSTRAINT "Employment_departmentId_centreId_fkey" FOREIGN KEY ("departmentId", "centreId") REFERENCES "Department"("id", "centreId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employment" ADD CONSTRAINT "Employment_designationId_departmentId_fkey" FOREIGN KEY ("designationId", "departmentId") REFERENCES "Designation"("id", "departmentId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_parentId_centreId_fkey" FOREIGN KEY ("parentId", "centreId") REFERENCES "Department"("id", "centreId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Designation" ADD CONSTRAINT "Designation_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

