-- CreateEnum
CREATE TYPE "LibraryAudience" AS ENUM ('ALL', 'STAFF', 'PROGRAM', 'CLASS');

-- AlterEnum
ALTER TYPE "MediaPurpose" ADD VALUE 'LIBRARY_FILE';

-- CreateTable
CREATE TABLE "LibraryItem" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "kind" "ResourceKind" NOT NULL,
    "assetId" UUID,
    "url" TEXT,
    "categoryId" UUID,
    "subjectId" UUID,
    "languageId" UUID,
    "audience" "LibraryAudience" NOT NULL DEFAULT 'ALL',
    "programId" UUID,
    "classId" UUID,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "downloads" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LibraryItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LibraryItem_assetId_key" ON "LibraryItem"("assetId");

-- CreateIndex
CREATE INDEX "LibraryItem_audience_isPublished_createdAt_idx" ON "LibraryItem"("audience", "isPublished", "createdAt");

-- CreateIndex
CREATE INDEX "LibraryItem_programId_idx" ON "LibraryItem"("programId");

-- CreateIndex
CREATE INDEX "LibraryItem_classId_idx" ON "LibraryItem"("classId");

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "Language"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_programId_fkey" FOREIGN KEY ("programId") REFERENCES "TrainingProgram"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryItem" ADD CONSTRAINT "LibraryItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Admins keep full access: give them the new permission too.
INSERT INTO "RolePermission" ("role", "permission")
SELECT 'ADMIN', p FROM unnest(ARRAY['library.manage']) AS p
WHERE EXISTS (SELECT 1 FROM "RolePermission" WHERE "role" = 'ADMIN')
ON CONFLICT DO NOTHING;
