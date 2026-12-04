-- Platba předem: flag na XPay + čekající objednávka vázaná na platbu.
ALTER TABLE "RestaurantXpay" ADD COLUMN "requirePrepaidOrder" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "PrepaidOrder" (
    "paymentId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "tableLabel" TEXT,
    "linesJson" TEXT NOT NULL,
    "totalCzk" INTEGER NOT NULL,
    "tipPct" INTEGER NOT NULL DEFAULT 0,
    "tipAmountCzk" INTEGER NOT NULL DEFAULT 0,
    "clientRequestId" TEXT,
    "uiSnapshotJson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'awaiting_payment',
    "fulfilledAtIso" TEXT,
    "fulfillError" TEXT,
    "createdAtIso" TEXT NOT NULL,
    "updatedAtIso" TEXT NOT NULL,

    CONSTRAINT "PrepaidOrder_pkey" PRIMARY KEY ("paymentId")
);

CREATE INDEX "idx_prepaid_order_restaurant" ON "PrepaidOrder"("restaurantId", "status", "createdAtIso");
CREATE INDEX "idx_prepaid_order_device" ON "PrepaidOrder"("deviceId", "status");
CREATE INDEX "idx_prepaid_order_client_request" ON "PrepaidOrder"("clientRequestId");

ALTER TABLE "PrepaidOrder" ADD CONSTRAINT "PrepaidOrder_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "XpayPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrepaidOrder" ADD CONSTRAINT "PrepaidOrder_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
