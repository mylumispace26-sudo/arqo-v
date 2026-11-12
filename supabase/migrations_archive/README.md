# Archived migration sources

The original migration files are preserved byte-for-byte in
`legacy_20261031_20261103/` before the ordered fresh-install migration set was
prepared in `../migrations/`. These archived files are historical source
material only and must not be added to the active Supabase CLI migration path.

The archive covers all 20 files that were previously in `supabase/migrations/`:

- `202610310001_initial_workspace.sql`
- `202611010001_quotes_and_catalog.sql`
- `202611010002_sales_invoice_archive.sql`
- `202611010003_profiles_and_company_settings.sql`
- `202611010004_purchase_invoice_archive.sql`
- `202611010005_product_library.sql`
- `202611010006_customer_management.sql`
- `202611010007_smart_assistant.sql`
- `202611020001_quote_cancellation.sql`
- `202611020002_quote_document_language.sql`
- `202611020003_quote_document_company_fields.sql`
- `202611020004_quote_item_product_images.sql`
- `202611020005_quote_status_flow.sql`
- `202611020006_customer_contact_person.sql`
- `202611020007_quote_letterhead.sql`
- `202611020008_quote_manual_status_and_delete.sql`
- `202611020009_invoice_documents.sql`
- `202611020010_quote_item_images.sql`
- `202611020011_profile_bank_columns.sql`
- `202611030001_expenses.sql`

No database, Auth user, or Storage object was changed by this archival step.

This archive is not a database backup and is not sufficient for restoring data.

## Active fresh-install sequence

The active migration directory contains ordered files, regrouped from the
archived sources. The purchase archive and invoice-document migrations also add
composite organization-scoped foreign keys for batch and duplicate references.

The files were executed in an isolated PGlite 18.6 database with minimal Auth
and Storage stubs. The `pgcrypto` extension statement was omitted in that run
because the temporary PGlite build does not ship that extension; its
`gen_random_uuid()` function is provided by the engine. This is a useful SQL
execution check, not a run against Supabase or the configured PostgreSQL 17
version. Full Supabase migration, Auth, Storage, and complete role-matrix tests
remain pending.

The active sequence is:

- `202611030002_identity_and_organizations.sql`
- `202611030003_quotes_and_catalog.sql`
- `202611030004_sales_invoice_archive.sql`
- `202611030005_profiles_and_company_settings.sql`
- `202611030006_purchase_invoice_archive.sql`
- `202611030007_product_library.sql`
- `202611030008_customer_management.sql`
- `202611030009_smart_assistant.sql`
- `202611030010_quote_workflow.sql`
- `202611030011_invoice_documents.sql`
- `202611030012_quote_images_and_profile_bank.sql`
- `202611030013_expenses.sql`
- `202611030014_invoice_archive_pdf_attachments.sql`

The final migration adds private PDF attachments for existing archived sales
and purchase invoices. It reuses the private `invoice-documents` bucket,
requires exactly one organization-scoped invoice foreign key, prevents duplicate
uploads to the same invoice by SHA-256, and grants reads to company members but
inserts only to roles with `manage_operations`. Existing invoice import
attachments and the standalone PDF review workflow remain unchanged.

## Validation and remaining work

The project has no pinned Supabase CLI dependency. The recorded local CLI
metadata and the CLI used to inspect this config are `3.0.0`; PostgreSQL is
configured as major version 17, matching the local Supabase metadata (17.11).
The CLI config was parsed, but `supabase status` could not inspect a local
stack because neither Docker nor Podman is installed. This Windows environment
also has no WSL distribution; the CLI's experimental native runtime therefore
is not available here. No hosted project was modified.

The PGlite checks confirmed RLS is enabled on all 36 public tables, found no
`SECURITY DEFINER` functions without a pinned `search_path`, and found no
cross-organization foreign key lacking the organization key after the fixes
above. A simulated owner from one organization could only read that
organization's customer and quote-image rows; cross-organization customer
inserts and quote-image uploads were denied. These checks do not replace the
full Supabase role, JWT, Auth, Storage, or PostgreSQL 17 migration tests.

Before calling this baseline feature-complete, the app still needs an explicit
duplicate-review workflow for customers and invoices matched across different
sources. The current Supabase clients also do not use generated database
types, so TypeScript compilation alone does not prove column compatibility.
Finally, the quote editor still calls
`save_quote_draft_with_language`; its image-copy/upload path and
`save_quote_draft_with_images` RPC remain intentionally unchanged pending
Supabase database tests.
