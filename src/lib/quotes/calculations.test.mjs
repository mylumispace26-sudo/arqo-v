import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateQuoteLine,
  calculateQuoteTotals,
  calculateQuoteWithDiscount,
} from "./calculations.ts";

test("calculates percentage discount, taxable amount and VAT with decimal rounding", () => {
  const line = calculateQuoteLine({
    quantity: "3",
    unitPrice: "19.99",
    discountType: "percent",
    discountValue: "10",
    taxRate: "15",
  });

  assert.deepEqual(line, {
    subtotal: "59.97",
    discountAmount: "6.00",
    taxableAmount: "53.97",
    taxAmount: "8.10",
    totalAmount: "62.07",
  });
});

test("applies a fixed discount to one line and sums independent totals", () => {
  const first = calculateQuoteLine({
    quantity: "2",
    unitPrice: "100",
    discountType: "fixed",
    discountValue: "25",
    taxRate: "0",
  });
  const second = calculateQuoteLine({
    quantity: "1",
    unitPrice: "10",
    discountType: "percent",
    discountValue: "0",
    taxRate: "5",
  });

  assert.equal(first.totalAmount, "175.00");
  assert.deepEqual(calculateQuoteTotals([first, second]), {
    subtotal: "210.00",
    discountTotal: "25.00",
    taxableTotal: "185.00",
    taxTotal: "0.50",
    grandTotal: "185.50",
  });
});

test("rejects zero quantities, invalid rates and discounts larger than subtotal", () => {
  const base = {
    quantity: "1",
    unitPrice: "10",
    discountType: "fixed",
    discountValue: "0",
    taxRate: "0",
  };

  assert.throws(() => calculateQuoteLine({ ...base, quantity: "0" }), /أكبر من صفر/);
  assert.throws(() => calculateQuoteLine({ ...base, taxRate: "101" }), /100/);
  assert.throws(() => calculateQuoteLine({ ...base, discountValue: "10.01" }), /يتجاوز/);
  assert.throws(
    () => calculateQuoteLine({ ...base, discountType: "percent", discountValue: "100.01" }),
    /100/,
  );
});

test("allocates a fixed quote discount before tax without losing cents", () => {
  const result = calculateQuoteWithDiscount(
    [
      { quantity: "1", unitPrice: "100", discountType: "percent", discountValue: "10", taxRate: "15" },
      { quantity: "1", unitPrice: "200", discountType: "fixed", discountValue: "0", taxRate: "5" },
    ],
    { type: "fixed", value: "30" },
  );

  assert.equal(result.overallDiscount, "30.00");
  assert.equal(result.calculatedLines[0].discountAmount, "19.31");
  assert.equal(result.calculatedLines[1].discountAmount, "20.69");
  assert.deepEqual(result.totals, {
    subtotal: "300.00",
    discountTotal: "40.00",
    taxableTotal: "260.00",
    taxTotal: "21.07",
    grandTotal: "281.07",
  });
});

test("supports a percentage discount across items with different tax rates", () => {
  const result = calculateQuoteWithDiscount(
    [
      { quantity: "1", unitPrice: "100", discountType: "fixed", discountValue: "0", taxRate: "15" },
      { quantity: "1", unitPrice: "100", discountType: "fixed", discountValue: "0", taxRate: "0" },
    ],
    { type: "percent", value: "10" },
  );

  assert.equal(result.overallDiscount, "20.00");
  assert.equal(result.totals.taxableTotal, "180.00");
  assert.equal(result.totals.taxTotal, "13.50");
});

test("rejects an overall discount greater than the taxable subtotal", () => {
  assert.throws(
    () => calculateQuoteWithDiscount(
      [{ quantity: "1", unitPrice: "10", discountType: "fixed", discountValue: "0", taxRate: "0" }],
      { type: "fixed", value: "10.01" },
    ),
    /الخصم العام لا يمكن أن يتجاوز/,
  );
});
