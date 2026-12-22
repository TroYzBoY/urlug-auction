-- ─────────────────────────────────────────────────────────────────────────────
-- URLUG — schema
--
-- Postgres. Apply with `npm run db:migrate` (idempotent — safe to re-run).
--
-- Three rules this schema exists to enforce, because the front-end cannot:
--
--   1. `bids` is APPEND-ONLY. No UPDATE, no DELETE, ever. When a bidder
--      disputes a result this table is the evidence, and evidence that can be
--      edited is not evidence.
--   2. Balance is a SUM over `ledger_entries`, not a number someone can set.
--      `balances` is a cache written in the same transaction, with a periodic
--      reconciliation query in db/reconcile.sql to prove the two agree.
--   3. Money is INTEGER POINTS. 1 point = 1000₮ (POINT_MNT in
--      src/lib/auction.ts). No floats anywhere near a price.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Users ────────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE user_role   AS ENUM ('bidder', 'admin');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE user_status AS ENUM ('active', 'suspended', 'closed');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS users (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone             TEXT        NOT NULL UNIQUE,
  name              TEXT        NOT NULL,
  password_hash     TEXT        NOT NULL,
  -- Anonymised label shown in the bid feed, e.g. "Т-207". Assigned once and
  -- never reused: a paddle that changes hands makes the feed a lie.
  paddle            TEXT        NOT NULL UNIQUE,
  phone_verified_at TIMESTAMPTZ,
  role              user_role   NOT NULL DEFAULT 'bidder',
  status            user_status NOT NULL DEFAULT 'active',
  -- Which version of the rules they accepted, and when.
  terms_version     TEXT,
  terms_accepted_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS users_phone_idx ON users (phone);

-- ── Sessions ─────────────────────────────────────────────────────────────────
-- Only the SHA-256 of the session token is stored. A database dump therefore
-- does not hand the reader a set of working sessions.

CREATE TABLE IF NOT EXISTS sessions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash   TEXT        NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  ip           TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_idx    ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- ── One-time codes (phone verification, password reset) ──────────────────────
-- Hashed like passwords. `attempts` is what stops a six-digit code from being
-- guessed: five tries and the code is dead, regardless of rate limits.
--
-- Keyed by the account's phone for both purposes, but only `verify` codes go
-- by SMS. A `reset` code is emailed to `users.email` — see src/lib/sms.ts.

CREATE TABLE IF NOT EXISTS otp_codes (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone       TEXT        NOT NULL,
  purpose     TEXT        NOT NULL CHECK (purpose IN ('verify', 'reset')),
  code_hash   TEXT        NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  attempts    INT         NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS otp_lookup_idx ON otp_codes (phone, purpose, created_at DESC);

-- ── Catalogue ────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE lot_status AS ENUM ('upcoming', 'live', 'sold', 'unsold');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS lots (
  -- Catalogue code is the natural key and is what appears in the URL.
  id                 TEXT        PRIMARY KEY,
  code               TEXT        NOT NULL,
  title              TEXT        NOT NULL,
  maker              TEXT        NOT NULL,
  year               TEXT        NOT NULL,
  category           TEXT        NOT NULL,
  note               TEXT        NOT NULL,
  provenance         TEXT        NOT NULL,
  condition          TEXT        NOT NULL,
  dimensions         TEXT        NOT NULL,
  estimate_low_pts   INT         NOT NULL CHECK (estimate_low_pts  >= 0),
  estimate_high_pts  INT         NOT NULL CHECK (estimate_high_pts >= estimate_low_pts),
  opening_pts        INT         NOT NULL CHECK (opening_pts       >= 0),
  image              TEXT,
  starts_at          TIMESTAMPTZ NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lots_starts_idx ON lots (starts_at);

-- ── The format: the last to press wins ──────────────────────────────────────
--
-- Not an auction. Every press of a lot's button costs `press_cost_pts`, charged
-- from the presser's balance (`placeBid` in src/lib/repo/bids.ts); each press
-- resets the bid clock; when the clock finally runs out, whoever pressed LAST
-- takes the lot — or the admin's instant winner, if one was chosen. Set per lot
-- by an admin, and fixed once the lot opens: changing what a press costs while
-- people are pressing would change what the presses already made meant.
--
-- `opening_pts` and the estimates are left from the auction format. The
-- estimates still describe what an item is worth when given; nothing reads
-- `opening_pts` any more.
ALTER TABLE lots ADD COLUMN IF NOT EXISTS press_cost_pts INT NOT NULL DEFAULT 1
  CHECK (press_cost_pts > 0);

-- ── Live auction state ───────────────────────────────────────────────────────
--
-- One row per lot. This row is the SERIALIZATION POINT: every bid takes
-- `SELECT ... FOR UPDATE` on it, so two bids arriving in the same millisecond
-- are ordered by the database rather than by luck.
--
-- The three clocks are stored as absolute timestamps, never as durations, so a
-- reader never has to know when the row was written to interpret it.

DO $$ BEGIN
  CREATE TYPE auction_outcome AS ENUM ('scheduled', 'running', 'review', 'sold', 'unsold');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS auctions (
  lot_id            TEXT            PRIMARY KEY REFERENCES lots (id) ON DELETE CASCADE,
  opens_at          TIMESTAMPTZ     NOT NULL,
  round             INT             NOT NULL DEFAULT 1 CHECK (round BETWEEN 1 AND 6),
  current_pts       INT             NOT NULL CHECK (current_pts >= 0),
  leader_user_id    BIGINT          REFERENCES users (id) ON DELETE SET NULL,
  leader_paddle     TEXT,
  bid_clock_ends_at TIMESTAMPTZ     NOT NULL,
  round_ends_at     TIMESTAMPTZ     NOT NULL,
  outcome           auction_outcome NOT NULL DEFAULT 'scheduled',
  hammer_round      INT,
  settled_at        TIMESTAMPTZ,
  bid_count         INT             NOT NULL DEFAULT 0,
  -- Bumped on every write. Lets a reader detect a stale snapshot without
  -- comparing timestamps that may be equal at millisecond resolution.
  version           BIGINT          NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ     NOT NULL DEFAULT now()
);

-- The ticker scans for auctions whose clocks are due. Both predicates are
-- cheap because settled rows drop out of the index.
CREATE INDEX IF NOT EXISTS auctions_due_idx
  ON auctions (bid_clock_ends_at, round_ends_at)
  WHERE outcome IN ('scheduled', 'running');

-- ── Who was awarded the lot ──────────────────────────────────────────────────
--
-- `review` was where a closed lot waited for a person to name its winner. Lots
-- no longer wait: the instant the clocks close one it is sold to its winner —
-- the instant winner below, or the last presser — or unsold if nobody pressed.
-- The value stays because Postgres cannot drop an enum value; nothing writes
-- it, and the ticker hands over any row an older version left there.
--
-- ⚠ ADD VALUE runs inside migrate.ts's single transaction, which Postgres 12+
-- allows *provided the new value is not used in the same transaction*. Nothing
-- below writes the literal 'review'; do not add an index or a CHECK that does,
-- or this file stops applying to any database that predates the value.
ALTER TYPE auction_outcome ADD VALUE IF NOT EXISTS 'review';

-- When the lot was handed over, and by whom: the admin who chose its instant
-- winner, NULL for the last presser. `settled_at` records when PRESSING
-- stopped — the same instant now, but kept apart for lots decided by hand
-- under an older version, when the two could be days apart.
ALTER TABLE auctions ADD COLUMN IF NOT EXISTS awarded_at TIMESTAMPTZ;
ALTER TABLE auctions ADD COLUMN IF NOT EXISTS awarded_by BIGINT
  REFERENCES users (id) ON DELETE SET NULL;

-- `manual_award` used to choose, per lot, between a person naming the winner
-- and the clock handing the lot to the standing leader. Nobody names a winner
-- after the fact any more, so it means nothing and goes. Lots the clock sold
-- keep `awarded_by` NULL, which is how the record still tells them apart.
ALTER TABLE auctions DROP COLUMN IF EXISTS manual_award;

-- A winner chosen while the lot is still taking bids. Bidding carries on as
-- normal; when it stops, the lot goes straight to this bidder at their own top
-- bid (`closeBidding` in src/lib/repo/award.ts), and `designated_by` becomes
-- `awarded_by`. NULL: nobody chose, and the last presser takes it.
--
-- Server-side only, like every decision: no state a bidder can read carries
-- it, so the room looks the same until the result is announced.
ALTER TABLE auctions ADD COLUMN IF NOT EXISTS designated_user_id BIGINT
  REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE auctions ADD COLUMN IF NOT EXISTS designated_by BIGINT
  REFERENCES users (id) ON DELETE SET NULL;

-- ── Bids — APPEND ONLY ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS bids (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lot_id          TEXT        NOT NULL REFERENCES lots (id) ON DELETE RESTRICT,
  user_id         BIGINT      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  paddle          TEXT        NOT NULL,
  points          INT         NOT NULL CHECK (points > 0),
  round           INT         NOT NULL CHECK (round BETWEEN 1 AND 6),
  placed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Client-generated. A retried request after a dropped connection resolves to
  -- the bid that already landed instead of placing a second one.
  idempotency_key TEXT        NOT NULL,
  ip              TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS bids_idempotency_idx ON bids (lot_id, idempotency_key);
-- `points` is each presser's own running count (see `cost_pts` below), so ONE
-- presser can never hold the same count twice on a lot — two different
-- pressers can, and always will. (It was (lot_id, points) while the lot had
-- one shared price.)
DROP INDEX IF EXISTS bids_price_idx;
CREATE UNIQUE INDEX IF NOT EXISTS bids_user_price_idx ON bids (lot_id, user_id, points);
CREATE INDEX        IF NOT EXISTS bids_feed_idx       ON bids (lot_id, id DESC);
CREATE INDEX        IF NOT EXISTS bids_user_idx       ON bids (user_id, placed_at DESC);

-- Enforce append-only in the database, not merely by convention in the code.
CREATE OR REPLACE FUNCTION bids_are_immutable() RETURNS TRIGGER AS $$
BEGIN
  -- The one way a row here goes: an admin deleting the whole lot
  -- (deleteLot in src/lib/repo/admin-write.ts), which names that lot for its
  -- own transaction only. Anything else is refused.
  IF TG_OP = 'DELETE' AND OLD.lot_id = current_setting('rubyx.purge_lot', true) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'bids is append-only (attempted %)', TG_OP;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS bids_no_update ON bids;
CREATE TRIGGER bids_no_update BEFORE UPDATE OR DELETE ON bids
  FOR EACH ROW EXECUTE FUNCTION bids_are_immutable();

-- How much of the bid clock was left when the server accepted this bid, in ms.
--
-- Measured by `placeBid` under the auction row lock, from the same instant it
-- used to decide the bid was in time — so it is the server's answer to "how
-- close to the wire was it", not the bidder's screen's. The room's final-round
-- log shows it to three decimals. Written once with the row like everything
-- else here; NULL for bids placed before it was recorded.
ALTER TABLE bids ADD COLUMN IF NOT EXISTS clock_left_ms INT
  CHECK (clock_left_ms IS NULL OR clock_left_ms >= 0);

-- One row is one PRESS. `points` holds the presser's running count on the lot —
-- 1 for their first press, 2 for their second — which is what the room shows
-- beside each press. (Rows from the auction format hold a price instead.)
-- `cost_pts` is what that press was charged, a copy of the lot's price at the
-- time; the matching ledger row is kind 'press' with this row as its ref.
ALTER TABLE bids ADD COLUMN IF NOT EXISTS cost_pts INT
  CHECK (cost_pts IS NULL OR cost_pts > 0);

-- ── Participation ────────────────────────────────────────────────────────────
--
-- `hasBid` in RoomState comes from here. It is what separates a normal raise
-- from a late entry (round × LATE_ENTRY_MULTIPLIER), so it must be a server
-- fact — a client that could claim `hasBid: true` would bypass the late-entry
-- floor entirely.

CREATE TABLE IF NOT EXISTS lot_participants (
  lot_id           TEXT        NOT NULL REFERENCES lots (id)  ON DELETE CASCADE,
  user_id          BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  entered_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  entered_in_round INT         NOT NULL,
  -- Charged once per lot, at entry, whether or not they go on to bid.
  join_fee_pts     INT         NOT NULL DEFAULT 0,
  first_bid_at     TIMESTAMPTZ,
  PRIMARY KEY (lot_id, user_id)
);

-- ── Money ────────────────────────────────────────────────────────────────────
--
-- Double-entry-ish: every movement is a row. `balances` is a cache of the sum,
-- written in the same transaction, and CHECK (pts >= 0) is the last line of
-- defence against a negative balance surviving a logic bug.

CREATE TABLE IF NOT EXISTS ledger_entries (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  delta_pts  INT         NOT NULL CHECK (delta_pts <> 0),
  kind       TEXT        NOT NULL CHECK (kind IN (
                'topup', 'join_fee', 'hammer_settlement', 'refund', 'adjustment', 'bonus'
             )),
  ref_type   TEXT,
  ref_id     TEXT,
  memo       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 'press' is a press of a lot's button (ref: the bids row). The list is
-- rebuilt rather than added to: CREATE TABLE above does nothing on a database
-- that already has the table, so its CHECK can only grow here. Re-adding it
-- each run is safe — every existing row already satisfies the wider list.
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check CHECK (kind IN (
  'topup', 'join_fee', 'hammer_settlement', 'refund', 'adjustment', 'bonus', 'press'
));

CREATE INDEX IF NOT EXISTS ledger_user_idx ON ledger_entries (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_once_idx
  ON ledger_entries (user_id, kind, ref_type, ref_id)
  WHERE ref_type IS NOT NULL AND ref_id IS NOT NULL;

CREATE OR REPLACE FUNCTION ledger_is_immutable() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only (attempted %)', TG_OP;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ledger_no_update ON ledger_entries;
CREATE TRIGGER ledger_no_update BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_is_immutable();

CREATE TABLE IF NOT EXISTS balances (
  user_id    BIGINT      PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  pts        INT         NOT NULL DEFAULT 0 CHECK (pts >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Audit ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS audit_log (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id BIGINT      REFERENCES users (id) ON DELETE SET NULL,
  action        TEXT        NOT NULL,
  target_type   TEXT,
  target_id     TEXT,
  detail        JSONB,
  ip            TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_actor_idx  ON audit_log (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_action_idx ON audit_log (action, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_target_idx ON audit_log (target_type, target_id, created_at DESC);

-- `staff` is gone. It was a second admin under another name — everything
-- `requireAdmin` guarded, it could do: promote, credit, export every phone
-- number. Anyone still holding it becomes a bidder, with an audit row saying
-- so; an admin promotes them back on purpose if they should keep the panel.
--
-- A value cannot be dropped from a Postgres enum, so the type is rebuilt. The
-- check on pg_enum makes this run once: on a fresh database, or after it has
-- run, the type never had the value and the block does nothing.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'user_role' AND e.enumlabel = 'staff'
  ) THEN
    INSERT INTO audit_log (action, target_type, target_id, detail)
    SELECT 'admin.role_changed', 'user', id::text,
           jsonb_build_object('paddle', paddle, 'from', 'staff', 'to', 'bidder',
                              'reason', 'staff role removed')
      FROM users WHERE role = 'staff';
    UPDATE users SET role = 'bidder', updated_at = now() WHERE role = 'staff';

    ALTER TYPE user_role RENAME TO user_role_with_staff;
    CREATE TYPE user_role AS ENUM ('bidder', 'admin');
    ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
    ALTER TABLE users ALTER COLUMN role TYPE user_role USING role::text::user_role;
    ALTER TABLE users ALTER COLUMN role SET DEFAULT 'bidder';
    DROP TYPE user_role_with_staff;
  END IF;
END $$;

-- ── Rate limiting ────────────────────────────────────────────────────────────
--
-- In the database rather than in process memory on purpose: an in-memory
-- limiter resets on every deploy and is per-instance, so N instances multiply
-- every limit by N. Fixed windows, which over-admit at a boundary by at most
-- one window's allowance — acceptable, and far cheaper than a sliding log.

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT        NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  count        INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limits_sweep_idx ON rate_limits (window_start);

-- ── Contact messages ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contact_messages (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       TEXT        NOT NULL,
  contact    TEXT        NOT NULL,
  topic      TEXT        NOT NULL,
  message    TEXT        NOT NULL,
  ip         TEXT,
  handled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_created_idx ON contact_messages (created_at DESC);

-- ── Top-ups ──────────────────────────────────────────────────────────────────
--
-- A row per attempt to buy points, created before the payment provider is
-- contacted and resolved when it answers. It exists so that "the money left my
-- account but the points never arrived" has a record to investigate rather than
-- being one side's word against the other.
--
-- The provider's own reference is unique, which is what makes crediting
-- idempotent: a webhook delivered three times settles the same row once.

DO $$ BEGIN
  CREATE TYPE topup_status AS ENUM ('pending', 'paid', 'failed', 'expired');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS topups (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       BIGINT       NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  -- What the bidder gets, and what they pay. Both fixed at creation: a package
  -- whose price changes mid-payment is a dispute.
  points        INT          NOT NULL CHECK (points > 0),
  amount_mnt    INT          NOT NULL CHECK (amount_mnt > 0),
  status        topup_status NOT NULL DEFAULT 'pending',
  provider      TEXT         NOT NULL DEFAULT 'qpay',
  -- The provider's invoice id. NULL until it answers.
  provider_ref  TEXT,
  -- Ours, sent to the provider so its callback can find this row.
  reference     TEXT         NOT NULL UNIQUE,
  paid_at       TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ  NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX        IF NOT EXISTS topups_user_idx     ON topups (user_id, created_at DESC);
CREATE INDEX        IF NOT EXISTS topups_pending_idx  ON topups (expires_at) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS topups_provider_idx ON topups (provider, provider_ref)
  WHERE provider_ref IS NOT NULL;

-- ── Consent ──────────────────────────────────────────────────────────────────
--
-- `users.terms_version` records the latest acceptance; this records every one.
-- The question a regulator asks is not "which rules does this bidder accept
-- now" but "which text were they shown on the day they placed that bid", and
-- only a history answers it.

CREATE TABLE IF NOT EXISTS consents (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  document    TEXT        NOT NULL CHECK (document IN ('terms', 'privacy', 'rules', 'age')),
  version     TEXT        NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip          TEXT
);

CREATE INDEX IF NOT EXISTS consents_user_idx ON consents (user_id, accepted_at DESC);

-- Date of birth, for the 18+ requirement. Nullable because the column arrives
-- after the first accounts did; new registrations require it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;

-- ── Watchlist ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS watchlist (
  user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  lot_id     TEXT        NOT NULL REFERENCES lots (id)  ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lot_id)
);

CREATE INDEX IF NOT EXISTS watchlist_lot_idx ON watchlist (lot_id);

-- ── Notifications ────────────────────────────────────────────────────────────
--
-- An outbox, not a send-and-hope. Rows are written inside the transaction that
-- caused them and delivered by a worker afterwards, so a notification can never
-- describe a bid that rolled back, and an SMS gateway being down delays
-- delivery instead of losing it.
--
-- `dedupe_key` is what stops a bidder who is outbid eleven times in the last
-- ten seconds of round 6 receiving eleven messages.

DO $$ BEGIN
  CREATE TYPE notification_channel AS ENUM ('sms', 'inapp');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE notification_status AS ENUM ('pending', 'sent', 'failed', 'skipped');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     BIGINT               NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  channel     notification_channel NOT NULL,
  kind        TEXT                 NOT NULL,
  body        TEXT                 NOT NULL,
  href        TEXT,
  status      notification_status  NOT NULL DEFAULT 'pending',
  attempts    INT                  NOT NULL DEFAULT 0,
  -- Unique per (user, key). Two events that should collapse into one message
  -- share a key; anything genuinely distinct carries a timestamp in its key.
  dedupe_key  TEXT                 NOT NULL,
  read_at     TIMESTAMPTZ,
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ          NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_idx
  ON notifications (user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS notifications_outbox_idx
  ON notifications (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS notifications_inbox_idx
  ON notifications (user_id, id DESC);

-- ── Winner settlement ────────────────────────────────────────────────────────
--
-- What a winner owes, tracked separately from the auction row. The auction says
-- who won and at what price; this says whether they have paid, which is a
-- different question with a different lifecycle.

DO $$ BEGIN
  CREATE TYPE settlement_status AS ENUM ('due', 'paid', 'waived', 'forfeited');
  EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS settlements (
  lot_id     TEXT              PRIMARY KEY REFERENCES lots (id) ON DELETE CASCADE,
  user_id    BIGINT            NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  hammer_pts INT               NOT NULL CHECK (hammer_pts >= 0),
  status     settlement_status NOT NULL DEFAULT 'due',
  -- Terms give the winner seven working days to make contact.
  due_by     TIMESTAMPTZ       NOT NULL,
  paid_at    TIMESTAMPTZ,
  note       TEXT,
  created_at TIMESTAMPTZ       NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ       NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS settlements_user_idx ON settlements (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS settlements_due_idx  ON settlements (due_by) WHERE status = 'due';

-- ── Lot photographs ──────────────────────────────────────────────────────────
--
-- A catalogue entry needs several views of the same object — front, back, the
-- port side, the scuff on the corner — and a bidder committing real money is
-- entitled to all of them. `lots.image` held exactly one, which was enough for
-- an antique shot on a plinth and is not enough for a phone somebody is bidding
-- on sight unseen.
--
-- A table rather than a TEXT[] column, for two reasons that only show up later:
--
--   • `alt` belongs to the image, not to the lot. "Урд тал", "Ар тал",
--     "Хажуу тал" is what a screen reader needs, and one alt for a whole
--     gallery describes nothing.
--   • Reordering is an UPDATE of one row rather than a rewrite of an array,
--     which matters when an operator is dragging thumbnails around.
--
-- `sort_order` decides the gallery order, and position 0 is the cover — the one
-- a card in the catalogue grid shows.

CREATE TABLE IF NOT EXISTS lot_images (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lot_id     TEXT        NOT NULL REFERENCES lots (id) ON DELETE CASCADE,
  url        TEXT        NOT NULL,
  -- What the photograph shows, for a screen reader and for a broken image.
  alt        TEXT        NOT NULL DEFAULT '',
  sort_order INT         NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per position per lot: an operator cannot end up with two covers.
CREATE UNIQUE INDEX IF NOT EXISTS lot_images_order_idx
  ON lot_images (lot_id, sort_order);
CREATE INDEX IF NOT EXISTS lot_images_lot_idx ON lot_images (lot_id, sort_order);

-- Who took the photograph, and under what licence.
--
-- Nullable, because a house photographing its own stock owes nobody a credit.
-- It exists for the case where it does: a CC BY or CC BY-SA image must carry
-- its attribution wherever it is shown, and an image whose provenance lives
-- only in a text file beside it is one nobody can lawfully publish later.
ALTER TABLE lot_images ADD COLUMN IF NOT EXISTS credit TEXT;

-- Family name (овог), kept separate from the given name.
--
-- Mongolian names are an овог and a нэр, and collapsing them into one box makes
-- the pair unrecoverable: nobody can later tell which half of "Мөнхболд
-- Тэмүүлэн" is which, and the two orders are both idiomatic. Asking for them
-- separately is the only way to store what was actually given.
--
-- Nullable, because accounts created before the split have only the one field —
-- and `name` remains the GIVEN name, which is what a room calls somebody and
-- what the bid feed shows.
ALTER TABLE users ADD COLUMN IF NOT EXISTS family_name TEXT;

-- Email. NOT a login credential — accounts are identified and signed in to by
-- phone number. It is where a forgotten password is recovered: the reset code
-- goes to this address and nowhere else (never by SMS). Asked for at
-- registration; older accounts add it on /profile.
--
-- Nullable, because accounts that predate it, and accounts an admin opens at
-- the desk, may have none — and such an account cannot reset its password
-- until one is added.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
CREATE INDEX IF NOT EXISTS users_email_idx ON users (email) WHERE email IS NOT NULL;

-- One account per address, compared case-insensitively. A reset request names
-- only an email, so two accounts sharing one would leave the code's account
-- ambiguous. The application stores it lower-cased; `lower()` here holds the
-- rule for rows written before that, or by hand.
--
-- ⚠ Fails to apply if two existing rows already share an address. Find them
-- first: SELECT lower(email), count(*) FROM users WHERE email IS NOT NULL
--        GROUP BY 1 HAVING count(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key
  ON users (lower(email)) WHERE email IS NOT NULL;

-- ── Uploaded photographs ─────────────────────────────────────────────────────
--
-- What an admin uploads from the lot form, served back by /api/images/<id>.
--
-- In the database rather than on the machine's disk, because the disk is not
-- where anything lives: a deploy replaces the machine, and a second machine
-- would not have the first one's files. Postgres is already the one thing every
-- instance shares and the backups already cover.
--
-- The id is the SHA-256 of the bytes. The same photograph uploaded twice is
-- one row, and since an id can never point at different bytes, the image route
-- can tell browsers to cache it forever.
CREATE TABLE IF NOT EXISTS media (
  id           TEXT        PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  content_type TEXT        NOT NULL
                 CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes        BYTEA       NOT NULL,
  size_bytes   INT         NOT NULL CHECK (size_bytes > 0),
  uploaded_by  BIGINT      REFERENCES users (id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Records that cannot be rewritten ─────────────────────────────────────────
--
-- The audit trail, the consents and the money records are evidence, and
-- evidence an UPDATE can quietly edit is not evidence. `bids` and
-- `ledger_entries` have been append-only from the start; these join them.
--
-- No page and no Server Function deletes any of them. These triggers are what
-- keeps that true for code that has not been written yet — a bug, a script run
-- at the wrong moment, an admin feature somebody adds later.
--
-- What they do not stop: TRUNCATE, which fires no row triggers and is how the
-- test suites reset, and whoever holds the database owner's password, who
-- could drop the trigger first. The answer to that one is the backups and who
-- has the password, not more SQL.

CREATE OR REPLACE FUNCTION refuse_rewrite() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (attempted %)', TG_TABLE_NAME, TG_OP;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_no_rewrite ON audit_log;
CREATE TRIGGER audit_log_no_rewrite BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION refuse_rewrite();

DROP TRIGGER IF EXISTS consents_no_rewrite ON consents;
CREATE TRIGGER consents_no_rewrite BEFORE UPDATE OR DELETE ON consents
  FOR EACH ROW EXECUTE FUNCTION refuse_rewrite();

-- A top-up is never removed. While it is pending, only its outcome may be
-- written — status, provider_ref, paid_at; once it is paid, failed or expired,
-- nothing about it changes again. A paid top-up that could be edited back to
-- pending is a way to credit the same money twice.
CREATE OR REPLACE FUNCTION topups_guard() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'topups is append-only (attempted DELETE)';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'top-up % is % and can no longer change', OLD.reference, OLD.status;
  END IF;
  IF (NEW.id, NEW.user_id, NEW.points, NEW.amount_mnt, NEW.provider,
      NEW.reference, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.points, OLD.amount_mnt, OLD.provider,
      OLD.reference, OLD.created_at) THEN
    RAISE EXCEPTION 'top-up %: only its outcome may change', OLD.reference;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS topups_no_rewrite ON topups;
CREATE TRIGGER topups_no_rewrite BEFORE UPDATE OR DELETE ON topups
  FOR EACH ROW EXECUTE FUNCTION topups_guard();

-- Who won a lot, and for how much, is fixed when the hammer falls. Its status
-- may move on (due → paid); the row may not go, and the winner and the price
-- may not change.
CREATE OR REPLACE FUNCTION settlements_guard() RETURNS TRIGGER AS $$
BEGIN
  -- The one way a row here goes: an admin deleting the whole lot
  -- (deleteLot in src/lib/repo/admin-write.ts), which names that lot for its
  -- own transaction only. Anything else is refused.
  IF TG_OP = 'DELETE' AND OLD.lot_id = current_setting('rubyx.purge_lot', true) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'settlements is append-only (attempted DELETE)';
  END IF;
  IF (NEW.lot_id, NEW.user_id, NEW.hammer_pts, NEW.created_at)
     IS DISTINCT FROM (OLD.lot_id, OLD.user_id, OLD.hammer_pts, OLD.created_at) THEN
    RAISE EXCEPTION 'settlement for lot %: winner and price are fixed', OLD.lot_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS settlements_no_rewrite ON settlements;
CREATE TRIGGER settlements_no_rewrite BEFORE UPDATE OR DELETE ON settlements
  FOR EACH ROW EXECUTE FUNCTION settlements_guard();

-- Entering a lot is where a join fee is charged, so the entry is a money
-- record too. Only `first_bid_at` is ever written after it.
CREATE OR REPLACE FUNCTION lot_participants_guard() RETURNS TRIGGER AS $$
BEGIN
  -- The one way a row here goes: an admin deleting the whole lot
  -- (deleteLot in src/lib/repo/admin-write.ts), which names that lot for its
  -- own transaction only. Anything else is refused.
  IF TG_OP = 'DELETE' AND OLD.lot_id = current_setting('rubyx.purge_lot', true) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'lot_participants is append-only (attempted DELETE)';
  END IF;
  IF (NEW.lot_id, NEW.user_id, NEW.entered_at, NEW.entered_in_round, NEW.join_fee_pts)
     IS DISTINCT FROM
     (OLD.lot_id, OLD.user_id, OLD.entered_at, OLD.entered_in_round, OLD.join_fee_pts) THEN
    RAISE EXCEPTION 'lot entry %/%: only first_bid_at may change', OLD.lot_id, OLD.user_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS lot_participants_no_rewrite ON lot_participants;
CREATE TRIGGER lot_participants_no_rewrite BEFORE UPDATE OR DELETE ON lot_participants
  FOR EACH ROW EXECUTE FUNCTION lot_participants_guard();

-- ── Entry fees ───────────────────────────────────────────────────────────────
--
-- What a presser pays, once, with their FIRST press in a lot — chosen by the
-- round that press falls in: entry_fees_pts[1] in round 1 … [6] in round 6. An
-- admin sets them per lot, so coming in late can cost more than coming in
-- early. All zeros, the default, is a lot anyone joins for the press alone.
--
-- The charge is a ledger row of kind 'join_fee' (ref: the lot), and the amount
-- is kept on the entry, `lot_participants.join_fee_pts`, which is what a
-- cancelled lot refunds from.
ALTER TABLE lots ADD COLUMN IF NOT EXISTS entry_fees_pts INT[] NOT NULL
  DEFAULT '{0,0,0,0,0,0}';
ALTER TABLE lots DROP CONSTRAINT IF EXISTS lots_entry_fees_check;
ALTER TABLE lots ADD CONSTRAINT lots_entry_fees_check
  CHECK (cardinality(entry_fees_pts) = 6 AND 0 <= ALL (entry_fees_pts));

-- ── Round schedule ───────────────────────────────────────────────────────────
--
-- How long each of a lot's six rounds runs (minutes) and the bid clock a press
-- resets it to (seconds): round_minutes[1] / round_clock_secs[1] for round 1 …
-- [6] for round 6. An admin sets them per lot; the defaults are the house
-- schedule (src/lib/auction.ts ROUNDS), so a lot listed before this existed
-- plays exactly as it did. Fixed once the lot opens, like its press price.
--
-- The clocks that are stored — auctions.bid_clock_ends_at and round_ends_at —
-- are written from these, so the ticker's scan needs nothing new.
ALTER TABLE lots ADD COLUMN IF NOT EXISTS round_minutes INT[] NOT NULL
  DEFAULT '{25,25,25,25,25,40}';
ALTER TABLE lots ADD COLUMN IF NOT EXISTS round_clock_secs INT[] NOT NULL
  DEFAULT '{300,180,60,30,15,5}';
ALTER TABLE lots DROP CONSTRAINT IF EXISTS lots_round_schedule_check;
ALTER TABLE lots ADD CONSTRAINT lots_round_schedule_check
  CHECK (cardinality(round_minutes) = 6 AND 0 < ALL (round_minutes)
         AND cardinality(round_clock_secs) = 6 AND 0 < ALL (round_clock_secs));
