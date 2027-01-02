/**
 * Convert all legacy timestamp-without-time-zone columns to timestamptz.
 *
 * Historical application writes used JavaScript Date values and the database
 * session timezone is UTC. AT TIME ZONE 'UTC' therefore preserves the intended
 * instant rather than reinterpreting values in the deployer's local timezone.
 */
export const id = "0008_convert_timestamps_to_utc_aware";

export const statements = [
  `DO $migration$
   DECLARE
     timestamp_column record;
     remaining_columns integer;
   BEGIN
     FOR timestamp_column IN
       SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND data_type = 'timestamp without time zone'
       ORDER BY table_name, ordinal_position
     LOOP
       EXECUTE format(
         'ALTER TABLE %I.%I ALTER COLUMN %I TYPE timestamp with time zone USING %I AT TIME ZONE %L',
         'public',
         timestamp_column.table_name,
         timestamp_column.column_name,
         timestamp_column.column_name,
         'UTC'
       );
     END LOOP;

     SELECT count(*)::integer
     INTO remaining_columns
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND data_type = 'timestamp without time zone';

     IF remaining_columns > 0 THEN
       RAISE EXCEPTION 'Timestamp normalization incomplete: % naive timestamp columns remain', remaining_columns;
     END IF;
   END
   $migration$`,
] as const;
