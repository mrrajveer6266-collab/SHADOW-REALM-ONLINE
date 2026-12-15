// Persistent storage using Node's built-in SQLite (node:sqlite).
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const file = process.env.DB_FILE || path.join(__dirname, '..', '..', 'data', 'shadow.db');
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS saves(user_id INTEGER PRIMARY KEY, data TEXT, updated INTEGER);
CREATE TABLE IF NOT EXISTS friends(a INTEGER, b INTEGER, status TEXT, PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS guilds(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, leader INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS guild_members(user_id INTEGER PRIMARY KEY, guild_id INTEGER, rank TEXT);
`);
const q = {
  addUser: db.prepare('INSERT INTO users(name,salt,hash,created) VALUES(?,?,?,?)'),
  userByName: db.prepare('SELECT * FROM users WHERE name=?'),
  userById: db.prepare('SELECT * FROM users WHERE id=?'),
  getSave: db.prepare('SELECT data FROM saves WHERE user_id=?'),
  putSave: db.prepare('INSERT INTO saves(user_id,data,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated=excluded.updated'),
  friendsOf: db.prepare("SELECT * FROM friends WHERE a=? OR b=?"),
  getFriend: db.prepare('SELECT * FROM friends WHERE a=? AND b=?'),
  putFriend: db.prepare('INSERT OR REPLACE INTO friends(a,b,status) VALUES(?,?,?)'),
  delFriend: db.prepare('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)'),
  addGuild: db.prepare('INSERT INTO guilds(name,leader,created) VALUES(?,?,?)'),
  guildByName: db.prepare('SELECT * FROM guilds WHERE name=?'),
  guildById: db.prepare('SELECT * FROM guilds WHERE id=?'),
  delGuild: db.prepare('DELETE FROM guilds WHERE id=?'),
  setMember: db.prepare('INSERT OR REPLACE INTO guild_members(user_id,guild_id,rank) VALUES(?,?,?)'),
  memberOf: db.prepare('SELECT * FROM guild_members WHERE user_id=?'),
  delMember: db.prepare('DELETE FROM guild_members WHERE user_id=?'),
  members: db.prepare('SELECT gm.user_id, gm.rank, u.name FROM guild_members gm JOIN users u ON u.id=gm.user_id WHERE gm.guild_id=?'),
  delMembers: db.prepare('DELETE FROM guild_members WHERE guild_id=?'),
};
module.exports = { db, q };
