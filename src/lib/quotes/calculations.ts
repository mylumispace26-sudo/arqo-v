import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type DiscountType = "percent" | "fixed";

export type QuoteCalculationInput = {
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  taxRate: string;
};

export type CalculatedQuoteLine = {
  subtotal: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  totalAmount: string;
};

export type QuoteTotals = {
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  taxTotal: string;
  grandTotal: string;
};

export type QuoteDiscount = {
  type: DiscountType;
  value: string;
};

const numericPattern = /^\d{1,14}(?:\.\d{1,4})?$/;

function parseNonNegative(value: string, field: string) {
  if (!numericPattern.test(value)) {
    throw new Error(`${field}: أدخل رقمًا موجبًا أو صفرًا بدقة تصل إلى 4 منازل.`);
  }
  const parsed = new Decimal(value);
  if (!parsed.isFinite() || parsed.isNegative()) {
    throw new Error(`${field}: القيمة غير صالحة.`);
  }
  return parsed;
}

function money(value: Decimal) {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function calculateQuoteLine(
  input: QuoteCalculationInput,
): CalculatedQuoteLine {
  const quantity = parseNonNegative(input.quantity, "الكمية");
  if (quantity.isZero()) {
    throw new Error("الكمية يجب أن تكون أكبر من صفر.");
  }

  const unitPrice = parseNonNegative(input.unitPrice, "سعر الوحدة");
  const discountValue = parseNonNegative(input.discountValue, "الخصم");
  const taxRate = parseNonNegative(input.taxRate, "الضريبة");
  if (taxRate.greaterThan(100)) {
    throw new Error("نسبة الضريبة لا يمكن أن تتجاوز 100٪.");
  }

  const subtotal = quantity.mul(unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let discountAmount: Decimal;

  if (input.discountType === "percent") {
    if (discountValue.greaterThan(100)) {
      throw new Error("نسبة الخصم لا يمكن أن تتجاوز 100٪.");
    }
    discountAmount = subtotal
      .mul(discountValue)
      .div(100)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  } else if (input.discountType === "fixed") {
    discountAmount = discountValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  } else {
    throw new Error("نوع الخصم غير صالح.");
  }

  if (discountAmount.greaterThan(subtotal)) {
    throw new Error("الخصم لا يمكن أن يتجاوز إجمالي البند.");
  }

  const taxableAmount = subtotal.minus(discountAmount);
  const taxAmount = taxableAmount
    .mul(taxRate)
    .div(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    subtotal: money(subtotal),
    discountAmount: money(discountAmount),
    taxableAmount: money(taxableAmount),
    taxAmount: money(taxAmount),
    totalAmount: money(taxableAmount.plus(taxAmount)),
  };
}

export function calculateQuoteTotals(lines: CalculatedQuoteLine[]): QuoteTotals {
  const totals = lines.reduce(
    (result, line) => ({
      subtotal: result.subtotal.plus(line.subtotal),
      discountTotal: result.discountTotal.plus(line.discountAmount),
      taxableTotal: result.taxableTotal.plus(line.taxableAmount),
      taxTotal: result.taxTotal.plus(line.taxAmount),
      grandTotal: result.grandTotal.plus(line.totalAmount),
    }),
    {
      subtotal: new Decimal(0),
      discountTotal: new Decimal(0),
      taxableTotal: new Decimal(0),
      taxTotal: new Decimal(0),
      grandTotal: new Decimal(0),
    },
  );

  return {
    subtotal: money(totals.subtotal),
    discountTotal: money(totals.discountTotal),
    taxableTotal: money(totals.taxableTotal),
    taxTotal: money(totals.taxTotal),
    grandTotal: money(totals.grandTotal),
  };
}

export function calculateQuoteWithDiscount(
  lines: QuoteCalculationInput[],
  discount: QuoteDiscount,
) {
  const baseLines = lines.map((line) => calculateQuoteLine(line));
  const discountValue = parseNonNegative(discount.value || "0", "الخصم العام");
  if (discount.type === "percent" && discountValue.greaterThan(100)) {
    throw new Error("نسبة الخصم العام لا يمكن أن تتجاوز 100٪.");
  }
  if (discount.type !== "percent" && discount.type !== "fixed") {
    throw new Error("نوع الخصم العام غير صالح.");
  }

  const totalTaxable = baseLines.reduce(
    (total, line) => total.plus(line.taxableAmount),
    new Decimal(0),
  );
  const overallDiscount = discount.type === "percent"
    ? totalTaxable.mul(discountValue).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : discountValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (overallDiscount.greaterThan(totalTaxable)) {
    throw new Error("الخصم العام لا يمكن أن يتجاوز الإجمالي بعد خصومات البنود.");
  }

  const eligible = baseLines
    .map((line, index) => ({ index, amount: new Decimal(line.taxableAmount) }))
    .filter((line) => line.amount.greaterThan(0));
  const allocated = new Map<number, Decimal>();
  let remaining = overallDiscount;
  eligible.forEach((line, index) => {
    const share = index === eligible.length - 1
      ? remaining
      : overallDiscount
          .mul(line.amount)
          .div(totalTaxable)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const safeShare = Decimal.min(share, line.amount, remaining);
    allocated.set(line.index, safeShare);
    remaining = remaining.minus(safeShare);
  });

  const calculatedLines = lines.map((line, index) => {
    const currentDiscount = new Decimal(baseLines[index]!.discountAmount);
    const finalDiscount = currentDiscount.plus(allocated.get(index) ?? 0);
    return calculateQuoteLine({
      ...line,
      discountType: "fixed",
      discountValue: finalDiscount.toFixed(2),
    });
  });

  return {
    calculatedLines,
    totals: calculateQuoteTotals(calculatedLines),
    overallDiscount: overallDiscount.toFixed(2),
  };
}

export function isValidDecimalInput(value: string) {
  return numericPattern.test(value);
}
