-- DropIndex
DROP INDEX "academic_classes_instituteId_academicYear_name_section_key";

-- AlterTable
ALTER TABLE "academic_classes" ADD COLUMN     "branchId" TEXT;

-- CreateIndex
CREATE INDEX "academic_classes_branchId_idx" ON "academic_classes"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "academic_classes_instituteId_academicYear_branchId_name_sec_key" ON "academic_classes"("instituteId", "academicYear", "branchId", "name", "section");

-- AddForeignKey
ALTER TABLE "academic_classes" ADD CONSTRAINT "academic_classes_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

