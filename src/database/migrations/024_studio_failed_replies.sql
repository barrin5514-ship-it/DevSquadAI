CREATE TABLE studio_failed_replies (
 execution_id TEXT PRIMARY KEY REFERENCES studio_executions(id),
 reply TEXT NOT NULL,
 changed INTEGER NOT NULL CHECK(changed IN (0,1)),
 created_at TEXT NOT NULL
);
