-- Additive and idempotent: new tables only for the internal staff chat; nothing existing changes.
CREATE TABLE IF NOT EXISTS "inventa_clinical_app"."internal_messages" (
    "id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "patient_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMP(3),

    CONSTRAINT "internal_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "inventa_clinical_app"."announcements" (
    "id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "inventa_clinical_app"."announcement_reads" (
    "announcement_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_reads_pkey" PRIMARY KEY ("announcement_id","user_id")
);

CREATE INDEX IF NOT EXISTS "internal_messages_sender_id_recipient_id_created_at_idx" ON "inventa_clinical_app"."internal_messages"("sender_id", "recipient_id", "created_at");
CREATE INDEX IF NOT EXISTS "internal_messages_recipient_id_read_at_idx" ON "inventa_clinical_app"."internal_messages"("recipient_id", "read_at");
CREATE INDEX IF NOT EXISTS "announcements_created_at_idx" ON "inventa_clinical_app"."announcements"("created_at");

-- Idempotent: re-running must not fail on existing constraints.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'internal_messages_sender_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."internal_messages" ADD CONSTRAINT "internal_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "inventa_clinical_app"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'internal_messages_recipient_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."internal_messages" ADD CONSTRAINT "internal_messages_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "inventa_clinical_app"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'internal_messages_patient_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."internal_messages" ADD CONSTRAINT "internal_messages_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "inventa_clinical_app"."patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'announcements_author_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."announcements" ADD CONSTRAINT "announcements_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "inventa_clinical_app"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'announcement_reads_announcement_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."announcement_reads" ADD CONSTRAINT "announcement_reads_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "inventa_clinical_app"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'announcement_reads_user_id_fkey') THEN
        ALTER TABLE "inventa_clinical_app"."announcement_reads" ADD CONSTRAINT "announcement_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "inventa_clinical_app"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
