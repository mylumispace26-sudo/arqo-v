import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateExpenseAmounts,
  canCreateExpense,
  canDeleteExpense,
  canManageExpense,
  canViewExpenses,
  paymentStatusFor,
  remainingAmount,
  toCents,
  validateExpenseForm,
  validatePayment,
} from "./rules.ts";
import { templatePermissions } from "../team/permissions.ts";

// القوالب تمثل الصلاحيات الفعلية كما يحفظها الخادم.
const withTemplate = (template) => ({ role: "member", permissions: templatePermissions(template) });

test("member template can view and add expenses but cannot manage them", () => {
  const member = withTemplate("member");
  assert.equal(canViewExpenses(member), true);
  assert.equal(canCreateExpense(member), true);
  assert.equal(canManageExpense(member), false);
});

test("viewer template can view but not add or manage expenses", () => {
  const viewer = withTemplate("viewer");
  assert.equal(canViewExpenses(viewer), true);
  assert.equal(canCreateExpense(viewer), false);
  assert.equal(canManageExpense(viewer), false);
});

test("accountant can manage expenses; sales cannot see or manage them", () => {
  assert.equal(canManageExpense(withTemplate("accountant")), true);
  assert.equal(canViewExpenses(withTemplate("sales")), false);
  assert.equal(canCreateExpense(withTemplate("sales")), false);
});

test("owner manages expenses; nobody deletes them", () => {
  assert.equal(canManageExpense({ role: "owner", permissions: [] }), true);
  assert.equal(canDeleteExpense(), false);
});

test("calculates tax and total to the halala without float drift", () => {
  assert.deepEqual(calculateExpenseAmounts({ subtotal: "100.10", taxRate: "15" }), {
    subtotal: 100.1,
    taxAmount: 15.02,
    totalAmount: 115.12,
  });
  assert.deepEqual(calculateExpenseAmounts({ subtotal: "0.10", taxRate: "15" }), {
    subtotal: 0.1,
    taxAmount: 0.02,
    totalAmount: 0.12,
  });
  assert.equal(calculateExpenseAmounts({ subtotal: "abc", taxRate: "15" }), null);
  assert.equal(calculateExpenseAmounts({ subtotal: "10", taxRate: "120" }), null);
});

test("derives payment status from paid amount", () => {
  assert.equal(paymentStatusFor(115, 0), "unpaid");
  assert.equal(paymentStatusFor(115, 50), "partially_paid");
  assert.equal(paymentStatusFor(115, 115), "paid");
  assert.equal(remainingAmount(115, 50), 65);
  assert.equal(remainingAmount(115, 200), 0);
});

test("rejects payments that are zero, exceed the remaining balance, or have a bad date", () => {
  assert.match(validatePayment({ amount: "0", remaining: 65, paymentDate: "2026-11-03" }), /موجبًا/);
  assert.match(validatePayment({ amount: "70", remaining: 65, paymentDate: "2026-11-03" }), /يتجاوز/);
  assert.match(validatePayment({ amount: "10", remaining: 65, paymentDate: "2026-02-31" }), /تاريخ/);
  assert.equal(validatePayment({ amount: "65", remaining: 65, paymentDate: "2026-11-03" }), null);
});

test("parses Arabic-Indic amounts to cents", () => {
  assert.equal(toCents("١٬٢٣٤٫٥٠"), 123450);
  assert.equal(toCents("1.234"), null);
});

test("validates the expense form", () => {
  const base = {
    name: "فاتورة كهرباء",
    categoryId: "",
    description: "",
    expenseDate: "2026-11-03",
    dueDate: "2026-11-10",
    subtotal: "100",
    taxRate: "15",
    supplierId: "",
    beneficiaryName: "",
    referenceNumber: "",
    notes: "",
    currencyCode: "SAR",
  };
  assert.equal(validateExpenseForm(base).ok, true);
  const bad = validateExpenseForm({ ...base, dueDate: "2026-10-01", subtotal: "x" });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.dueDate);
  assert.ok(bad.errors.subtotal);
});
