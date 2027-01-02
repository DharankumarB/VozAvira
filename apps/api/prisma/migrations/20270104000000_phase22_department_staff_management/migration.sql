-- Phase 2.2 — Department & Staff Management
-- Forward-only migration. Preserves every existing row/id. Legacy
-- DepartmentStatus.INACTIVE rows become ARCHIVED (rename is value-level).
-- Normalized department columns are backfilled from existing display values.
-- If legacy data already violates the new normalized uniqueness rules the
-- migration FAILS LOUDLY (no silent merge/rename/delete) — resolve manually.

-- Rename enum value (existing INACTIVE rows become ARCHIVED automatically)
ALTER TYPE "DepartmentStatus" RENAME VALUE 'INACTIVE' TO 'ARCHIVED';

-- CreateEnum
CREATE TYPE "StaffInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- ---------------------------------------------------------------------------
-- Department: normalized identity, code/location, lifecycle metadata
-- ---------------------------------------------------------------------------
ALTER TABLE "Department" ADD COLUMN "normalizedName" TEXT;
ALTER TABLE "Department" ADD COLUMN "code" TEXT;
ALTER TABLE "Department" ADD COLUMN "normalizedCode" TEXT;
ALTER TABLE "Department" ADD COLUMN "location" TEXT;
ALTER TABLE "Department" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Department" ADD COLUMN "createdById" UUID;
ALTER TABLE "Department" ADD COLUMN "archivedById" UUID;
ALTER TABLE "Department" ADD COLUMN "archivedAt" TIMESTAMP(6) WITH TIME ZONE;

-- Backfill normalized values (trim + collapse whitespace + lowercase;
-- codes: trim + uppercase; NULL codes stay NULL). createdById stays NULL for
-- legacy rows: the original creator is unknown and is not fabricated.
UPDATE "Department"
SET "normalizedName" = lower(regexp_replace(btrim("name"), '\s+', ' ', 'g')),
    "normalizedCode" = CASE WHEN "code" IS NULL THEN NULL ELSE upper(btrim("code")) END;

-- Fail loudly on legacy normalized collisions instead of merging silently.
DO $$
DECLARE
  conflict_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO conflict_count FROM (
    SELECT "hospitalId", "normalizedName"
    FROM "Department"
    GROUP BY "hospitalId", "normalizedName"
    HAVING COUNT(*) > 1
  ) conflicts;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'Phase 2.2 migration blocked: % legacy department(s) share a normalized name within one hospital. Resolve manually; nothing was merged, renamed or deleted.', conflict_count;
  END IF;
END $$;

ALTER TABLE "Department" ALTER COLUMN "normalizedName" SET NOT NULL;

-- Replace exact-case uniqueness with normalized uniqueness
DROP INDEX "Department_hospitalId_name_key";
CREATE UNIQUE INDEX "Department_id_hospitalId_key" ON "Department"("id", "hospitalId");
CREATE UNIQUE INDEX "Department_hospitalId_normalizedName_key" ON "Department"("hospitalId", "normalizedName");
CREATE UNIQUE INDEX "Department_hospitalId_normalizedCode_key" ON "Department"("hospitalId", "normalizedCode");
CREATE INDEX "Department_hospitalId_createdAt_idx" ON "Department"("hospitalId", "createdAt");

ALTER TABLE "Department" ADD CONSTRAINT "Department_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Department" ADD CONSTRAINT "Department_archivedById_fkey"
  FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- HospitalMembership: lifecycle version + suspend/revoke metadata
-- (legacy memberships keep their status; lifecycleVersion backfills to 1)
-- ---------------------------------------------------------------------------
ALTER TABLE "HospitalMembership" ADD COLUMN "lifecycleVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "HospitalMembership" ADD COLUMN "suspendedAt" TIMESTAMP(6) WITH TIME ZONE;
ALTER TABLE "HospitalMembership" ADD COLUMN "suspendedById" UUID;
ALTER TABLE "HospitalMembership" ADD COLUMN "revokedAt" TIMESTAMP(6) WITH TIME ZONE;
ALTER TABLE "HospitalMembership" ADD COLUMN "revokedById" UUID;

CREATE UNIQUE INDEX "HospitalMembership_id_hospitalId_key" ON "HospitalMembership"("id", "hospitalId");
CREATE INDEX "HospitalMembership_hospitalId_status_idx" ON "HospitalMembership"("hospitalId", "status");

ALTER TABLE "HospitalMembership" ADD CONSTRAINT "HospitalMembership_suspendedById_fkey"
  FOREIGN KEY ("suspendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HospitalMembership" ADD CONSTRAINT "HospitalMembership_revokedById_fkey"
  FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A REVOKED membership must carry its revocation timestamp (DB integrity,
-- defense-in-depth behind the transactional service checks).
ALTER TABLE "HospitalMembership" ADD CONSTRAINT "HospitalMembership_revokedAt_check"
  CHECK ("status" <> 'REVOKED' OR "revokedAt" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- HospitalStaffInvitation: only SHA-256 token digests are stored.
-- pendingKey is a persisted uniqueness column: '<hospitalId>|<normalized
-- email>|<role>' while PENDING, NULL otherwise. PostgreSQL unique
-- enforcement (not check-then-insert) is the duplicate-pending arbiter.
-- ---------------------------------------------------------------------------
CREATE TABLE "HospitalStaffInvitation" (
    "id" UUID NOT NULL,
    "hospitalId" UUID NOT NULL,
    "invitedEmail" TEXT NOT NULL,
    "normalizedEmail" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL,
    "status" "StaffInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "tokenDigest" BYTEA NOT NULL,
    "pendingKey" TEXT,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "expiresAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    "invitedById" UUID NOT NULL,
    "acceptedById" UUID,
    "acceptedMembershipId" UUID,
    "acceptedAt" TIMESTAMP(6) WITH TIME ZONE,
    "declinedAt" TIMESTAMP(6) WITH TIME ZONE,
    "revokedAt" TIMESTAMP(6) WITH TIME ZONE,
    "revokedById" UUID,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL,

    CONSTRAINT "HospitalStaffInvitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HospitalStaffInvitation_pendingKey_check"
      CHECK (("status" = 'PENDING') = ("pendingKey" IS NOT NULL))
);

CREATE UNIQUE INDEX "HospitalStaffInvitation_tokenDigest_key" ON "HospitalStaffInvitation"("tokenDigest");
CREATE UNIQUE INDEX "HospitalStaffInvitation_pendingKey_key" ON "HospitalStaffInvitation"("pendingKey");
CREATE UNIQUE INDEX "HospitalStaffInvitation_acceptedMembershipId_key" ON "HospitalStaffInvitation"("acceptedMembershipId");
CREATE UNIQUE INDEX "HospitalStaffInvitation_id_hospitalId_key" ON "HospitalStaffInvitation"("id", "hospitalId");
CREATE UNIQUE INDEX "HospitalStaffInvitation_acceptedMembershipId_hospitalId_key" ON "HospitalStaffInvitation"("acceptedMembershipId", "hospitalId");
CREATE INDEX "HospitalStaffInvitation_hospitalId_status_idx" ON "HospitalStaffInvitation"("hospitalId", "status");
CREATE INDEX "HospitalStaffInvitation_hospitalId_normalizedEmail_idx" ON "HospitalStaffInvitation"("hospitalId", "normalizedEmail");
CREATE INDEX "HospitalStaffInvitation_hospitalId_createdAt_idx" ON "HospitalStaffInvitation"("hospitalId", "createdAt");

ALTER TABLE "HospitalStaffInvitation" ADD CONSTRAINT "HospitalStaffInvitation_hospitalId_fkey"
  FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HospitalStaffInvitation" ADD CONSTRAINT "HospitalStaffInvitation_invitedById_fkey"
  FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HospitalStaffInvitation" ADD CONSTRAINT "HospitalStaffInvitation_acceptedById_fkey"
  FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Composite FK: an accepted invitation can only point at a membership of
-- the SAME hospital. NO ACTION (not SET NULL) because hospitalId is part
-- of the pair and NOT NULL; memberships are revoked, never deleted, in 2.2.
ALTER TABLE "HospitalStaffInvitation" ADD CONSTRAINT "HospitalStaffInvitation_acceptedMembershipId_hospitalId_fkey"
  FOREIGN KEY ("acceptedMembershipId", "hospitalId") REFERENCES "HospitalMembership"("id", "hospitalId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Assignment joins. Composite FKs ((membershipId,hospitalId) and
-- (departmentId,hospitalId) -> parent (id,hospitalId)) make cross-tenant
-- assignments impossible at the database level.
-- ---------------------------------------------------------------------------
CREATE TABLE "MembershipDepartment" (
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "hospitalId" UUID NOT NULL,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipDepartment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MembershipDepartment_membershipId_departmentId_key" ON "MembershipDepartment"("membershipId", "departmentId");
CREATE INDEX "MembershipDepartment_departmentId_hospitalId_idx" ON "MembershipDepartment"("departmentId", "hospitalId");
CREATE INDEX "MembershipDepartment_hospitalId_idx" ON "MembershipDepartment"("hospitalId");

ALTER TABLE "MembershipDepartment" ADD CONSTRAINT "MembershipDepartment_membershipId_hospitalId_fkey"
  FOREIGN KEY ("membershipId", "hospitalId") REFERENCES "HospitalMembership"("id", "hospitalId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipDepartment" ADD CONSTRAINT "MembershipDepartment_departmentId_hospitalId_fkey"
  FOREIGN KEY ("departmentId", "hospitalId") REFERENCES "Department"("id", "hospitalId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipDepartment" ADD CONSTRAINT "MembershipDepartment_hospitalId_fkey"
  FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InvitationDepartment" (
    "id" UUID NOT NULL,
    "invitationId" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "hospitalId" UUID NOT NULL,
    "createdAt" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitationDepartment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InvitationDepartment_invitationId_departmentId_key" ON "InvitationDepartment"("invitationId", "departmentId");
CREATE INDEX "InvitationDepartment_departmentId_hospitalId_idx" ON "InvitationDepartment"("departmentId", "hospitalId");
CREATE INDEX "InvitationDepartment_hospitalId_idx" ON "InvitationDepartment"("hospitalId");

ALTER TABLE "InvitationDepartment" ADD CONSTRAINT "InvitationDepartment_invitationId_hospitalId_fkey"
  FOREIGN KEY ("invitationId", "hospitalId") REFERENCES "HospitalStaffInvitation"("id", "hospitalId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvitationDepartment" ADD CONSTRAINT "InvitationDepartment_departmentId_hospitalId_fkey"
  FOREIGN KEY ("departmentId", "hospitalId") REFERENCES "Department"("id", "hospitalId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvitationDepartment" ADD CONSTRAINT "InvitationDepartment_hospitalId_fkey"
  FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
