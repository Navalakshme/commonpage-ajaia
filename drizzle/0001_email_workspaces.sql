CREATE TABLE personal_members (
  workspace TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  PRIMARY KEY (workspace, id),
  UNIQUE (workspace, email)
);
--> statement-breakpoint
CREATE TABLE personal_documents (
  workspace TEXT NOT NULL,
  id TEXT NOT NULL,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, owner) REFERENCES personal_members(workspace, id)
);
--> statement-breakpoint
CREATE TABLE personal_shares (
  workspace TEXT NOT NULL,
  document_id TEXT NOT NULL,
  member TEXT NOT NULL,
  PRIMARY KEY (workspace, document_id, member),
  FOREIGN KEY (workspace, document_id) REFERENCES personal_documents(workspace, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace, member) REFERENCES personal_members(workspace, id)
);
--> statement-breakpoint
CREATE INDEX personal_documents_by_owner ON personal_documents(workspace, owner, updated_at);
--> statement-breakpoint
CREATE INDEX personal_shares_by_member ON personal_shares(workspace, member, document_id);
--> statement-breakpoint
CREATE TABLE personal_sessions (
  token_hash TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  member TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (workspace, member) REFERENCES personal_members(workspace, id)
);
--> statement-breakpoint
CREATE TABLE personal_invites (
  workspace TEXT NOT NULL,
  document_id TEXT NOT NULL,
  member TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  claimed_session TEXT,
  PRIMARY KEY (workspace, document_id, member),
  FOREIGN KEY (workspace, document_id) REFERENCES personal_documents(workspace, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace, member) REFERENCES personal_members(workspace, id)
);
--> statement-breakpoint
CREATE TABLE personal_access_keys (
  workspace TEXT NOT NULL,
  member TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  PRIMARY KEY (workspace, member),
  FOREIGN KEY (workspace, member) REFERENCES personal_members(workspace, id)
);
