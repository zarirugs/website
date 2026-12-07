CREATE TABLE studio_rug_designs (
  sku TEXT PRIMARY KEY REFERENCES inventory_items(sku) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  design_json TEXT NOT NULL CHECK (json_valid(design_json)),
  manual_lock INTEGER NOT NULL DEFAULT 0 CHECK (manual_lock IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Fulfilment is a separate merchant decision. Enquiry listings do not imply it.
CREATE TABLE studio_made_to_order (
  sku TEXT PRIMARY KEY REFERENCES inventory_items(sku) ON DELETE CASCADE,
  verified_by TEXT NOT NULL CHECK (length(trim(verified_by)) > 0),
  verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE studio_room_cache (
  cache_key TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL UNIQUE,
  session_key TEXT NOT NULL,
  profile_json TEXT,
  lease_until INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX studio_room_expiry ON studio_room_cache(expires_at);

CREATE TABLE studio_budget (
  day TEXT PRIMARY KEY,
  reserved_neurons INTEGER NOT NULL
);

CREATE TABLE studio_usage (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  model TEXT NOT NULL,
  outcome TEXT NOT NULL,
  cache_hit INTEGER NOT NULL,
  called INTEGER NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  estimated_neurons INTEGER NOT NULL,
  inference_ms INTEGER,
  response_ms INTEGER NOT NULL
);
CREATE INDEX studio_usage_day ON studio_usage(day);
