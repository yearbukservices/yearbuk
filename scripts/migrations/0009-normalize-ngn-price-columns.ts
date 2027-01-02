/**
 * Convert monetary display columns from unvalidated text to exact NGN decimals.
 * Payment ledger amounts remain integer kobo; these columns represent naira
 * values shown and edited by Organization administrators.
 */
export const id = "0009_normalize_ngn_price_columns";

export const statements = [
  `DO $migration$
   BEGIN
     IF EXISTS (
       SELECT 1 FROM yearbooks
       WHERE price IS NOT NULL
         AND (btrim(price::text) = '' OR btrim(price::text) !~ '^[0-9]+(\\.[0-9]{1,2})?$')
     ) THEN
       RAISE EXCEPTION 'Cannot normalize yearbooks.price: non-numeric or over-precision values exist';
     END IF;

     IF EXISTS (
       SELECT 1 FROM cart_items
       WHERE price IS NOT NULL
         AND (btrim(price::text) = '' OR btrim(price::text) !~ '^[0-9]+(\\.[0-9]{1,2})?$')
     ) THEN
       RAISE EXCEPTION 'Cannot normalize cart_items.price: non-numeric or over-precision values exist';
     END IF;

     IF EXISTS (
       SELECT 1 FROM yearbook_price_history
       WHERE btrim(old_price::text) = '' OR btrim(old_price::text) !~ '^[0-9]+(\\.[0-9]{1,2})?$'
          OR btrim(new_price::text) = '' OR btrim(new_price::text) !~ '^[0-9]+(\\.[0-9]{1,2})?$'
     ) THEN
       RAISE EXCEPTION 'Cannot normalize yearbook_price_history: non-numeric or over-precision values exist';
     END IF;
   END
   $migration$`,
  `ALTER TABLE "yearbooks"
   ALTER COLUMN "price" TYPE numeric(12,2)
   USING NULLIF(btrim("price"::text), '')::numeric(12,2)`,
  `ALTER TABLE "cart_items"
   ALTER COLUMN "price" TYPE numeric(12,2)
   USING NULLIF(btrim("price"::text), '')::numeric(12,2)`,
  `ALTER TABLE "yearbook_price_history"
   ALTER COLUMN "old_price" TYPE numeric(12,2)
   USING NULLIF(btrim("old_price"::text), '')::numeric(12,2)`,
  `ALTER TABLE "yearbook_price_history"
   ALTER COLUMN "new_price" TYPE numeric(12,2)
   USING NULLIF(btrim("new_price"::text), '')::numeric(12,2)`,
] as const;
