create extension if not exists vector;

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  blob_url text not null,
  session_id text, -- null = shared sample, otherwise the browser that uploaded it
  content_hash text, -- sha-256 hex of the file bytes
  page_count int,
  status text not null default 'processing', -- processing | ready | failed
  error text,
  created_at timestamptz not null default now()
);

create table if not exists chunks (
  id bigserial primary key,
  document_id uuid not null references documents on delete cascade,
  page int not null, -- 1-based physical page
  chunk_index int not null,
  heading text,
  content text not null,
  embedding vector(1536) not null
);

-- no vector index on purpose: exact scan is fast and has perfect recall at this size
create index if not exists chunks_document_id_idx on chunks (document_id);

alter table documents add column if not exists session_id text;
create index if not exists documents_session_id_idx on documents (session_id);

-- sha-256 of the file bytes, used to skip re-uploading the same pdf
alter table documents add column if not exists content_hash text;
create index if not exists documents_content_hash_idx on documents (content_hash);

-- where each sentence of a chunk sits on its page, so a citation can highlight the exact one
alter table chunks add column if not exists sentences jsonb;

-- samples a browser removed from its own library. the sample itself stays for everyone else
create table if not exists hidden_samples (
  session_id text not null,
  document_id uuid not null references documents on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, document_id)
);

-- answers to the starter questions, generated once when the samples are loaded
create table if not exists starter_answers (
  question text primary key,
  answer text not null,
  sources jsonb not null,
  created_at timestamptz not null default now()
);

-- three questions an upload can answer, written at ingest for the "try a question" cards
alter table documents add column if not exists suggested_questions jsonb;
