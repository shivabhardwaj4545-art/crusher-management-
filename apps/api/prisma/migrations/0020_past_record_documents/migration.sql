CREATE TABLE "past_record_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "category" VARCHAR(48) NOT NULL DEFAULT 'CUSTOMER_LEDGER',
    "period_label" VARCHAR(80),
    "party_name" VARCHAR(180),
    "remarks" VARCHAR(255),
    "file_name" VARCHAR(255) NOT NULL,
    "file_mime_type" VARCHAR(80) NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "file_data" BYTEA NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "past_record_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "past_record_documents_organization_id_category_created_at_idx"
ON "past_record_documents"("organization_id", "category", "created_at");

ALTER TABLE "past_record_documents"
ADD CONSTRAINT "past_record_documents_organization_id_fkey"
FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
