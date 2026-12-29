-- Which project a "Build it" press made, so pressing again after a restart carries on with it.
CREATE TABLE plan_builds (
 request_id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL,
 chat_id TEXT,
 created_at TEXT NOT NULL
);
