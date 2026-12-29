-- Know-how the owner saved for the team. A ready-made skill has a row only after the owner changed it.
CREATE TABLE studio_skills (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 words TEXT NOT NULL,
 text TEXT NOT NULL,
 is_on INTEGER NOT NULL CHECK(is_on IN (0,1)),
 updated_at TEXT NOT NULL
);
