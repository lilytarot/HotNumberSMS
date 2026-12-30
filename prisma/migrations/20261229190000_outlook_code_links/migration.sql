CREATE TABLE "public"."outlook_mailboxes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "created_by_user_id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "display_name" TEXT,
  "refresh_token_encrypted" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'connected',
  "last_synced_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "outlook_mailboxes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "outlook_mailboxes_email_key" ON "public"."outlook_mailboxes"("email");
CREATE INDEX "outlook_mailboxes_status_created_at_idx" ON "public"."outlook_mailboxes"("status", "created_at");
ALTER TABLE "public"."outlook_mailboxes" ADD CONSTRAINT "outlook_mailboxes_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "public"."email_code_links" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "mailbox_id" UUID NOT NULL,
  "token_hash" TEXT NOT NULL,
  "product_label" TEXT NOT NULL,
  "expected_sender" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "code_encrypted" TEXT,
  "code_received_at" TIMESTAMPTZ(6),
  "consumed_at" TIMESTAMPTZ(6),
  "last_checked_at" TIMESTAMPTZ(6),
  CONSTRAINT "email_code_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_code_links_token_hash_key" ON "public"."email_code_links"("token_hash");
CREATE INDEX "email_code_links_mailbox_id_created_at_idx" ON "public"."email_code_links"("mailbox_id", "created_at");
CREATE INDEX "email_code_links_expires_at_consumed_at_idx" ON "public"."email_code_links"("expires_at", "consumed_at");
ALTER TABLE "public"."email_code_links" ADD CONSTRAINT "email_code_links_mailbox_id_fkey" FOREIGN KEY ("mailbox_id") REFERENCES "public"."outlook_mailboxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
