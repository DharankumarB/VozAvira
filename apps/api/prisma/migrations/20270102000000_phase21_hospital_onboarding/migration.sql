-- VozAvira Phase 2.1 — hospital onboarding & organization lifecycle.
-- Forward-only, additive migration. Existing Phase 1 tables/data are
-- preserved untouched; every new Hospital column is nullable (or defaulted)
-- so legacy hospitals keep their exact values — no organization types,
-- approvals or history are fabricated for them. Hand-authored to Prisma
-- migration conventions; CI validates with `prisma migrate deploy` +
-- `prisma migrate diff` (see docs/DATABASE_SCHEMA.md).

-- CreateEnum
CREATE TYPE "OrganizationType" AS ENUM ('GENERAL_HOSPITAL', 'MULTISPECIALITY_HOSPITAL', 'SPECIALTY_HOSPITAL', 'INDEPENDENT_CLINIC', 'DENTAL_CLINIC', 'DIAGNOSTIC_CENTRE', 'OTHER');

-- CreateEnum
CREATE TYPE "HospitalApplicationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Hospital" ADD COLUMN     "organizationType" "OrganizationType",
ADD COLUMN     "otherTypeDescription" TEXT,
ADD COLUMN     "addressLine1" TEXT,
ADD COLUMN     "addressLine2" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "stateRegion" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "website" TEXT,
ADD COLUMN     "registrationReference" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "onboardingSource" TEXT,
ADD COLUMN     "approvedAt" TIMESTAMP(6) WITH TIME ZONE,
ADD COLUMN     "approvedById" UUID,
ADD COLUMN     "statusChangedAt" TIMESTAMP(6) WITH TIME ZONE,
ADD COLUMN     "statusChangedById" UUID,
ADD COLUMN     "lifecycleVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "previousState" TEXT,
ADD COLUMN     "newState" TEXT,
ADD COLUMN     "reason" TEXT;

-- CreateTable
CREATE TABLE "HospitalApplication" (
    "id" UUID NOT NULL,
    "applicantId" UUID NOT NULL,
    "organizationName" TEXT NOT NULL,
    "organizationType" "OrganizationType" NOT NULL,
    "otherTypeDescription" TEXT,
    "contactPersonName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "city" TEXT,
    "stateRegion" TEXT,
    "postalCode" TEXT,
    "country" TEXT,
    "timeZone" TEXT,
    "website" TEXT,
    "registrationReference" TEXT,
    "description" TEXT,
    "status" "HospitalApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMP(6) WITH TIME ZONE,
    "reviewedAt" TIMESTAMP(6) WITH TIME ZONE,
    "reviewerId" UUID,
    "createdHospitalId" UUID,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL,

    CONSTRAINT "HospitalApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HospitalApplicationEvent" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "previousStatus" "HospitalApplicationStatus",
    "newStatus" "HospitalApplicationStatus" NOT NULL,
    "actorId" UUID,
    "message" TEXT,
    "internalNote" TEXT,
    "version" INTEGER NOT NULL,
    "correlationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HospitalApplicationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HospitalApplicationRevision" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "organizationName" TEXT NOT NULL,
    "organizationType" "OrganizationType" NOT NULL,
    "otherTypeDescription" TEXT,
    "contactPersonName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "city" TEXT NOT NULL,
    "stateRegion" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "website" TEXT,
    "registrationReference" TEXT,
    "description" TEXT,
    "submittedAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HospitalApplicationRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HospitalLifecycleEvent" (
    "id" UUID NOT NULL,
    "hospitalId" UUID NOT NULL,
    "previousStatus" "HospitalStatus" NOT NULL,
    "newStatus" "HospitalStatus" NOT NULL,
    "actorId" UUID,
    "reason" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HospitalLifecycleEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HospitalApplication_createdHospitalId_key" ON "HospitalApplication"("createdHospitalId");

-- CreateIndex
CREATE INDEX "HospitalApplication_applicantId_createdAt_idx" ON "HospitalApplication"("applicantId", "createdAt");

-- CreateIndex
CREATE INDEX "HospitalApplication_status_submittedAt_idx" ON "HospitalApplication"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "HospitalApplication_status_createdAt_idx" ON "HospitalApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "HospitalApplication_reviewerId_idx" ON "HospitalApplication"("reviewerId");

-- CreateIndex
CREATE INDEX "HospitalApplicationEvent_applicationId_createdAt_idx" ON "HospitalApplicationEvent"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "HospitalApplicationEvent_actorId_idx" ON "HospitalApplicationEvent"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "HospitalApplicationRevision_applicationId_revisionNumber_key" ON "HospitalApplicationRevision"("applicationId", "revisionNumber");

-- CreateIndex
CREATE INDEX "HospitalApplicationRevision_applicationId_createdAt_idx" ON "HospitalApplicationRevision"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "HospitalLifecycleEvent_hospitalId_createdAt_idx" ON "HospitalLifecycleEvent"("hospitalId", "createdAt");

-- CreateIndex
CREATE INDEX "HospitalLifecycleEvent_createdAt_idx" ON "HospitalLifecycleEvent"("createdAt");

-- CreateIndex
CREATE INDEX "Hospital_organizationType_idx" ON "Hospital"("organizationType");

-- CreateIndex
CREATE INDEX "Hospital_approvedById_idx" ON "Hospital"("approvedById");

-- CreateIndex
CREATE INDEX "Hospital_statusChangedById_idx" ON "Hospital"("statusChangedById");

-- AddForeignKey
ALTER TABLE "Hospital" ADD CONSTRAINT "Hospital_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hospital" ADD CONSTRAINT "Hospital_statusChangedById_fkey" FOREIGN KEY ("statusChangedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplication" ADD CONSTRAINT "HospitalApplication_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplication" ADD CONSTRAINT "HospitalApplication_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplication" ADD CONSTRAINT "HospitalApplication_createdHospitalId_fkey" FOREIGN KEY ("createdHospitalId") REFERENCES "Hospital"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplicationEvent" ADD CONSTRAINT "HospitalApplicationEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "HospitalApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplicationEvent" ADD CONSTRAINT "HospitalApplicationEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalApplicationRevision" ADD CONSTRAINT "HospitalApplicationRevision_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "HospitalApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalLifecycleEvent" ADD CONSTRAINT "HospitalLifecycleEvent_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HospitalLifecycleEvent" ADD CONSTRAINT "HospitalLifecycleEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
