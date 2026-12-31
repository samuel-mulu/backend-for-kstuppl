-- AlterTable
ALTER TABLE "AttendanceMark" ADD COLUMN     "checkInAt" TIMESTAMPTZ(3),
ADD COLUMN     "checkOutAt" TIMESTAMPTZ(3);

