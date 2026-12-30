-- Separate store for opt-in developer reviews; never write to notice JSON.
CREATE TABLE review_oauth (
  state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, verifier TEXT NOT NULL,
  notice_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE review_sessions (
  token_hash TEXT PRIMARY KEY, github_id TEXT NOT NULL, login TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE review_revisions (
  notice_id TEXT NOT NULL, version TEXT NOT NULL, sha256 TEXT NOT NULL, canonical_text TEXT NOT NULL,
  PRIMARY KEY (notice_id, version, sha256)
);
CREATE TABLE reviews (
  review_id TEXT PRIMARY KEY, notice_id TEXT NOT NULL, version TEXT NOT NULL, sha256 TEXT NOT NULL,
  github_id TEXT NOT NULL, login TEXT NOT NULL,
  response TEXT NOT NULL CHECK (response IN ('corroborate','challenge','insufficient')),
  claim_field TEXT NOT NULL CHECK (claim_field IN ('','title','summary','verdict','applies_if','action_required','board_line','sources')),
  rationale TEXT NOT NULL, evidence_url TEXT NOT NULL, proposed_correction TEXT NOT NULL,
  submitted_at INTEGER NOT NULL,
  CHECK (response != 'challenge' OR (length(trim(claim_field)) > 0 AND length(trim(rationale)) >= 20
    AND evidence_url LIKE 'https://%' AND length(trim(proposed_correction)) >= 10)),
  UNIQUE (notice_id, version, sha256, github_id),
  FOREIGN KEY (notice_id, version, sha256) REFERENCES review_revisions(notice_id, version, sha256)
);
CREATE TABLE review_decisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, review_id TEXT NOT NULL REFERENCES reviews(review_id),
  editor_id TEXT NOT NULL, editor_login TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('publish','reject','redact')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 10), decided_at INTEGER NOT NULL
);
CREATE INDEX review_by_notice ON reviews(notice_id, submitted_at, review_id);
CREATE INDEX decisions_by_review ON review_decisions(review_id, seq DESC);
CREATE INDEX oauth_expiration ON review_oauth(expires_at);
CREATE INDEX session_expiration ON review_sessions(expires_at);
CREATE TRIGGER reviews_no_update BEFORE UPDATE ON reviews BEGIN SELECT RAISE(ABORT,'append-only reviews'); END;
CREATE TRIGGER reviews_no_delete BEFORE DELETE ON reviews BEGIN SELECT RAISE(ABORT,'append-only reviews'); END;
CREATE TRIGGER revisions_no_update BEFORE UPDATE ON review_revisions BEGIN SELECT RAISE(ABORT,'append-only revisions'); END;
CREATE TRIGGER revisions_no_delete BEFORE DELETE ON review_revisions BEGIN SELECT RAISE(ABORT,'append-only revisions'); END;
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON review_decisions BEGIN SELECT RAISE(ABORT,'append-only decisions'); END;
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON review_decisions BEGIN SELECT RAISE(ABORT,'append-only decisions'); END;
