'use strict';
// SQLite storage (node:sqlite, built into Node 24; no third-party packages).
const {DatabaseSync}=require('node:sqlite');
const SCHEMA=`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, display TEXT NOT NULL, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS params_versions(id INTEGER PRIMARY KEY, data TEXT NOT NULL, user_id INTEGER, created_at TEXT NOT NULL, note TEXT);
CREATE TABLE IF NOT EXISTS materials(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, unit TEXT NOT NULL, price TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL DEFAULT '', spec_width TEXT NOT NULL DEFAULT '', spec_height TEXT NOT NULL DEFAULT '', rule TEXT NOT NULL DEFAULT '{"type":"manual"}', active INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT '', updated_by INTEGER, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS material_history(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL, before TEXT, after TEXT NOT NULL, user_id INTEGER, reason TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(id INTEGER PRIMARY KEY, title TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', owner_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quote_versions(id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotes(id), version INTEGER NOT NULL, doc TEXT NOT NULL, result TEXT NOT NULL, params_version INTEGER, zones TEXT, note TEXT, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(quote_id,version));
CREATE TABLE IF NOT EXISTS price_refs(id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL, status TEXT NOT NULL, model TEXT, query TEXT, items TEXT NOT NULL, rejected TEXT NOT NULL DEFAULT '[]', summary TEXT, user_id INTEGER, decided_by INTEGER, created_at TEXT NOT NULL, decided_at TEXT);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL);
`;
function open(file){const db=new DatabaseSync(file);db.exec(SCHEMA);return db;}
const now=()=>new Date().toISOString();
module.exports={open,now};
