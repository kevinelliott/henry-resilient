-- SUPABASE SCHEMA FOR HENRY-RESILIENT

-- Vault table
CREATE TABLE vault (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  cat TEXT,
  priority TEXT DEFAULT 'MEDIUM',
  body TEXT,
  tags JSONB DEFAULT '[]',
  source TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  user_id UUID REFERENCES auth.users(id)
);

-- Wikipedia Cache table
CREATE TABLE wiki_cache (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL UNIQUE,
  title TEXT,
  content TEXT,
  summary TEXT,
  fetched_at TIMESTAMPTZ DEFAULT NOW(),
  source TEXT DEFAULT 'wikipedia',
  fts_content TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, '') || ' ' || coalesce(summary, ''))
  ) STORED
);

CREATE INDEX idx_wiki_fts ON wiki_cache USING GIN (fts_content);

-- Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE vault;
