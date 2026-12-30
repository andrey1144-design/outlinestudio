import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import type { Project, Post, Block, Publication } from '../shared/model.js';

export const dataDir = resolve(process.env.STUDIO_DATA_DIR || 'data');
mkdirSync(resolve(dataDir, 'uploads'), { recursive: true });
export const db = new DatabaseSync(resolve(dataDir, 'studio.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS Projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS MainPosts(id TEXT PRIMARY KEY, projectId TEXT UNIQUE NOT NULL REFERENCES Projects(id) ON DELETE CASCADE, blocks TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS EphemeralPosts(id TEXT PRIMARY KEY, projectId TEXT UNIQUE NOT NULL REFERENCES Projects(id) ON DELETE CASCADE, blocks TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS Media(id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS Buttons(id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES Projects(id) ON DELETE CASCADE, documentId TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS CallbackMappings(data TEXT PRIMARY KEY, buttonId TEXT UNIQUE NOT NULL, projectId TEXT NOT NULL REFERENCES Projects(id) ON DELETE CASCADE, targetId TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS TelegramConnections(chatId TEXT PRIMARY KEY, title TEXT NOT NULL, checkedAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS PublicationHistory(id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES Projects(id), chatId TEXT NOT NULL, messageId INTEGER NOT NULL, createdAt TEXT NOT NULL, UNIQUE(chatId,messageId));
CREATE TABLE IF NOT EXISTS EphemeralOrigins(chatId TEXT NOT NULL, ephemeralId INTEGER NOT NULL, userId INTEGER NOT NULL, projectId TEXT NOT NULL, PRIMARY KEY(chatId,ephemeralId,userId));
CREATE TABLE IF NOT EXISTS ViewOrigins(chatId TEXT NOT NULL, ephemeralId INTEGER NOT NULL, userId INTEGER NOT NULL, projectId TEXT NOT NULL, document TEXT NOT NULL, PRIMARY KEY(chatId,ephemeralId,userId));
CREATE TABLE IF NOT EXISTS Updates(id INTEGER PRIMARY KEY, state TEXT NOT NULL, updatedAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS Settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS TelegramMedia(botId TEXT NOT NULL, src TEXT NOT NULL, fileId TEXT NOT NULL, PRIMARY KEY(botId,src));
`);
export const now = () => new Date().toISOString();
export const id = () => randomUUID();
export function getProject(key: string): Project | undefined {
  const p = db.prepare('SELECT * FROM Projects WHERE id=?').get(key) as any;
  if (!p) return;
  const read = (table: string): Post | null => {
    const r = db.prepare(`SELECT id,blocks FROM ${table} WHERE projectId=?`).get(key) as any;
    return r ? { id:r.id, blocks:JSON.parse(r.blocks) } : null;
  };
  const sync=db.prepare('SELECT value FROM Settings WHERE key=?').get('autoSync:'+key) as any;
  const links=db.prepare('SELECT value FROM Settings WHERE key=?').get('browserLinks:'+key) as any;
  return { ...p, autoSync:sync?.value!=='false',browserLinks:links?.value==='true',main:read('MainPosts')!, ephemeral:read('EphemeralPosts') } as Project;
}
export function listProjects(): Project[] {
  return (db.prepare('SELECT id FROM Projects ORDER BY updatedAt DESC').all() as any[]).map(r=>getProject(r.id)!);
}
export function saveProject(p: Project, creating = false): Project {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (creating) db.prepare('INSERT INTO Projects VALUES(?,?,?,?,?)').run(p.id,p.name,p.createdAt,p.updatedAt,p.status);
    else db.prepare('UPDATE Projects SET name=?,updatedAt=?,status=? WHERE id=?').run(p.name,p.updatedAt,p.status,p.id);
    db.prepare('INSERT OR REPLACE INTO Settings VALUES(?,?)').run('autoSync:'+p.id,String(p.autoSync!==false));
    db.prepare('INSERT OR REPLACE INTO Settings VALUES(?,?)').run('browserLinks:'+p.id,String(p.browserLinks===true));
    const write = (table: string, post: Post | null) => {
      db.prepare(`DELETE FROM ${table} WHERE projectId=?`).run(p.id);
      if (post) db.prepare(`INSERT INTO ${table} VALUES(?,?,?)`).run(post.id,p.id,JSON.stringify(post.blocks));
    };
    write('MainPosts',p.main); write('EphemeralPosts',p.ephemeral);
    db.prepare('DELETE FROM Buttons WHERE projectId=?').run(p.id);
    const active = new Set<string>();
    for (const doc of [p.main,p.ephemeral]) if (doc) for (const b of doc.blocks) if (b.type==='button') {
      active.add(b.id);
      db.prepare('INSERT INTO Buttons VALUES(?,?,?,?)').run(b.id,p.id,doc.id,JSON.stringify(b));
      if ((b.action==='ephemeral' && p.ephemeral && b.target===p.ephemeral.id) || (b.action==='screen' && b.target && b.target!==p.id && getProject(b.target))) {
        db.prepare('INSERT INTO CallbackMappings(data,buttonId,projectId,targetId) VALUES(?,?,?,?) ON CONFLICT(buttonId) DO UPDATE SET targetId=excluded.targetId').run('rp:'+randomBytes(16).toString('hex'),b.id,p.id,b.target);
      } else db.prepare('DELETE FROM CallbackMappings WHERE buttonId=? AND projectId=?').run(b.id,p.id);
    }
    for (const r of db.prepare('SELECT buttonId FROM CallbackMappings WHERE projectId=?').all(p.id) as any[])
      if (!active.has(r.buttonId)) db.prepare('DELETE FROM CallbackMappings WHERE buttonId=?').run(r.buttonId);
    db.exec('COMMIT');
    return p;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function newProject(name: string): Project {
  const date=now();
  return { id:id(), name, main:{id:id(),blocks:[{id:id(),type:'heading',html:'Новый пост'},{id:id(),type:'text',html:'Начните писать здесь…'}]},ephemeral:null,createdAt:date,updatedAt:date,status:'draft' };
}
export function history(): Publication[] {
  return db.prepare('SELECT * FROM PublicationHistory ORDER BY createdAt DESC').all() as unknown as Publication[];
}
export function seed() {
  if (db.prepare("SELECT value FROM Settings WHERE key='seeded'").get()) return;
  const p = newProject('Studio Notes · Выпуск 01');
  const ep = id();
  p.ephemeral={id:ep,blocks:[
    {id:id(),type:'heading',html:'Детали выпуска'},
    {id:id(),type:'text',html:'Спасибо за интерес! Здесь собраны материалы и подробности нового выпуска Studio Notes.'},
    {id:id(),type:'quote',html:'Это сообщение видно только вам.'}
  ]};
  p.main.blocks=[
    {id:id(),type:'heading',html:'Новый выпуск Studio Notes'},
    {id:id(),type:'text',html:'Открываем новую главу. В этом выпуске — <b>идеи, обновления и вдохновение</b> для вашей команды.'},
    {id:id(),type:'image',src:'/media/cover.png',caption:'Обложка выпуска'},
    {id:id(),type:'text',html:'Нажмите кнопку ниже, чтобы открыть персональные детали выпуска.'},
    {id:id(),type:'button',label:'Открыть детали',action:'ephemeral',target:ep,replace:true}
  ];
  saveProject(p,true);
  const second=newProject('Анонс сообщества');
  saveProject(second,true);
  db.prepare("INSERT INTO Settings VALUES('seeded','1')").run();
}
