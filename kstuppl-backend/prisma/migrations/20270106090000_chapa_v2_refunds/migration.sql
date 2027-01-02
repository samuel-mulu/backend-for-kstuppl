-- Chapa API v2: refunds are confirmed later, and a retry must reuse the same Idempotency-Key.
-- Add-only: two empty columns; existing refunds are not changed.
ALTER TABLE "Refund" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");
