-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "previousStudentNo" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Student_previousStudentNo_key" ON "Student"("previousStudentNo");



-- Short student IDs: PTIH-SH-000125 becomes SH-125. The old ID is kept in "previousStudentNo",
-- where search still finds it.

-- 1. IDs of the usual shape keep their branch code and number, without the first part and the zeros.
WITH parsed AS (
  SELECT "id", "createdAt", "studentNo" AS old,
         substring("studentNo" from '^(?:[A-Z0-9]+-)?([A-Z0-9]{2,6})-[0-9]{1,9}$') AS code,
         substring("studentNo" from '-0*([0-9]{1,9})$') AS num
  FROM "Student"
), short AS (
  SELECT "id", old, code || '-' || (num::bigint)::text AS next,
         row_number() OVER (PARTITION BY code, num::bigint ORDER BY "createdAt", "id") AS n
  FROM parsed
  WHERE code IS NOT NULL AND num IS NOT NULL
)
UPDATE "Student" s
SET "previousStudentNo" = short.old, "studentNo" = short.next
FROM short
WHERE s."id" = short."id" AND short.n = 1 AND short.next <> short.old;

-- 2. Any other ID (another shape, or the same short form twice) gets the next number of its branch.
WITH taken AS (
  SELECT b."id",
         greatest(b."lastStudentNumber", coalesce(max(substring(s."studentNo" from '^[A-Z0-9]+-([0-9]{1,9})$')::bigint), 0)) AS top
  FROM "Branch" b
  LEFT JOIN "Student" s ON s."studentNo" LIKE b."code" || '-%'
  GROUP BY b."id", b."lastStudentNumber"
), leftover AS (
  SELECT s."id", s."studentNo" AS old,
         b."code" || '-' || (taken.top + row_number() OVER (PARTITION BY s."branchId" ORDER BY s."createdAt", s."id"))::text AS next
  FROM "Student" s
  JOIN "Branch" b ON b."id" = s."branchId"
  JOIN taken ON taken."id" = b."id"
  WHERE s."previousStudentNo" IS NULL AND s."studentNo" !~ '^[A-Z0-9]{2,6}-[0-9]{1,9}$'
)
UPDATE "Student" s
SET "previousStudentNo" = leftover.old, "studentNo" = leftover.next
FROM leftover
WHERE s."id" = leftover."id";

-- 3. Each branch continues above the highest number it now holds.
UPDATE "Branch" b
SET "lastStudentNumber" = t.top
FROM (
  SELECT b2."id", max(substring(s."studentNo" from '^[A-Z0-9]+-([0-9]{1,9})$')::int) AS top
  FROM "Branch" b2
  JOIN "Student" s ON s."studentNo" LIKE b2."code" || '-%'
  GROUP BY b2."id"
) t
WHERE b."id" = t."id" AND t.top > b."lastStudentNumber";

-- The first part of the old IDs is no longer used.
DELETE FROM "PlatformSetting" WHERE "key" = 'office.studentNumberPrefix';
