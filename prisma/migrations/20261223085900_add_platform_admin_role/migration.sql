-- Multi-tenancy, step 0: the cross-shop role.
--
-- Deliberately alone in its own migration. Postgres will not let a new
-- enum value be USED in the same transaction that adds it, and the
-- multi-tenancy migration that follows needs 'PLATFORM_ADMIN' in a CHECK
-- constraint. Splitting them is the supported way to do this.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'PLATFORM_ADMIN';
