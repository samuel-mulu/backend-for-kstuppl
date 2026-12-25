-- Training fees paid online: a fee order points at the programme it pays and the receipt it created.
ALTER TABLE "Order" ADD COLUMN "registrationId" UUID,
ADD COLUMN "studentPaymentId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Order_studentPaymentId_key" ON "Order"("studentPaymentId");

-- CreateIndex
CREATE INDEX "Order_registrationId_idx" ON "Order"("registrationId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "ProgramRegistration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_studentPaymentId_fkey" FOREIGN KEY ("studentPaymentId") REFERENCES "StudentPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
