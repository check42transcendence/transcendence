BEGIN;

-- Add a message counter to each trip.
ALTER TABLE "trip"
ADD COLUMN  "last_message_sequence" INTEGER NOT NULL DEFAULT 0;

-- Add the sequence column as nullable for existing messages.
ALTER TABLE "chat_message"
ADD COLUMN  "sequence" INTEGER;

-- Backfill existing message sequences.
WITH ranked_messages AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY trip_id
      ORDER BY created_at ASC, id ASC
    ) AS seq
  FROM chat_message
)
UPDATE chat_message AS m
SET sequence = r.seq
FROM ranked_messages AS r
WHERE m.id = r.id;

-- Update the message counter for each trip.
WITH trip_sequences AS (
  SELECT
    trip_id,
    MAX(sequence) AS max_sequence
  FROM chat_message
  GROUP BY trip_id
)
UPDATE trip AS t
SET last_message_sequence = s.max_sequence
FROM trip_sequences AS s
WHERE t.id = s.trip_id;

-- Enforce the NOT NULL constraint.
ALTER TABLE "chat_message"
ALTER COLUMN "sequence"
SET NOT NULL;

-- Create a unique index for per-trip message ordering.
CREATE UNIQUE INDEX "chat_message_trip_id_sequence_key"
ON "chat_message"("trip_id", "sequence");

-- Remove the previous timestamp-based index.
DROP INDEX "chat_message_trip_id_created_at_id_idx";

COMMIT;
