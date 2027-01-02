-- Phase 2.1.2: enforce registration-reference uniqueness at the database level.
-- PostgreSQL treats NULLs as distinct in unique indexes, so any number of
-- hospitals may keep a NULL (unprovided) registration reference; provided
-- references must be unique. This backs the in-transaction duplicate check
-- in approval provisioning under concurrency (two simultaneous approvals
-- sharing a reference cannot both commit).
CREATE UNIQUE INDEX "Hospital_registrationReference_key" ON "Hospital"("registrationReference");
