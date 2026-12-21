-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "LearningMode" AS ENUM ('IN_PERSON', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "RecordSource" AS ENUM ('SELF', 'STAFF', 'IMPORT');

-- CreateEnum
CREATE TYPE "StudyStatus" AS ENUM ('PENDING', 'ACTIVE', 'ON_BREAK', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentPlan" AS ENUM ('MONTHLY', 'FULL', 'INSTALLMENT');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('PROGRAM_FEE', 'REGISTRATION_FEE', 'OTHER');

-- CreateEnum
CREATE TYPE "FinanceKind" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "SmsKind" AS ENUM ('WELCOME', 'PAYMENT', 'DUE_SOON', 'OVERDUE', 'ACCOUNT_LINK', 'MANUAL');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "staffBranchId" UUID;

-- CreateTable
CREATE TABLE "Branch" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastStudentNumber" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingProgram" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "registrationFeeMinor" INTEGER NOT NULL DEFAULT 0,
    "feeMinor" INTEGER NOT NULL DEFAULT 0,
    "monthlyFeeMinor" INTEGER NOT NULL DEFAULT 0,
    "durationMonths" INTEGER NOT NULL DEFAULT 1,
    "courseId" UUID,
    "selfRegistration" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TrainingProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" UUID NOT NULL,
    "studentNo" TEXT NOT NULL,
    "userId" UUID,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "gender" "Gender",
    "dateOfBirth" DATE,
    "nationality" TEXT,
    "nationalId" TEXT,
    "address" TEXT,
    "branchId" UUID NOT NULL,
    "educationLevelId" UUID,
    "educationNote" TEXT,
    "emergencyName" TEXT,
    "emergencyRelation" TEXT,
    "emergencyPhone" TEXT,
    "learningMode" "LearningMode",
    "hasExperience" BOOLEAN,
    "experienceDetails" TEXT,
    "motivation" TEXT,
    "notes" TEXT,
    "source" "RecordSource" NOT NULL DEFAULT 'STAFF',
    "registeredById" UUID,
    "agreedAt" TIMESTAMPTZ(3),
    "registeredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgramRegistration" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "programId" UUID NOT NULL,
    "status" "StudyStatus" NOT NULL DEFAULT 'PENDING',
    "plan" "PaymentPlan" NOT NULL,
    "totalFeeMinor" INTEGER,
    "installmentCount" INTEGER NOT NULL DEFAULT 1,
    "startDate" DATE NOT NULL,
    "paidMinor" INTEGER NOT NULL DEFAULT 0,
    "balanceMinor" INTEGER,
    "nextDueOn" DATE,
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "progressNote" TEXT,
    "enrollmentId" UUID,
    "openedEnrollment" BOOLEAN NOT NULL DEFAULT false,
    "source" "RecordSource" NOT NULL DEFAULT 'STAFF',
    "registeredById" UUID,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProgramRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationBreak" (
    "id" UUID NOT NULL,
    "registrationId" UUID NOT NULL,
    "startedOn" DATE NOT NULL,
    "endedOn" DATE,

    CONSTRAINT "RegistrationBreak_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentType" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL DEFAULT 'OTHER',
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentPayment" (
    "id" UUID NOT NULL,
    "receiptSeq" SERIAL NOT NULL,
    "studentId" UUID NOT NULL,
    "registrationId" UUID,
    "branchId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "methodId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "paidOn" DATE NOT NULL,
    "forMonth" VARCHAR(7),
    "reference" TEXT,
    "notes" TEXT,
    "receivedById" UUID,
    "requestKey" UUID,
    "legacyId" TEXT,
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" TEXT,
    "voidedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCategory" (
    "id" UUID NOT NULL,
    "kind" "FinanceKind" NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEntry" (
    "id" UUID NOT NULL,
    "kind" "FinanceKind" NOT NULL,
    "categoryId" UUID NOT NULL,
    "branchId" UUID,
    "methodId" UUID,
    "amountMinor" INTEGER NOT NULL,
    "occurredOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "handledBy" TEXT,
    "recordedById" UUID,
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" TEXT,
    "voidedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsTemplate" (
    "kind" "SmsKind" NOT NULL,
    "body" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SmsTemplate_pkey" PRIMARY KEY ("kind")
);

-- CreateTable
CREATE TABLE "SmsMessage" (
    "id" UUID NOT NULL,
    "kind" "SmsKind" NOT NULL,
    "phone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "studentId" UUID,
    "paymentId" UUID,
    "sentById" UUID,
    "dedupeKey" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "SmsMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Branch_name_key" ON "Branch"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_code_key" ON "Branch"("code");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingProgram_name_key" ON "TrainingProgram"("name");

-- CreateIndex
CREATE INDEX "TrainingProgram_courseId_idx" ON "TrainingProgram"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_studentNo_key" ON "Student"("studentNo");

-- CreateIndex
CREATE UNIQUE INDEX "Student_userId_key" ON "Student"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_legacyId_key" ON "Student"("legacyId");

-- CreateIndex
CREATE INDEX "Student_branchId_registeredAt_idx" ON "Student"("branchId", "registeredAt");

-- CreateIndex
CREATE INDEX "Student_registeredAt_idx" ON "Student"("registeredAt");

-- CreateIndex
CREATE INDEX "Student_educationLevelId_idx" ON "Student"("educationLevelId");

-- CreateIndex
CREATE INDEX "Student_phone_idx" ON "Student"("phone");

-- CreateIndex
CREATE INDEX "Student_email_idx" ON "Student"("email");

-- CreateIndex
CREATE INDEX "ProgramRegistration_studentId_idx" ON "ProgramRegistration"("studentId");

-- CreateIndex
CREATE INDEX "ProgramRegistration_programId_status_idx" ON "ProgramRegistration"("programId", "status");

-- CreateIndex
CREATE INDEX "ProgramRegistration_status_nextDueOn_idx" ON "ProgramRegistration"("status", "nextDueOn");

-- CreateIndex
CREATE INDEX "ProgramRegistration_nextDueOn_idx" ON "ProgramRegistration"("nextDueOn");

-- CreateIndex
CREATE INDEX "ProgramRegistration_enrollmentId_idx" ON "ProgramRegistration"("enrollmentId");

-- CreateIndex
CREATE INDEX "RegistrationBreak_registrationId_startedOn_idx" ON "RegistrationBreak"("registrationId", "startedOn");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentType_name_key" ON "PaymentType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_name_key" ON "PaymentMethod"("name");

-- CreateIndex
CREATE UNIQUE INDEX "StudentPayment_receiptSeq_key" ON "StudentPayment"("receiptSeq");

-- CreateIndex
CREATE UNIQUE INDEX "StudentPayment_requestKey_key" ON "StudentPayment"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "StudentPayment_legacyId_key" ON "StudentPayment"("legacyId");

-- CreateIndex
CREATE INDEX "StudentPayment_studentId_paidOn_idx" ON "StudentPayment"("studentId", "paidOn");

-- CreateIndex
CREATE INDEX "StudentPayment_registrationId_idx" ON "StudentPayment"("registrationId");

-- CreateIndex
CREATE INDEX "StudentPayment_branchId_paidOn_idx" ON "StudentPayment"("branchId", "paidOn");

-- CreateIndex
CREATE INDEX "StudentPayment_paidOn_idx" ON "StudentPayment"("paidOn");

-- CreateIndex
CREATE INDEX "StudentPayment_typeId_idx" ON "StudentPayment"("typeId");

-- CreateIndex
CREATE INDEX "StudentPayment_methodId_idx" ON "StudentPayment"("methodId");

-- CreateIndex
CREATE INDEX "StudentPayment_receivedById_idx" ON "StudentPayment"("receivedById");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCategory_kind_name_key" ON "FinanceCategory"("kind", "name");

-- CreateIndex
CREATE INDEX "FinanceEntry_kind_occurredOn_idx" ON "FinanceEntry"("kind", "occurredOn");

-- CreateIndex
CREATE INDEX "FinanceEntry_categoryId_idx" ON "FinanceEntry"("categoryId");

-- CreateIndex
CREATE INDEX "FinanceEntry_branchId_occurredOn_idx" ON "FinanceEntry"("branchId", "occurredOn");

-- CreateIndex
CREATE UNIQUE INDEX "SmsMessage_dedupeKey_key" ON "SmsMessage"("dedupeKey");

-- CreateIndex
CREATE INDEX "SmsMessage_status_createdAt_idx" ON "SmsMessage"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_studentId_createdAt_idx" ON "SmsMessage"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_createdAt_idx" ON "SmsMessage"("createdAt");

-- CreateIndex
CREATE INDEX "User_staffBranchId_idx" ON "User"("staffBranchId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_staffBranchId_fkey" FOREIGN KEY ("staffBranchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingProgram" ADD CONSTRAINT "TrainingProgram_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_educationLevelId_fkey" FOREIGN KEY ("educationLevelId") REFERENCES "EducationLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramRegistration" ADD CONSTRAINT "ProgramRegistration_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramRegistration" ADD CONSTRAINT "ProgramRegistration_programId_fkey" FOREIGN KEY ("programId") REFERENCES "TrainingProgram"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramRegistration" ADD CONSTRAINT "ProgramRegistration_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramRegistration" ADD CONSTRAINT "ProgramRegistration_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationBreak" ADD CONSTRAINT "RegistrationBreak_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "ProgramRegistration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "ProgramRegistration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "PaymentType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsTemplate" ADD CONSTRAINT "SmsTemplate_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "StudentPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One open registration per student and programme. Finished or cancelled ones may be repeated.
CREATE UNIQUE INDEX "ProgramRegistration_open_key" ON "ProgramRegistration"("studentId", "programId") WHERE "status" IN ('PENDING', 'ACTIVE', 'ON_BREAK');

-- One running break per registration.
CREATE UNIQUE INDEX "RegistrationBreak_open_key" ON "RegistrationBreak"("registrationId") WHERE "endedOn" IS NULL;

-- Money rules the application relies on.
ALTER TABLE "StudentPayment" ADD CONSTRAINT "StudentPayment_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "TrainingProgram" ADD CONSTRAINT "TrainingProgram_fees_valid" CHECK ("registrationFeeMinor" >= 0 AND "feeMinor" >= 0 AND "monthlyFeeMinor" >= 0 AND "durationMonths" > 0);
ALTER TABLE "ProgramRegistration" ADD CONSTRAINT "ProgramRegistration_values_valid" CHECK (("totalFeeMinor" IS NULL OR "totalFeeMinor" >= 0) AND "installmentCount" > 0 AND "progressPercent" BETWEEN 0 AND 100);

-- Platforms already running keep full administrator access: the new permissions join the ADMIN role.
-- A new database has no rows yet and receives its defaults from the seed.
INSERT INTO "RolePermission" ("role", "permission")
SELECT 'ADMIN', p FROM unnest(ARRAY['students.manage', 'payments.record', 'payments.void', 'office.manage', 'accounting.manage', 'sms.send', 'sms.manage']) AS p
WHERE EXISTS (SELECT 1 FROM "RolePermission" WHERE "role" = 'ADMIN')
ON CONFLICT DO NOTHING;
