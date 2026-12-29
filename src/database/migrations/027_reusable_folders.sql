-- A folder can be added again after its project was deleted from Dev Squad. The old
-- project keeps its record, so the folder is no longer unique here. Adding a folder
-- still checks every project that was not deleted.
CREATE TABLE studio_roots_new (
 project_id TEXT PRIMARY KEY REFERENCES projects(id), root TEXT NOT NULL, created_at TEXT NOT NULL
);
INSERT INTO studio_roots_new SELECT project_id,root,created_at FROM studio_roots;
DROP TABLE studio_roots;
ALTER TABLE studio_roots_new RENAME TO studio_roots;
