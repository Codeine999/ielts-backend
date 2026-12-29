-- pgvector: similarity search over reading passages
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "passage_embeddings" (
    "id" UUID NOT NULL,
    "passage_id" UUID NOT NULL,
    "paragraph_index" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "passage_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "passage_embeddings_model_idx" ON "passage_embeddings"("model");

-- CreateIndex
CREATE UNIQUE INDEX "passage_embeddings_passage_id_paragraph_index_model_key" ON "passage_embeddings"("passage_id", "paragraph_index", "model");

-- AddForeignKey
ALTER TABLE "passage_embeddings" ADD CONSTRAINT "passage_embeddings_passage_id_fkey" FOREIGN KEY ("passage_id") REFERENCES "section_passages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
