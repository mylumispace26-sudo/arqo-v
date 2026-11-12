import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCreateCustomer, canCreateProduct, canDeleteCustomer, canDeleteProduct,
  canEditCustomer, canEditProduct, canViewCustomers, canViewProducts,
} from "./permissions.ts";
import { templatePermissions } from "../team/permissions.ts";

const actor = (template) => ({ role: "member", permissions: templatePermissions(template) });
const owner = { role: "owner", permissions: [] };
const viewer = actor("viewer");
const sales = actor("sales");
const purchases = actor("purchases");
const accountant = actor("accountant");
const manager = actor("manager");
const member = actor("member");

test("owner has every product and customer action", () => {
  for (const check of [canViewProducts, canCreateProduct, canEditProduct, canDeleteProduct,
    canViewCustomers, canCreateCustomer, canEditCustomer, canDeleteCustomer]) {
    assert.equal(check(owner), true);
  }
});

test("member can view, add, and edit products and customers, but never delete", () => {
  assert.equal(canViewProducts(member), true);
  assert.equal(canCreateProduct(member), true);
  assert.equal(canEditProduct(member), true);
  assert.equal(canDeleteProduct(member), false);
  assert.equal(canDeleteCustomer(member), false);
  assert.equal(canCreateCustomer(member), true);
});

test("manager can delete; viewer can only view", () => {
  assert.equal(canDeleteProduct(manager), true);
  assert.equal(canDeleteCustomer(manager), true);
  assert.equal(canCreateProduct(viewer), false);
  assert.equal(canEditCustomer(viewer), false);
  assert.equal(canViewCustomers(viewer), true);
});

test("sales sees customers and products but cannot edit products", () => {
  assert.equal(canViewProducts(sales), true);
  assert.equal(canEditProduct(sales), false);
  assert.equal(canCreateCustomer(sales), true);
});

test("purchases and accountant do not manage customers", () => {
  assert.equal(canCreateCustomer(purchases), false);
  assert.equal(canViewCustomers(purchases), false);
  assert.equal(canCreateProduct(accountant), false);
  assert.equal(canEditCustomer(accountant), false);
});

test("a user without any permission gets nothing", () => {
  assert.equal(canViewProducts(null), false);
  assert.equal(canViewCustomers({ role: "member", permissions: [] }), false);
});
