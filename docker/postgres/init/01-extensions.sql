-- Knowvia — Local PostgreSQL Initialization
-- Enables the pgvector extension safely when the database volume is first created.
-- Application tables and migrations are managed separately by Prisma in later phases.

CREATE EXTENSION IF NOT EXISTS vector;
