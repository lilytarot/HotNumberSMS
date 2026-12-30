ALTER TABLE "public"."profiles"
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "suspended_until" TIMESTAMPTZ(6);
