import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { timingSafeEqual } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db, dataDir, getProject, listProjects, newProject, saveProject, history, seed, id, now } from './db.js';
import { validateContent } from './validation.js';
import { checkChannel, configured, poll, processUpdate, publish, syncPublication, telegram, TelegramError } from './telegram.js';
import { richText } from '../shared/rich.js';
import { emojiNodes } from '../shared/emoji.js';

const app=express();
app.disable('x-powered-by');
app.use(express.json({limit:'2mb'}));
app.post('/telegram/webhook',async(req,res)=>{
  const expected=process.env.TELEGRAM_WEBHOOK_SECRET||'';
  const supplied=req.get('X-Telegram-Bot-Api-Secret-Token')||'';
  const a=Buffer.from(expected), b=Buffer.from(supplied);
  if(process.env.TELEGRAM_MODE!=='webhook'||!a.length||a.length!==b.length||!timingSafeEqual(a,b)) {res.sendStatus(403);return;}
  await processUpdate(req.body);
  res.sendStatus(200);
});
app.use((req,res,next)=>{
  const host=(req.get('host')||'').split(':')[0];
  if(!['127.0.0.1','localhost','['].includes(host)) {res.status(403).json({error:'Недопустимый host'});return;}
  if(req.path.startsWith('/api/') && !['GET','HEAD'].includes(req.method)){
    if(req.get('X-Studio-Request')!=='1') {res.status(403).json({error:'Недопустимый запрос'});return;}
    const origin=req.get('origin');
    if(origin) {
      try { if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)) throw new Error(); }
      catch {res.status(403).json({error:'Недопустимый origin'});return;}
    }
  }
  res.setHeader('X-Content-Type-Options','nosniff');
  next();
});
const route=(fn:(req:express.Request,res:express.Response)=>unknown)=>async(req:express.Request,res:express.Response)=>{
  try {await fn(req,res);} catch(e) {
    const status=e instanceof TelegramError ? (e.code===503?503:502) : 400;
    res.status(status).json({error:e instanceof Error?e.message:'Ошибка запроса'});
  }
};
app.get('/api/state',route((req,res)=>{
  const projects=listProjects();
  if(req.query.compact==='1'){
    const selected=projects.find(p=>p.id===req.query.selected)?.id||projects.find(p=>p.name.includes('Studio Notes'))?.id||projects[0]?.id;
    for(const p of projects)if(p.id!==selected){p.main.blocks=[];if(p.ephemeral)p.ephemeral.blocks=[];}
  }
  res.json({projects,history:history(),telegram:{configured:configured(),mode:process.env.TELEGRAM_MODE||'polling'}});
}));
app.get('/api/version',route((req,res)=>{
  const p=getProject(String(req.query.id||''));if(!p){res.status(404).json({error:'Проект не найден'});return;}
  res.json({updatedAt:p.updatedAt});
}));
const emojiCache=new Map<string,Promise<{bytes:ArrayBuffer;mime:string}>>();
app.get('/api/emoji/:id',route(async(req,res)=>{
  const id=String(req.params.id);if(!/^\d{1,20}$/.test(id))throw new Error('Некорректный ID');
  const animated=req.query.animated==='1',key=(animated?'asset:':'thumb:')+id;
  let pending=emojiCache.get(key);
  if(!pending){
    pending=(async()=>{
      const sticker=(await telegram('getCustomEmojiStickers',{custom_emoji_ids:[id]}))[0];
      if(!sticker)throw new Error('Эмодзи не найдено');
      const file=await telegram('getFile',{file_id:animated?sticker.file_id:sticker.thumbnail?.file_id||(!sticker.is_animated&&!sticker.is_video?sticker.file_id:'')});
      if(!file?.file_path)throw new Error('Изображение недоступно');
      const r=await fetch('https://api.telegram.org/file/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+file.file_path,{signal:AbortSignal.timeout(9000)});
      const ext=String(file.file_path).split('.').pop()?.toLowerCase();
      const mime=ext==='tgs'?'application/x-tgsticker':ext==='webm'?'video/webm':ext==='webp'?'image/webp':ext==='jpg'||ext==='jpeg'?'image/jpeg':ext==='png'?'image/png':'';
      if(!r.ok||!mime||(!animated&&!mime.startsWith('image/')))throw new Error('Изображение недоступно');
      const bytes=await r.arrayBuffer();if(bytes.byteLength>4*1024*1024)throw new Error('Изображение слишком большое');
      return {bytes,mime};
    })();
    if(emojiCache.size>=128)emojiCache.delete(emojiCache.keys().next().value!);
    emojiCache.set(key,pending);pending.catch(()=>emojiCache.delete(key));
  }
  const {bytes,mime}=await pending;res.type(mime).set('Cache-Control','private, max-age=86400').send(Buffer.from(bytes));
}));
app.post('/api/emoji-pack',route(async(req,res)=>{
  const input=String(req.body?.link||'').trim();
  const match=input.match(/^(?:(?:https?:\/\/)?(?:www\.)?t\.me\/addemoji\/|tg:\/\/addemoji\?set=)?([A-Za-z][A-Za-z0-9_]{0,63})(?:\?.*)?$/i);
  if(!match)throw new Error('Вставьте ссылку на набор t.me/addemoji/…');
  const pack=await telegram('getStickerSet',{name:match[1]});
  if(pack.sticker_type!=='custom_emoji')throw new Error('Это не набор премиум-эмодзи');
  res.json({name:pack.name,title:pack.title,items:pack.stickers.filter((s:any)=>/^\d{1,20}$/.test(s.custom_emoji_id||'')).slice(0,200).map((s:any)=>({id:s.custom_emoji_id,emoji:s.emoji||'🙂'}))});
}));
app.post('/api/emoji-check',route(async(req,res)=>{
  const p=getProject(String(req.body?.projectId||''));if(!p)throw new Error('Проект не найден');
  const nodes=[p.main,p.ephemeral].filter(Boolean).flatMap(d=>d!.blocks.flatMap(b=>[
    ...emojiNodes(richText(b.html||'')),
    ...(b.emojiId?[{type:'custom_emoji' as const,custom_emoji_id:b.emojiId,alternative_text:'🙂'}]:[])
  ]));
  const ids=[...new Set(nodes.map(n=>n.custom_emoji_id))],alts=new Map<string,string>();
  for(let i=0;i<ids.length;i+=200){
    const stickers=await telegram('getCustomEmojiStickers',{custom_emoji_ids:ids.slice(i,i+200)});
    for(const s of stickers||[])if(s.custom_emoji_id&&s.emoji)alts.set(s.custom_emoji_id,s.emoji);
  }
  res.json({total:nodes.length,unique:ids.length,found:nodes.filter(n=>alts.has(n.custom_emoji_id)).length,
    differentAlternatives:nodes.filter(n=>alts.has(n.custom_emoji_id)&&alts.get(n.custom_emoji_id)!==n.alternative_text).length});
}));
app.post('/api/projects',route((req,res)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim().slice(0,120):'Новый проект';
  res.status(201).json(saveProject(newProject(name||'Новый проект'),true));
}));
app.put('/api/projects/:id',route((req,res)=>{
  const p=getProject(String(req.params.id));
  if(!p) {res.status(404).json({error:'Проект не найден'});return;}
  res.json(saveProject(validateContent(req.body,p)));
}));
app.get('/api/projects/:id',route((req,res)=>{
  const p=getProject(String(req.params.id));
  if(!p) {res.status(404).json({error:'Проект не найден'});return;}
  res.json(p);
}));
app.post('/api/telegram/check',route(async(req,res)=>{
  if(!req.body.chatId) {const bot=await telegram('getMe');res.json({bot:bot.username});return;}
  res.json(await checkChannel(String(req.body.chatId).trim()));
}));
const publishing=new Set<string>();
app.post('/api/sync',route(async(req,res)=>{
  const key='sync:'+String(req.body.publicationId||'');
  if(publishing.has(key))throw new Error('Обновление уже выполняется');
  publishing.add(key);try{res.json(await syncPublication(String(req.body.publicationId||'')));}finally{publishing.delete(key);}
}));
app.post('/api/publish',route(async(req,res)=>{
  const p=getProject(String(req.body.projectId));
  if(!p) throw new Error('Проект не найден');
  if(publishing.has(p.id)) throw new Error('Публикация уже выполняется');
  publishing.add(p.id);
  try {res.json(await publish(p,String(req.body.chatId||'').trim()));}
  finally {publishing.delete(p.id);}
}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:1,fields:1}});
function detect(buf:Buffer):{ext:string,mime:string}|null {
  if(buf.toString('ascii',0,5)==='%PDF-')return {ext:'pdf',mime:'application/pdf'};
  if(['GIF87a','GIF89a'].includes(buf.toString('ascii',0,6)))return {ext:'gif',mime:'image/gif'};
  if(buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return {ext:'png',mime:'image/png'};
  if(buf[0]===255&&buf[1]===216&&buf[2]===255) return {ext:'jpg',mime:'image/jpeg'};
  if(buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP') return {ext:'webp',mime:'image/webp'};
  if(buf.toString('ascii',0,4)==='OggS') return {ext:'ogg',mime:'audio/ogg'};
  if(buf.toString('ascii',0,3)==='ID3'||(buf[0]===255&&(buf[1]&224)===224)) return {ext:'mp3',mime:'audio/mpeg'};
  if(buf.toString('ascii',4,8)==='ftyp') return /M4A|M4B/.test(buf.toString('ascii',8,12))?{ext:'m4a',mime:'audio/mp4'}:{ext:'mp4',mime:'video/mp4'};
  if(buf.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) return {ext:'webm',mime:'video/webm'};
  return null;
}
app.post('/api/media',upload.single('file'),route(async(req,res)=>{
  if(!req.file) throw new Error('Выберите файл');
  const kind=detect(req.file.buffer);
  if(!kind) throw new Error('Поддерживаются PNG, JPEG, WebP, MP4, WebM, MP3, M4A и OGG');
  if(kind.mime.startsWith('image/')&&req.file.size>10*1024*1024) throw new Error('Изображение не должно превышать 10 МБ');
  const key=id(), filename=key+'.'+kind.ext;
  await writeFile(resolve(dataDir,'uploads',filename),req.file.buffer,{flag:'wx'});
  db.prepare('INSERT INTO Media VALUES(?,?,?,?)').run(key,filename,kind.mime,req.file.size);
  res.status(201).json({src:'/media/'+filename,mime:kind.mime});
}));
app.get('/media/:filename',(req,res)=>{
  const name=String(req.params.filename);
  if(name==='cover.png') {res.sendFile(resolve('assets','cover.png'));return;}
  const media=db.prepare('SELECT mime FROM Media WHERE filename=?').get(name) as any;
  if(!media || !/^[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm|pdf|gif)$/i.test(name)) {res.sendStatus(404);return;}
  res.type(media.mime).sendFile(resolve(dataDir,'uploads',name));
});
app.use('/api',(_req,res)=>res.status(404).json({error:'Маршрут не найден'}));
app.use(express.static(resolve('dist')));
app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  res.status(err?.code==='LIMIT_FILE_SIZE'?413:400).json({error:err?.code==='LIMIT_FILE_SIZE'?'Файл превышает 20 МБ':'Некорректный запрос'});
});
seed();
export { app };
if(process.env.NODE_ENV!=='test'){
  const port=Number(process.env.PORT||3001);
  app.listen(port,'127.0.0.1',()=>{
    console.log(`Rich Post Studio: http://127.0.0.1:${port}`);
    if(configured() && (process.env.TELEGRAM_MODE||'polling')==='polling') void poll();
  });
}
