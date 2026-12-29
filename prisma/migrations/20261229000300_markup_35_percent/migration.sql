ALTER TABLE "public"."profiles"
ALTER COLUMN "markup_percent" SET DEFAULT 35;

UPDATE "public"."profiles"
SET "markup_percent" = 35;
