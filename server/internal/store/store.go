// Package store owns the PostgreSQL connection, the schema and the first-start seed.
package store

import (
	"strings"
	"context"
	"encoding/json"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"automation/server/internal/config"
	"automation/server/internal/jsonx"
)

// Pool is the shared connection pool.
var Pool *pgxpool.Pool

// Every statement is idempotent, so the same schema runs safely on each start (and on the database the
// previous Node.js server created).
var schema = []string{
	`CREATE TABLE IF NOT EXISTS users (
	  id TEXT PRIMARY KEY,
	  email TEXT NOT NULL,
	  password_hash TEXT NOT NULL,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email))`,
	// One row per sign-in. Deleting the row (sign-out, password change) ends that sign-in at once, wherever the token was copied to.
	`CREATE TABLE IF NOT EXISTS auth_sessions (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  ip TEXT NOT NULL DEFAULT '',
	  agent TEXT NOT NULL DEFAULT '',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions (user_id)`,
	// two-step sign-in: the authenticator secret (kept encrypted), the last code step used and the hashes of the unused recovery codes
	`CREATE TABLE IF NOT EXISTS user_2fa (
	  user_id TEXT PRIMARY KEY,
	  secret TEXT NOT NULL,
	  enabled BOOLEAN NOT NULL DEFAULT false,
	  last_step BIGINT NOT NULL DEFAULT 0,
	  recovery TEXT[] NOT NULL DEFAULT '{}',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// the keys of the web-site form (/lead): one secret per marketer, revocable
	`CREATE TABLE IF NOT EXISTS site_lead_keys (
	  key TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  active BOOLEAN NOT NULL DEFAULT true,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS departments (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL
	)`,
	// Workflow packages (signed files we write for a customer) and the requests running through them.
	`CREATE TABLE IF NOT EXISTS wf_packages (
	  id TEXT NOT NULL,
	  version INT NOT NULL,
	  name TEXT NOT NULL,
	  data JSONB NOT NULL,
	  enabled BOOLEAN NOT NULL DEFAULT false,
	  key_id TEXT NOT NULL DEFAULT '',
	  uploaded_by TEXT NOT NULL DEFAULT '',
	  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  PRIMARY KEY (id, version)
	)`,
	`CREATE TABLE IF NOT EXISTS wf_instances (
	  id TEXT PRIMARY KEY,
	  package_id TEXT NOT NULL,
	  package_version INT NOT NULL,
	  package_name TEXT NOT NULL DEFAULT '',
	  title TEXT NOT NULL DEFAULT '',
	  started_by TEXT NOT NULL,
	  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  status TEXT NOT NULL,
	  state JSONB NOT NULL,
	  waiting TEXT[] NOT NULL DEFAULT '{}',
	  due_at TIMESTAMPTZ,
	  reminded BOOLEAN NOT NULL DEFAULT false,
	  finished_at TIMESTAMPTZ
	)`,
	// 'signed' = a file we signed; 'local' = built by the company's own administrator inside Hoormand (no signature)
	`ALTER TABLE wf_packages ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'signed'`,
	`CREATE INDEX IF NOT EXISTS wf_instances_waiting_idx ON wf_instances USING gin (waiting)`,
	`CREATE INDEX IF NOT EXISTS wf_instances_started_idx ON wf_instances (started_by, started_at DESC)`,
	`CREATE TABLE IF NOT EXISTS transfers (
	  id TEXT PRIMARY KEY,
	  sender_id TEXT,
	  recipient_ids TEXT[] NOT NULL DEFAULT '{}',
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS transfers_sender_idx ON transfers (sender_id)`,
	`CREATE INDEX IF NOT EXISTS transfers_recipients_idx ON transfers USING GIN (recipient_ids)`,
	// A recipient "deleting" a received item only hides it from their own list.
	`CREATE TABLE IF NOT EXISTS transfer_hidden (
	  transfer_id TEXT NOT NULL,
	  user_id TEXT NOT NULL,
	  PRIMARY KEY (transfer_id, user_id)
	)`,
	`CREATE TABLE IF NOT EXISTS audit_logs (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC)`,
	// one-to-one chat: one tick = sent, two green ticks = read (read_at)
	`CREATE TABLE IF NOT EXISTS chat_messages (
	  id TEXT PRIMARY KEY,
	  sender_id TEXT NOT NULL,
	  recipient_id TEXT NOT NULL,
	  text TEXT NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  read_at TIMESTAMPTZ
	)`,
	`CREATE INDEX IF NOT EXISTS chat_pair_idx ON chat_messages (sender_id, recipient_id, created_at)`,
	`CREATE INDEX IF NOT EXISTS chat_unread_idx ON chat_messages (recipient_id) WHERE read_at IS NULL`,
	// The audit log is append-only: the database itself refuses to edit or delete any line (the CEO changes have always been protected this way;
	// now every line is). The demo clears the table with TRUNCATE, which a row trigger does not see.
	`CREATE OR REPLACE FUNCTION protect_ceo_log() RETURNS trigger AS $$
	BEGIN
	  RAISE EXCEPTION 'the audit log is append-only';
	END $$ LANGUAGE plpgsql`,
	`DROP TRIGGER IF EXISTS audit_logs_protect ON audit_logs`,
	`CREATE TRIGGER audit_logs_protect BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION protect_ceo_log()`,
	`CREATE TABLE IF NOT EXISTS tasks (
	  id TEXT PRIMARY KEY,
	  creator_id TEXT,
	  assignee_ids TEXT[] NOT NULL DEFAULT '{}',
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS tasks_creator_idx ON tasks (creator_id)`,
	`CREATE INDEX IF NOT EXISTS tasks_assignees_idx ON tasks USING GIN (assignee_ids)`,
	`CREATE TABLE IF NOT EXISTS notifications (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  data JSONB NOT NULL,
	  read BOOLEAN NOT NULL DEFAULT false,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS push_subscriptions (
	  endpoint TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id)`,
	`CREATE TABLE IF NOT EXISTS announcements (
	  id TEXT PRIMARY KEY,
	  pinned BOOLEAN NOT NULL DEFAULT false,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	// the messages customers write to the company bots (Telegram, Bale) and the answers sent back from Hoormand: one inbox per customer
	`CREATE TABLE IF NOT EXISTS inbox_messages (
	  id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  channel TEXT NOT NULL,
	  chat_id TEXT NOT NULL DEFAULT '',
	  customer_id TEXT NOT NULL DEFAULT '',
	  customer_name TEXT NOT NULL DEFAULT '',
	  owner_id TEXT NOT NULL DEFAULT '',
	  direction TEXT NOT NULL DEFAULT 'in',
	  sender TEXT NOT NULL DEFAULT '',
	  text TEXT NOT NULL DEFAULT '',
	  read BOOLEAN NOT NULL DEFAULT false
	)`,
	`CREATE INDEX IF NOT EXISTS inbox_customer_idx ON inbox_messages (customer_id, created_at DESC)`,
	// every message opened to a customer in a messenger (Bale, Eitaa, WhatsApp…): the sender, the exact time, the platform and the text
	`CREATE TABLE IF NOT EXISTS social_log (
	  id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  sent_by TEXT NOT NULL DEFAULT '',
	  platform TEXT NOT NULL DEFAULT '',
	  platform_name TEXT NOT NULL DEFAULT '',
	  account TEXT NOT NULL DEFAULT '',
	  text TEXT NOT NULL DEFAULT '',
	  customer_id TEXT NOT NULL DEFAULT '',
	  customer_name TEXT NOT NULL DEFAULT ''
	)`,
	`CREATE INDEX IF NOT EXISTS social_log_created_idx ON social_log (created_at DESC)`,
	// marketing campaigns («بازاریابی»): one document per campaign
	`CREATE TABLE IF NOT EXISTS campaigns (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// the last AI reading of the sales funnel, kept so it stays under the funnel until someone runs it again (one per scope: «all» for those who see every deal, else one per person)
	`CREATE TABLE IF NOT EXISTS ai_funnel_last (
	  scope TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// administrative orders («دستور اداری»): written by the CEO to one or more people, received in their «امور اداری»
	`CREATE TABLE IF NOT EXISTS admin_orders (
	  id TEXT PRIMARY KEY,
	  sender_id TEXT NOT NULL DEFAULT '',
	  recipient_ids TEXT[] NOT NULL DEFAULT '{}',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	// internal correspondence («مکاتبات داخلی»): letters that climb the organisation chart; every step is in data.history
	`CREATE SEQUENCE IF NOT EXISTS internal_letters_seq`,
	`CREATE TABLE IF NOT EXISTS internal_letters (
	  id TEXT PRIMARY KEY,
	  sender_id TEXT NOT NULL DEFAULT '',
	  holder_id TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT 'IN_CHAIN',
	  people TEXT[] NOT NULL DEFAULT '{}',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	// incoming letters («نامه‌های وارده»): the register of official letters that arrive from outside; referred = the colleagues it was referred to
	// the letter archive («بایگانی» in correspondence): folders (up to three levels) and the letters filed in them
	`CREATE TABLE IF NOT EXISTS archive_folders (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
	`CREATE TABLE IF NOT EXISTS archive_items (id TEXT PRIMARY KEY, folder_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, ref_id TEXT NOT NULL, archived_by TEXT NOT NULL DEFAULT '', data JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (kind, ref_id))`,
	`CREATE SEQUENCE IF NOT EXISTS incoming_letters_seq`,
	`CREATE TABLE IF NOT EXISTS incoming_categories (name TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
	`CREATE TABLE IF NOT EXISTS incoming_letters (
	  id TEXT PRIMARY KEY,
	  referred TEXT[] NOT NULL DEFAULT '{}',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	// one-time download links of a signed letter's PDF: only the hash of the secret is kept; the file is wiped from the row the moment it is downloaded (and never served after it expires)
	`CREATE TABLE IF NOT EXISTS oneshot_links (
	  id TEXT PRIMARY KEY,
	  token_hash TEXT NOT NULL UNIQUE,
	  transfer_id TEXT NOT NULL DEFAULT '',
	  file_name TEXT NOT NULL DEFAULT '',
	  size INT NOT NULL DEFAULT 0,
	  created_by TEXT NOT NULL DEFAULT '',
	  created_by_name TEXT NOT NULL DEFAULT '',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  expires_at TIMESTAMPTZ NOT NULL,
	  used_at TIMESTAMPTZ,
	  used_ip TEXT NOT NULL DEFAULT '',
	  revoked BOOLEAN NOT NULL DEFAULT false,
	  data BYTEA
	)`,
	`CREATE INDEX IF NOT EXISTS oneshot_transfer_idx ON oneshot_links (transfer_id, created_at DESC)`,
	`ALTER TABLE oneshot_links ADD COLUMN IF NOT EXISTS max_uses INT NOT NULL DEFAULT 1`,
	`ALTER TABLE oneshot_links ADD COLUMN IF NOT EXISTS uses INT NOT NULL DEFAULT 0`,
	`CREATE TABLE IF NOT EXISTS warranties (
	  id TEXT PRIMARY KEY,
	  customer_id TEXT NOT NULL DEFAULT '',
	  serial TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT 'ACTIVE',
	  year INT NOT NULL DEFAULT 0,
	  seq INT NOT NULL DEFAULT 0,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS warranties_customer_idx ON warranties (customer_id)`,
	`CREATE TABLE IF NOT EXISTS warranty_claims (
	  id TEXT PRIMARY KEY,
	  warranty_id TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT 'RECEIVED',
	  year INT NOT NULL DEFAULT 0,
	  seq INT NOT NULL DEFAULT 0,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS warranty_claims_warranty_idx ON warranty_claims (warranty_id)`,
	`CREATE TABLE IF NOT EXISTS support_plans (
	  id TEXT PRIMARY KEY,
	  sort INT NOT NULL DEFAULT 0,
	  active BOOLEAN NOT NULL DEFAULT true,
	  data JSONB NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS support_subs (
	  id TEXT PRIMARY KEY,
	  customer_id TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT 'ACTIVE',
	  year INT NOT NULL DEFAULT 0,
	  seq INT NOT NULL DEFAULT 0,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS support_subs_customer_idx ON support_subs (customer_id)`,
	`ALTER TABLE support_subs ADD COLUMN IF NOT EXISTS portal_hash TEXT NOT NULL DEFAULT ''`,
	`CREATE TABLE IF NOT EXISTS support_tickets (
	  id TEXT PRIMARY KEY,
	  sub_id TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT 'OPEN',
	  year INT NOT NULL DEFAULT 0,
	  seq INT NOT NULL DEFAULT 0,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS net_events (
	  id BIGSERIAL PRIMARY KEY,
	  at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  kind TEXT NOT NULL,
	  seconds INT NOT NULL DEFAULT 0,
	  version TEXT NOT NULL DEFAULT '',
	  detail TEXT NOT NULL DEFAULT ''
	)`,
	`CREATE TABLE IF NOT EXISTS net_heartbeat (
	  id INT PRIMARY KEY,
	  at TIMESTAMPTZ NOT NULL,
	  version TEXT NOT NULL DEFAULT ''
	)`,
	`CREATE TABLE IF NOT EXISTS leave_requests (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  status TEXT NOT NULL DEFAULT 'PENDING',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS leave_requests_user_idx ON leave_requests (user_id, created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS daily_reports (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  report_date TEXT NOT NULL,
	  recipient_ids TEXT[] NOT NULL DEFAULT '{}',
	  data JSONB NOT NULL,
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS daily_reports_user_idx ON daily_reports (user_id, report_date DESC)`,
	`CREATE INDEX IF NOT EXISTS daily_reports_date_idx ON daily_reports (report_date DESC)`,
	`CREATE INDEX IF NOT EXISTS daily_reports_recipients_idx ON daily_reports USING GIN (recipient_ids)`,
	// warehouse: products, warehouses, documents and the movements that make up the stock
	`CREATE TABLE IF NOT EXISTS wh_warehouses (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS wh_products (
	  id TEXT PRIMARY KEY,
	  code TEXT NOT NULL UNIQUE,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS wh_product_images (
	  id TEXT NOT NULL,
	  n INT NOT NULL DEFAULT 0,
	  mime TEXT NOT NULL,
	  data BYTEA NOT NULL,
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  PRIMARY KEY (id, n)
	)`,
	// a table made by the first version (one photo per product, key = id) becomes the numbered one
	`ALTER TABLE wh_product_images ADD COLUMN IF NOT EXISTS n INT NOT NULL DEFAULT 0`,
	`DO $$ BEGIN
	  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'wh_product_images'::regclass AND contype = 'p' AND array_length(conkey, 1) = 2) THEN
	    ALTER TABLE wh_product_images DROP CONSTRAINT IF EXISTS wh_product_images_pkey;
	    ALTER TABLE wh_product_images ADD PRIMARY KEY (id, n);
	  END IF;
	END $$`,
	`CREATE TABLE IF NOT EXISTS wh_docs (
	  id TEXT PRIMARY KEY,
	  kind TEXT NOT NULL,
	  number INT NOT NULL,
	  data JSONB NOT NULL,
	  voided BOOLEAN NOT NULL DEFAULT false,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  UNIQUE (kind, number)
	)`,
	`CREATE TABLE IF NOT EXISTS wh_moves (
	  id BIGSERIAL PRIMARY KEY,
	  doc_id TEXT NOT NULL,
	  product_id TEXT NOT NULL,
	  warehouse_id TEXT NOT NULL,
	  qty NUMERIC(18,3) NOT NULL,
	  doc_date DATE NOT NULL,
	  voided BOOLEAN NOT NULL DEFAULT false
	)`,
	`CREATE INDEX IF NOT EXISTS wh_moves_stock_idx ON wh_moves (product_id, warehouse_id) WHERE NOT voided`,
	`CREATE INDEX IF NOT EXISTS wh_moves_doc_idx ON wh_moves (doc_id)`,
	// keys for other programs (the secret itself is never stored, only its hash)
	`CREATE TABLE IF NOT EXISTS api_keys (
	  id TEXT PRIMARY KEY,
	  name TEXT NOT NULL,
	  key_hash TEXT NOT NULL UNIQUE,
	  prefix TEXT NOT NULL,
	  scopes TEXT[] NOT NULL DEFAULT '{}',
	  act_as TEXT NOT NULL,
	  created_by TEXT,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  last_used_at TIMESTAMPTZ,
	  expires_at TIMESTAMPTZ,
	  uses BIGINT NOT NULL DEFAULT 0
	)`,
	// personal reminders
	`CREATE TABLE IF NOT EXISTS reminders (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  title TEXT NOT NULL,
	  note TEXT NOT NULL DEFAULT '',
	  due_at TIMESTAMPTZ NOT NULL,
	  repeat TEXT NOT NULL DEFAULT 'none',
	  status TEXT NOT NULL DEFAULT 'pending',
	  fired_at TIMESTAMPTZ,
	  done_at TIMESTAMPTZ,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// expiry days to be renewed in time (insurance, inspection, licence...): each warning is a reminder of the person
	`CREATE TABLE IF NOT EXISTS reminder_deadlines (
	  id TEXT PRIMARY KEY,
	  user_id TEXT NOT NULL,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// scans of the papers of a deadline (the insurance policy, the card …)
	`CREATE TABLE IF NOT EXISTS deadline_files (
	  id TEXT PRIMARY KEY,
	  deadline_id TEXT NOT NULL,
	  user_id TEXT NOT NULL,
	  name TEXT NOT NULL,
	  mime TEXT NOT NULL,
	  size INT NOT NULL,
	  data BYTEA NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS deadline_files_idx ON deadline_files (deadline_id)`,
	`CREATE INDEX IF NOT EXISTS reminders_user_idx ON reminders (user_id, status, due_at)`,
	`CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (status, due_at)`,
	`ALTER TABLE reminders ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE reminders ADD COLUMN IF NOT EXISTS ref TEXT NOT NULL DEFAULT ''`,
	// meeting minutes («صورتجلسه»): one document per sheet; the colleagues named in it are kept apart so the list can be filtered
	`CREATE TABLE IF NOT EXISTS minutes (
	  id TEXT PRIMARY KEY,
	  author_id TEXT NOT NULL,
	  attendee_ids TEXT[] NOT NULL DEFAULT '{}',
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS minutes_author_idx ON minutes (author_id)`,
	// the archive of minutes is never emptied: a finalised sheet cannot be deleted, not even by a mistaken query
	`CREATE OR REPLACE FUNCTION protect_final_minutes() RETURNS trigger AS $$
	BEGIN
	  IF OLD.data->>'status' = 'FINAL' THEN
	    RAISE EXCEPTION 'a finalised minutes sheet cannot be deleted';
	  END IF;
	  RETURN OLD;
	END;
	$$ LANGUAGE plpgsql`,
	`DROP TRIGGER IF EXISTS minutes_protect ON minutes`,
	`CREATE TRIGGER minutes_protect BEFORE DELETE ON minutes FOR EACH ROW EXECUTE FUNCTION protect_final_minutes()`,
	// contracts («قراردادها») with the secretariat register: one document per contract; the register number counts anew every Jalali year
	`CREATE TABLE IF NOT EXISTS contracts (
	  id TEXT PRIMARY KEY,
	  author_id TEXT NOT NULL,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS contracts_author_idx ON contracts (author_id)`,
	// the scanned, hand-signed copy of a finalised minutes sheet
	`CREATE TABLE IF NOT EXISTS minutes_scans (
	  id TEXT PRIMARY KEY,
	  minutes_id TEXT NOT NULL,
	  name TEXT NOT NULL,
	  mime TEXT NOT NULL,
	  size INT NOT NULL,
	  uploaded_by TEXT NOT NULL,
	  data BYTEA NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS minutes_scans_idx ON minutes_scans (minutes_id)`,
	`CREATE TABLE IF NOT EXISTS contract_seq (year INT PRIMARY KEY, n INT NOT NULL)`,
	// staff exams: the question bank, the exams the manager starts, and one attempt per person (with a copy of the questions as asked)
	`CREATE TABLE IF NOT EXISTS exam_questions (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS exams (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS exam_attempts (
	  exam_id TEXT NOT NULL,
	  user_id TEXT NOT NULL,
	  data JSONB NOT NULL,
	  submitted BOOLEAN NOT NULL DEFAULT false,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  PRIMARY KEY (exam_id, user_id)
	)`,
	// recruitment: job openings, applicants (form + exam + decisions) and the résumés they attach
	`CREATE TABLE IF NOT EXISTS recruit_jobs (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS recruit_candidates (
	  id TEXT PRIMARY KEY,
	  job_id TEXT NOT NULL,
	  token TEXT NOT NULL UNIQUE,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS recruit_cand_job_idx ON recruit_candidates (job_id)`,
	`CREATE TABLE IF NOT EXISTS recruit_files (
	  id TEXT PRIMARY KEY,
	  candidate_id TEXT NOT NULL,
	  name TEXT NOT NULL,
	  mime TEXT NOT NULL,
	  size INT NOT NULL,
	  data BYTEA NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// chat groups: visible only to their members (member_ids)
	`CREATE TABLE IF NOT EXISTS chat_groups (
	  id TEXT PRIMARY KEY,
	  name TEXT NOT NULL,
	  member_ids TEXT[] NOT NULL DEFAULT '{}',
	  created_by TEXT NOT NULL DEFAULT '',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS chat_groups_members_idx ON chat_groups USING GIN (member_ids)`,
	`CREATE TABLE IF NOT EXISTS chat_group_messages (
	  id TEXT PRIMARY KEY,
	  group_id TEXT NOT NULL,
	  sender_id TEXT NOT NULL,
	  text TEXT NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS chat_group_msgs_idx ON chat_group_messages (group_id, created_at)`,
	`CREATE TABLE IF NOT EXISTS chat_group_reads (
	  group_id TEXT NOT NULL,
	  user_id TEXT NOT NULL,
	  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  PRIMARY KEY (group_id, user_id)
	)`,
	// ready-made samples («نمونه قرارداد»): written by hand or by the AI from a demo brief, used later as the start of a new contract
	`CREATE TABLE IF NOT EXISTS contract_templates (
	  id TEXT PRIMARY KEY,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	// the register is a record: a contract that has a number in it cannot be deleted, not even by a mistaken query
	`CREATE OR REPLACE FUNCTION protect_registered_contracts() RETURNS trigger AS $$
	BEGIN
	  IF COALESCE(OLD.data->>'number', '') <> '' THEN
	    RAISE EXCEPTION 'a registered contract cannot be deleted';
	  END IF;
	  RETURN OLD;
	END;
	$$ LANGUAGE plpgsql`,
	`DROP TRIGGER IF EXISTS contracts_protect ON contracts`,
	`CREATE TRIGGER contracts_protect BEFORE DELETE ON contracts FOR EACH ROW EXECUTE FUNCTION protect_registered_contracts()`,
	// the bridge to the accounting program Sepidar: asks (jobs), what is known about each record there (links) and copies of its data (cache)
	`CREATE TABLE IF NOT EXISTS sepidar_jobs (
	  id TEXT PRIMARY KEY,
	  kind TEXT NOT NULL,
	  ref TEXT NOT NULL DEFAULT '',
	  data JSONB NOT NULL DEFAULT '{}',
	  status TEXT NOT NULL DEFAULT 'pending',
	  created_by TEXT,
	  created_by_name TEXT NOT NULL DEFAULT '',
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  started_at TIMESTAMPTZ,
	  finished_at TIMESTAMPTZ,
	  result JSONB NOT NULL DEFAULT '{}'
	)`,
	`CREATE INDEX IF NOT EXISTS sepidar_jobs_status_idx ON sepidar_jobs (status, created_at)`,
	`CREATE TABLE IF NOT EXISTS sepidar_links (
	  kind TEXT NOT NULL,
	  ref TEXT NOT NULL,
	  sepidar_id BIGINT NOT NULL,
	  number BIGINT,
	  data JSONB NOT NULL DEFAULT '{}',
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  PRIMARY KEY (kind, ref)
	)`,
	`CREATE TABLE IF NOT EXISTS sepidar_cache (
	  key TEXT PRIMARY KEY,
	  data JSONB NOT NULL DEFAULT '[]',
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS crm_customers (
	  id TEXT PRIMARY KEY,
	  owner_id TEXT,
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS crm_customers_owner_idx ON crm_customers (owner_id)`,
	`CREATE TABLE IF NOT EXISTS crm_deals (
	  id TEXT PRIMARY KEY,
	  customer_id TEXT,
	  owner_id TEXT,
	  data JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS crm_deals_customer_idx ON crm_deals (customer_id)`,
	`CREATE TABLE IF NOT EXISTS crm_activities (
	  id TEXT PRIMARY KEY,
	  customer_id TEXT,
	  owner_id TEXT,
	  data JSONB NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS crm_activities_customer_idx ON crm_activities (customer_id, created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS sms_log (
	  id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  sent_by TEXT NOT NULL DEFAULT '',
	  to_num TEXT NOT NULL DEFAULT '',
	  text TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT '',
	  detail TEXT NOT NULL DEFAULT ''
	)`,
	`CREATE INDEX IF NOT EXISTS sms_log_created_idx ON sms_log (created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS msgr_log (
	  id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  sent_by TEXT NOT NULL DEFAULT '',
	  channel TEXT NOT NULL DEFAULT '',
	  chat TEXT NOT NULL DEFAULT '',
	  text TEXT NOT NULL DEFAULT '',
	  status TEXT NOT NULL DEFAULT '',
	  detail TEXT NOT NULL DEFAULT ''
	)`,
	`CREATE TABLE IF NOT EXISTS notify_sounds (
	  id TEXT PRIMARY KEY,
	  name TEXT NOT NULL,
	  mime TEXT NOT NULL,
	  data BYTEA NOT NULL,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE TABLE IF NOT EXISTS voip_calls (
	  id TEXT PRIMARY KEY,
	  started_at TIMESTAMPTZ NOT NULL,
	  answered_at TIMESTAMPTZ,
	  ended_at TIMESTAMPTZ,
	  direction TEXT NOT NULL,
	  status TEXT NOT NULL,
	  ext TEXT NOT NULL DEFAULT '',
	  exts TEXT[] NOT NULL DEFAULT '{}',
	  user_id TEXT NOT NULL DEFAULT '',
	  other_num TEXT NOT NULL DEFAULT '',
	  other_name TEXT NOT NULL DEFAULT '',
	  customer_id TEXT NOT NULL DEFAULT '',
	  customer_name TEXT NOT NULL DEFAULT '',
	  duration_sec INT NOT NULL DEFAULT 0
	)`,
	`CREATE TABLE IF NOT EXISTS ai_sales_reports (
	  id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  period_days INT NOT NULL DEFAULT 30,
	  trigger TEXT NOT NULL DEFAULT 'manual',
	  created_by TEXT NOT NULL DEFAULT '',
	  payload JSONB NOT NULL,
	  report JSONB NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS ai_sales_reports_at_idx ON ai_sales_reports (created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS ai_customer_analyses (
	  customer_id TEXT PRIMARY KEY,
	  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	  created_by TEXT NOT NULL DEFAULT '',
	  result JSONB NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS voip_transcripts (
	  call_id TEXT PRIMARY KEY,
	  status TEXT NOT NULL,
	  text TEXT NOT NULL DEFAULT '',
	  error TEXT NOT NULL DEFAULT '',
	  model TEXT NOT NULL DEFAULT '',
	  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS voip_calls_started_idx ON voip_calls (started_at DESC)`,
	`CREATE INDEX IF NOT EXISTS voip_calls_exts_idx ON voip_calls USING GIN (exts)`,
	// the user approved removing the fake outgoing calls that follow-me helper channels (FMGL / FMPR) left in the history,
	// together with the rows made in the very same seconds; it does nothing once they are gone
	`DELETE FROM voip_calls v WHERE v.direction = 'out' AND (v.other_num ~ '^FM(PR|GL)-' OR v.other_num = 'n'
	   OR EXISTS (SELECT 1 FROM voip_calls f WHERE f.direction = 'out' AND (f.other_num ~ '^FM(PR|GL)-' OR f.other_num = 'n')
	              AND abs(extract(epoch FROM (f.started_at - v.started_at))) < 3 AND f.id <> v.id))`,
	`CREATE TABLE IF NOT EXISTS settings (
	  key TEXT PRIMARY KEY,
	  data JSONB NOT NULL
	)`,
}

// Init connects (waiting for the database container to be ready), creates the schema and seeds the first admin.
func Init(ctx context.Context, cfg config.Config) error {
	var err error
	Pool, err = pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	for attempt := 1; ; attempt++ {
		if err = Pool.Ping(ctx); err == nil {
			break
		}
		if attempt >= 30 {
			return err
		}
		time.Sleep(2 * time.Second)
	}
	for _, stmt := range schema {
		if _, err := Pool.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	// A unit manager (DEPT_ADMIN) no longer has every right just for the role: the top administrator ticks what they may use. Once, the rights
	// the role used to give are written on each existing unit manager as ticks, so nothing is lost the moment this version starts.
	if _, err := Pool.Exec(ctx, `UPDATE users SET data = data || '{"canUseTasks":true,"canUseCrm":true,"canSeeTeamCrm":true,"canViewStats":true,"canSendSms":true,"canUseWarehouse":true,"canUseWarranty":true,"canPostAnnouncements":true,"deptRightsKept":true}'::jsonb
		WHERE data->>'role' = 'DEPT_ADMIN' AND data->>'deptRightsKept' IS NULL`); err != nil {
		return err
	}
	return seed(ctx, cfg)
}

func seed(ctx context.Context, cfg config.Config) error {
	var n int
	if err := Pool.QueryRow(ctx, `SELECT count(*)::int FROM users`).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	if cfg.AdminPassword == "" {
		log.Fatal("ADMIN_PASSWORD must be set to create the first admin user")
	}
	// no well-known first password on a real installation (the public demo keeps its own)
	if !cfg.Demo {
		low := strings.ToLower(strings.TrimSpace(cfg.AdminPassword))
		if len(cfg.AdminPassword) < 10 || low == "change-me" || low == "admin" || low == "admin1234" || low == "password" || low == "12345678" || strings.HasPrefix(low, "change-me") {
			log.Fatal("ADMIN_PASSWORD is too weak or still the example value: use at least 10 random characters (install.sh makes one for you)")
		}
	}
	dept := jsonx.M{"id": "dept-general", "name": "مدیریت کل", "code": "HQ", "color": "#6E1B1B", "defaultQuotaGB": 100}
	if _, err := Pool.Exec(ctx, `INSERT INTO departments (id, data) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING`, "dept-general", jsonx.Encode(dept)); err != nil {
		return err
	}
	admin := jsonx.M{
		"id": "usr-admin", "fullName": cfg.AdminName, "email": cfg.AdminEmail, "avatarUrl": "", "avatarInitials": "مد",
		"role": "SUPER_ADMIN", "departmentId": "dept-general", "departmentName": "مدیریت کل",
		"storageQuotaGB": 1000, "storageUsedGB": 0, "isActive": true, "lastLogin": "تاکنون وارد نشده",
		"canSendOfficialLetters": true, "canSignOfficialLetters": true,
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(cfg.AdminPassword), 10)
	if err != nil {
		return err
	}
	if _, err := Pool.Exec(ctx, `INSERT INTO users (id, email, password_hash, data) VALUES ($1, $2, $3, $4::jsonb)`,
		"usr-admin", cfg.AdminEmail, string(hash), jsonx.Encode(admin)); err != nil {
		return err
	}
	log.Printf("Seeded first admin user: %s", cfg.AdminEmail)
	return nil
}

// RawList runs a query whose single column is a JSONB document and returns the documents untouched.
func RawList(ctx context.Context, sql string, args ...any) ([]json.RawMessage, error) {
	rows, err := Pool.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		out = append(out, json.RawMessage(raw))
	}
	return out, rows.Err()
}

// BackfillDealCreators fills «who created this opportunity» for the opportunities made before that was recorded, with the
// best information there is: their main owner (marked as a guess, createdByGuess, so the page can say so). Safe to run again.
func BackfillDealCreators(ctx context.Context) {
	tag, err := Pool.Exec(ctx, `UPDATE crm_deals SET data = data || jsonb_build_object(
		  'createdById', COALESCE(NULLIF(data->>'ownerId', ''), owner_id, ''),
		  'createdByName', COALESCE(data->>'ownerName', ''),
		  'createdByGuess', true)
		WHERE COALESCE(data->>'createdById', '') = '' AND COALESCE(NULLIF(data->>'ownerId', ''), owner_id, '') <> ''`)
	if err != nil {
		log.Printf("store: backfill of deal creators: %v", err)
		return
	}
	if n := tag.RowsAffected(); n > 0 {
		log.Printf("store: %d opportunities got their owner as creator", n)
	}
}
