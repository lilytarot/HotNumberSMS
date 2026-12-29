CREATE TABLE IF NOT EXISTS "public"."pix_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "syncpay_identifier" TEXT,
    "amount_cents" BIGINT NOT NULL,
    "pix_code" TEXT,
    "status" TEXT NOT NULL DEFAULT 'creating',
    "status_check_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),
    CONSTRAINT "pix_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pix_payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "pix_payments_syncpay_identifier_key"
ON "public"."pix_payments"("syncpay_identifier");

CREATE INDEX IF NOT EXISTS "pix_payments_user_id_created_at_idx"
ON "public"."pix_payments"("user_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "pix_payments_status_created_at_idx"
ON "public"."pix_payments"("status", "created_at");

ALTER TABLE "public"."wallet_transactions"
ADD COLUMN IF NOT EXISTS "pix_payment_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "wallet_transactions_pix_payment_id_key"
ON "public"."wallet_transactions"("pix_payment_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'wallet_transactions_pix_payment_id_fkey'
  ) THEN
    ALTER TABLE "public"."wallet_transactions"
      ADD CONSTRAINT "wallet_transactions_pix_payment_id_fkey"
      FOREIGN KEY ("pix_payment_id") REFERENCES "public"."pix_payments"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "public"."syncpay_webhook_events" (
    "event_id" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "payment_reference_id" TEXT,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "syncpay_webhook_events_pkey" PRIMARY KEY ("event_id")
);

ALTER TABLE "public"."pix_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."syncpay_webhook_events" ENABLE ROW LEVEL SECURITY;
