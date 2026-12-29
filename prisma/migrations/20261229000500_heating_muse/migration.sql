-- AlterTable
ALTER TABLE "public"."pix_payments" ADD COLUMN     "heating_plan_id" TEXT,
ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT 'topup',
ADD COLUMN     "subscription_id" UUID;

-- CreateTable
CREATE TABLE "public"."heating_plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "price_cents" BIGINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "heating_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."heating_subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "plan_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'awaiting_payment',
    "duration_days" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "heating_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."recipient_numbers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "country_code" VARCHAR(2) NOT NULL,
    "country_name" TEXT NOT NULL,
    "phone_e164" TEXT NOT NULL,
    "consent_accepted_at" TIMESTAMPTZ(6) NOT NULL,
    "consent_text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "last_message_at" TIMESTAMPTZ(6),
    "total_messages_sent" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "recipient_numbers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."recipient_number_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "recipient_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "old_phone" TEXT NOT NULL,
    "new_phone" TEXT NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipient_number_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."sender_instances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_by_user_id" UUID NOT NULL,
    "provider_name" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "country_code" VARCHAR(2) NOT NULL,
    "language" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "connected_phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'aguardando_qr',
    "daily_limit" INTEGER NOT NULL DEFAULT 50,
    "sends_paused" BOOLEAN NOT NULL DEFAULT false,
    "last_activity_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sender_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."heating_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sender_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "idempotency_key" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "heating_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."heating_inbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sender_id" UUID NOT NULL,
    "recipient_id" UUID,
    "external_message_id" TEXT,
    "from_e164" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acked_at" TIMESTAMPTZ(6),

    CONSTRAINT "heating_inbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."heating_opt_outs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sender_id" UUID NOT NULL,
    "phone_e164" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'user_request',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "heating_opt_outs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."muse_api_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),

    CONSTRAINT "muse_api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."muse_api_rate_limits" (
    "api_key_id" UUID NOT NULL,
    "window_at" TIMESTAMPTZ(6) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "muse_api_rate_limits_pkey" PRIMARY KEY ("api_key_id","window_at")
);

-- CreateTable
CREATE TABLE "public"."heating_audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "heating_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "heating_subscriptions_user_id_status_expires_at_idx" ON "public"."heating_subscriptions"("user_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "heating_subscriptions_status_expires_at_idx" ON "public"."heating_subscriptions"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "recipient_numbers_subscription_id_key" ON "public"."recipient_numbers"("subscription_id");

-- CreateIndex
CREATE INDEX "recipient_numbers_status_phone_e164_idx" ON "public"."recipient_numbers"("status", "phone_e164");

-- CreateIndex
CREATE UNIQUE INDEX "recipient_numbers_user_id_phone_e164_key" ON "public"."recipient_numbers"("user_id", "phone_e164");

-- CreateIndex
CREATE INDEX "recipient_number_changes_recipient_id_changed_at_idx" ON "public"."recipient_number_changes"("recipient_id", "changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "sender_instances_provider_name_key" ON "public"."sender_instances"("provider_name");

-- CreateIndex
CREATE INDEX "sender_instances_status_sends_paused_idx" ON "public"."sender_instances"("status", "sends_paused");

-- CreateIndex
CREATE UNIQUE INDEX "heating_messages_idempotency_key_key" ON "public"."heating_messages"("idempotency_key");

-- CreateIndex
CREATE INDEX "heating_messages_status_next_attempt_at_created_at_idx" ON "public"."heating_messages"("status", "next_attempt_at", "created_at");

-- CreateIndex
CREATE INDEX "heating_messages_sender_id_sent_at_idx" ON "public"."heating_messages"("sender_id", "sent_at");

-- CreateIndex
CREATE INDEX "heating_inbox_events_acked_at_received_at_idx" ON "public"."heating_inbox_events"("acked_at", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "heating_inbox_events_sender_id_external_message_id_key" ON "public"."heating_inbox_events"("sender_id", "external_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "heating_opt_outs_sender_id_phone_e164_key" ON "public"."heating_opt_outs"("sender_id", "phone_e164");

-- CreateIndex
CREATE UNIQUE INDEX "muse_api_keys_key_hash_key" ON "public"."muse_api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "muse_api_keys_revoked_at_created_at_idx" ON "public"."muse_api_keys"("revoked_at", "created_at");

-- CreateIndex
CREATE INDEX "muse_api_rate_limits_window_at_idx" ON "public"."muse_api_rate_limits"("window_at");

-- CreateIndex
CREATE INDEX "heating_audit_logs_entity_type_entity_id_created_at_idx" ON "public"."heating_audit_logs"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "heating_audit_logs_actor_user_id_created_at_idx" ON "public"."heating_audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "pix_payments_subscription_id_purpose_idx" ON "public"."pix_payments"("subscription_id", "purpose");

-- CreateIndex
CREATE INDEX "pix_payments_heating_plan_id_purpose_idx" ON "public"."pix_payments"("heating_plan_id", "purpose");

-- AddForeignKey
ALTER TABLE "public"."pix_payments" ADD CONSTRAINT "pix_payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."heating_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pix_payments" ADD CONSTRAINT "pix_payments_heating_plan_id_fkey" FOREIGN KEY ("heating_plan_id") REFERENCES "public"."heating_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_subscriptions" ADD CONSTRAINT "heating_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_subscriptions" ADD CONSTRAINT "heating_subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "public"."heating_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recipient_numbers" ADD CONSTRAINT "recipient_numbers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recipient_numbers" ADD CONSTRAINT "recipient_numbers_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."heating_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recipient_number_changes" ADD CONSTRAINT "recipient_number_changes_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "public"."recipient_numbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sender_instances" ADD CONSTRAINT "sender_instances_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_messages" ADD CONSTRAINT "heating_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."sender_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_messages" ADD CONSTRAINT "heating_messages_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "public"."recipient_numbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_inbox_events" ADD CONSTRAINT "heating_inbox_events_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."sender_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_opt_outs" ADD CONSTRAINT "heating_opt_outs_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."sender_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."muse_api_rate_limits" ADD CONSTRAINT "muse_api_rate_limits_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "public"."muse_api_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."heating_audit_logs" ADD CONSTRAINT "heating_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "public"."heating_plans" ("id", "name", "days", "price_cents") VALUES
  ('3d', '3 dias', 3, 1500),
  ('7d', '7 dias', 7, 2500),
  ('30d', '30 dias', 30, 4000)
ON CONFLICT ("id") DO UPDATE SET
  "name" = EXCLUDED."name",
  "days" = EXCLUDED."days",
  "price_cents" = EXCLUDED."price_cents",
  "active" = true;
