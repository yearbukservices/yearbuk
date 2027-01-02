/**
 * Retire the legacy school/year purchase ledger. All paid publication access
 * now comes from publication_entitlements. Any potentially paid legacy row
 * blocks this migration so access can be reconciled before the source is dropped.
 */
export const id = "0011_retire_legacy_year_purchase_ledgers";

export const statements = [
  `DO $migration$
   DECLARE
     unresolved boolean;
   BEGIN
     IF to_regclass('public.year_purchases') IS NOT NULL THEN
       EXECUTE $sql$
         SELECT EXISTS (
           SELECT 1 FROM year_purchases legacy
           WHERE COALESCE((to_jsonb(legacy)->>'purchased')::boolean, false)
              OR COALESCE((to_jsonb(legacy)->>'unlocked_by_admin')::boolean, false)
              OR NULLIF(to_jsonb(legacy)->>'payment_reference', '') IS NOT NULL
              OR NULLIF(to_jsonb(legacy)->>'purchase_date', '') IS NOT NULL
         )
       $sql$ INTO unresolved;
       IF unresolved THEN
         RAISE EXCEPTION 'year_purchases contains a purchase, admin unlock, payment reference or purchase date; reconcile access into publication_entitlements before retirement';
       END IF;
     END IF;

     IF to_regclass('public.viewer_year_purchases') IS NOT NULL THEN
       EXECUTE $sql$
         SELECT EXISTS (
           SELECT 1 FROM viewer_year_purchases legacy
           WHERE COALESCE((to_jsonb(legacy)->>'purchased')::boolean, false)
              OR NULLIF(to_jsonb(legacy)->>'payment_reference', '') IS NOT NULL
              OR NULLIF(to_jsonb(legacy)->>'purchase_date', '') IS NOT NULL
         )
       $sql$ INTO unresolved;
       IF unresolved THEN
         RAISE EXCEPTION 'viewer_year_purchases contains potential paid access; reconcile it into publication_entitlements before retirement';
       END IF;
     END IF;
   END
   $migration$`,
  `DROP TABLE IF EXISTS "viewer_year_purchases"`,
  `DROP TABLE IF EXISTS "year_purchases"`,
] as const;
