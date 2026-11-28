CREATE TABLE documents (
  workspace TEXT NOT NULL,
  id TEXT NOT NULL,
  owner TEXT NOT NULL CHECK (owner IN ('alex', 'priya', 'sam')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace, id)
);
--> statement-breakpoint
CREATE TABLE shares (
  workspace TEXT NOT NULL,
  document_id TEXT NOT NULL,
  member TEXT NOT NULL CHECK (member IN ('alex', 'priya', 'sam')),
  PRIMARY KEY (workspace, document_id, member),
  FOREIGN KEY (workspace, document_id) REFERENCES documents(workspace, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX documents_by_owner ON documents(workspace, owner, updated_at);
--> statement-breakpoint
CREATE INDEX shares_by_member ON shares(workspace, member, document_id);
