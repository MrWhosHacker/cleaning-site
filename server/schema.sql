CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  avatar text NOT NULL DEFAULT 'leaf',
  referral_code text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  request_code text UNIQUE NOT NULL,
  service_type text NOT NULL,
  request_data jsonb NOT NULL,
  status text NOT NULL DEFAULT 'received',
  preferred_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  service_request_id uuid REFERENCES service_requests(id) ON DELETE SET NULL,
  service_type text NOT NULL,
  starts_at timestamptz NOT NULL,
  recurrence text,
  status text NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_events (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  service_request_id uuid REFERENCES service_requests(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS referral_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  referred_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  referral_code text NOT NULL,
  status text NOT NULL DEFAULT 'recorded',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_requests_user_created_idx ON service_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS schedules_user_starts_idx ON schedules(user_id, starts_at);
CREATE INDEX IF NOT EXISTS activity_user_created_idx ON activity_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS product_catalog (
  id text PRIMARY KEY,
  title text NOT NULL,
  brand text,
  category text NOT NULL,
  image_url text,
  product_url text,
  source text NOT NULL DEFAULT 'channel3',
  raw_data jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_catalog_category_idx ON product_catalog(category);
CREATE INDEX IF NOT EXISTS product_catalog_title_search_idx ON product_catalog USING gin(to_tsvector('english', title || ' ' || coalesce(brand,'')));

CREATE TABLE IF NOT EXISTS completed_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  service_request_id uuid REFERENCES service_requests(id) ON DELETE SET NULL,
  service_type text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  notes text
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  likes text NOT NULL DEFAULT '',
  dislikes text NOT NULL DEFAULT '',
  future_preferences text NOT NULL DEFAULT '',
  contact_preference text NOT NULL DEFAULT 'text',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visits_user_completed_idx ON completed_visits(user_id, completed_at DESC);
