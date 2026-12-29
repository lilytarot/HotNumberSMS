CREATE TABLE "public"."coupon_redemptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "coupon_code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "activation_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemed_at" TIMESTAMPTZ(6),

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "coupon_redemptions_user_id_coupon_code_key"
ON "public"."coupon_redemptions"("user_id", "coupon_code");

CREATE UNIQUE INDEX "coupon_redemptions_activation_id_key"
ON "public"."coupon_redemptions"("activation_id");

CREATE INDEX "coupon_redemptions_coupon_code_status_idx"
ON "public"."coupon_redemptions"("coupon_code", "status");

ALTER TABLE "public"."coupon_redemptions"
ADD CONSTRAINT "coupon_redemptions_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."coupon_redemptions"
ADD CONSTRAINT "coupon_redemptions_activation_id_fkey"
FOREIGN KEY ("activation_id") REFERENCES "public"."activations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."coupon_redemptions" ENABLE ROW LEVEL SECURITY;
