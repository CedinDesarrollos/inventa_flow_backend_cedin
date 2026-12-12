-- Additive and idempotent: optional attachment columns for internal chat messages; existing rows stay untouched.
ALTER TABLE "inventa_clinical_app"."internal_messages" ADD COLUMN IF NOT EXISTS "attachment_path" TEXT;
ALTER TABLE "inventa_clinical_app"."internal_messages" ADD COLUMN IF NOT EXISTS "attachment_name" TEXT;
ALTER TABLE "inventa_clinical_app"."internal_messages" ADD COLUMN IF NOT EXISTS "attachment_type" TEXT;
ALTER TABLE "inventa_clinical_app"."internal_messages" ADD COLUMN IF NOT EXISTS "attachment_size" INTEGER;
