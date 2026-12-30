import { blockTypes, type Project, type Post, type Block } from '../shared/model.js';
import { richText, plainText, safeUrl } from '../shared/rich.js';
import { emojiNodes, applyEmojiAlternatives, emojiDeliveryWarning } from '../shared/emoji.js';
import { navigationData, navigationKey } from '../shared/navigation.js';
import { richButtonRow } from '../shared/button-layout.js';
import { textTypes, mediaTypes, galleryTypes, extraFields, extraBlock, listItems } from '../shared/blocks.js';

interface Statement {
  bind(...args:unknown[]):Statement;
  first<T=Record<string,unknown>>():Promise<T|null>;
  all<T=Record<string,unknown>>():Promise<{results:T[]}>;
  run():Promise<unknown>;
}
interface Database { prepare(sql:string):Statement; batch(stmts:Statement[]):Promise<unknown>; }
interface Env {
  DB:Database; ASSETS:{fetch(request:Request):Promise<Response>};
  STUDIO_PASSWORD:string; TELEGRAM_BOT_TOKEN?:string; TELEGRAM_WEBHOOK_SECRET?:string;
}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const uid=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sql=(e:Env,s:string,...args:unknown[])=>e.DB.prepare(s).bind(...args);
function encode(bytes:Uint8Array):string {
  let s='';
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
async function mediaBlob(e:Env,key:string):Promise<Blob|null>{
  const info=await sql(e,'SELECT mime FROM media WHERE key=?',key).first<{mime:string}>();
  if(!info)return null;
  const rows=await sql(e,'SELECT data FROM media_chunks WHERE key=? ORDER BY part',key).all<{data:string}>();
  if(!rows.results.length)return null;
  const chunks=rows.results.map(r=>{
    const raw=atob(r.data),bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return bytes;
  });
  return new Blob(chunks,{type:info.mime});
}
async function emojiBlob(e:Env,id:string,animated=false,knownSticker?:any):Promise<Blob>{
  const key=(animated?'emoji-asset:':'emoji:')+id;
  const cached=await mediaBlob(e,key);if(cached)return cached;
  const sticker=knownSticker||(await tg(e,'getCustomEmojiStickers',{custom_emoji_ids:[id]}))?.[0];
  if(!sticker)fail('Премиум-эмодзи не найден');
  const file=await tg(e,'getFile',{file_id:animated?sticker.file_id:sticker.thumbnail?.file_id||(!sticker.is_animated&&!sticker.is_video?sticker.file_id:'')});
  if(!file?.file_path)fail('Изображение эмодзи недоступно');
  const response=await fetch('https://api.telegram.org/file/bot'+e.TELEGRAM_BOT_TOKEN+'/'+file.file_path,{signal:AbortSignal.timeout(9000)});
  if(!response.ok)fail('Не удалось загрузить эмодзи');
  const ext=String(file.file_path).split('.').pop()?.toLowerCase();
  const mime=ext==='tgs'?'application/x-tgsticker':ext==='webm'?'video/webm':ext==='webp'?'image/webp':ext==='jpg'||ext==='jpeg'?'image/jpeg':ext==='png'?'image/png':'';
  if(!mime||(!animated&&!mime.startsWith('image/')))fail('Неподдерживаемое изображение эмодзи');
  const blob=new Blob([await response.arrayBuffer()],{type:mime});
  if(blob.size>4*1024*1024)fail('Слишком большой файл эмодзи');
  const raw=new Uint8Array(await blob.arrayBuffer());
  const statements=[sql(e,'INSERT OR IGNORE INTO media VALUES(?,?,?)',key,blob.type,blob.size)];
  for(let offset=0,part=0;offset<raw.length;offset+=512*1024,part++)
    statements.push(sql(e,'INSERT OR IGNORE INTO media_chunks VALUES(?,?,?)',key,part,encode(raw.subarray(offset,offset+512*1024))));
  try{await e.DB.batch(statements);}catch{/* cache is optional */}
  return blob;
}
function fail(message:string):never {throw new Error(message);}
async function equal(a:string,b:string) {
  const enc=new TextEncoder();
  const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));
  const p=new Uint8Array(x),q=new Uint8Array(y);
  let diff=0;for(let i=0;i<p.length;i++)diff|=p[i]^q[i];return diff===0;
}
async function authorized(req:Request,e:Env){
  if(!e.STUDIO_PASSWORD || e.STUDIO_PASSWORD.length<16)return false;
  const auth=req.headers.get('Authorization')||'';
  if(!auth.startsWith('Basic '))return false;
  try {return await equal(atob(auth.slice(6)), 'studio:'+e.STUDIO_PASSWORD);}catch{return false;}
}
async function telegramUser(req:Request,e:Env):Promise<string|null>{
  const raw=req.headers.get('X-Telegram-Init-Data');
  if(!raw||!e.TELEGRAM_BOT_TOKEN||raw.length>16384)return null;
  const data=new URLSearchParams(raw),hash=data.get('hash');
  if(!hash||!/^[a-f0-9]{64}$/i.test(hash))return null;
  const date=Number(data.get('auth_date')),seconds=Date.now()/1000;
  if(!Number.isFinite(date)||date>seconds+30||seconds-date>86400)return null;
  data.delete('hash');
  const check=[...data.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
  const enc=new TextEncoder();
  const hmac=async(key:BufferSource,msg:string)=>{
    const k=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
    return crypto.subtle.sign('HMAC',k,enc.encode(msg));
  };
  const key=await hmac(enc.encode('WebAppData'),e.TELEGRAM_BOT_TOKEN);
  const sig=Array.from(new Uint8Array(await hmac(key,check)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!await equal(sig,hash.toLowerCase()))return null;
  try {const id=JSON.parse(data.get('user')||'{}').id;return Number.isSafeInteger(id)?String(id):null;}catch{return null;}
}
async function miniOwner(e:Env){
  return (await sql(e,"SELECT value FROM miniapp_settings WHERE key='owner'").first<{value:string}>())?.value;
}
async function tg(e:Env,method:string,body:Record<string,unknown>|FormData):Promise<any>{
  const token=e.TELEGRAM_BOT_TOKEN;
  if(!token)fail('Токен Telegram не настроен');
  let response:Response;
  try {
    response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
      method:'POST',headers:body instanceof FormData?undefined:{'Content-Type':'application/json'},
      body:body instanceof FormData?body:JSON.stringify(body),signal:AbortSignal.timeout(9000)
    });
  }catch{fail('Нет соединения с Telegram');}
  const result=await response.json() as any;
  if(!result.ok)fail(String(result.description||'Ошибка Telegram').replaceAll(token,'[скрыто]'));
  return result.result;
}
async function emojiAlternatives(e:Env,ids:string[]){
  const alternatives=new Map<string,string>();
  const unique=[...new Set(ids)];
  for(let i=0;i<unique.length;i+=200){
    const stickers=await tg(e,'getCustomEmojiStickers',{custom_emoji_ids:unique.slice(i,i+200)});
    for(const s of stickers||[])if(s.custom_emoji_id&&s.emoji)alternatives.set(s.custom_emoji_id,s.emoji);
  }
  return alternatives;
}
async function project(e:Env,id:string):Promise<Project|null>{
  const row=await sql(e,'SELECT body FROM projects WHERE id=?',id).first<{body:string}>();
  return row?JSON.parse(row.body):null;
}
async function shareToken(e:Env,id:string,source:string):Promise<string>{
  const owner=await project(e,source);
  if(!owner?.browserLinks)fail('Браузерные ссылки отключены');
  const key=source+':'+id;
  const existing=await sql(e,'SELECT token FROM screen_shares WHERE project_id=?',key).first<{token:string}>();
  if(existing)return existing.token;
  const token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','');
  await sql(e,'INSERT OR IGNORE INTO screen_shares(project_id,token) VALUES(?,?)',key,token).run();
  const row=await sql(e,'SELECT token FROM screen_shares WHERE project_id=?',key).first<{token:string}>();
  if(!row)fail('Не удалось создать ссылку на экран');return row.token;
}
async function sharedProject(e:Env,token:string):Promise<Project|null>{
  if(!/^[a-f0-9]{64}$/.test(token))return null;
  const row=await sql(e,'SELECT project_id FROM screen_shares WHERE token=?',token).first<{project_id:string}>();
  if(!row)return null;
  const [source,target]=row.project_id.includes(':')?row.project_id.split(':'):[null,row.project_id];
  if(source&&!(await project(e,source))?.browserLinks)return null;
  return project(e,target);
}
async function sharedView(e:Env,token:string){
  const p=await sharedProject(e,token);if(!p)return null;
  const link=await sql(e,'SELECT project_id FROM screen_shares WHERE token=?',token).first<{project_id:string}>();
  const source=link?.project_id.includes(':')?link.project_id.split(':')[0]:p.id;
  const sharing=(await project(e,source))?.browserLinks===true;
  const media=(src?:string)=>src?.startsWith('/media/')?'/shared-media/'+token+'/'+encodeURIComponent(src.slice(7)):src;
  const blocks=[];
  for(const b of p.main.blocks){
    const block={...b,src:media(b.src),sources:b.sources?.map(s=>media(s)||'')};
    if(b.type==='button'&&b.action==='screen'&&b.target){
      if(sharing){block.url='/s/'+await shareToken(e,b.target,source);block.action='url';}
      else block.action='disabled';
    }else if(b.type==='button'&&b.action==='ephemeral'){block.action='disabled';}
    delete block.target;
    blocks.push(block);
  }
  return {name:p.name,blocks};
}
function validate(p:any,original:Project):Project {
  if(typeof p.name!=='string'||!p.name.trim()||p.name.length>120)fail('Некорректное название');
  const seen=new Set<string>();
  const post=(v:any):Post=>{
    if(!v||!uuid.test(v.id)||!Array.isArray(v.blocks)||v.blocks.length>100)fail('Некорректный документ');
    const blocks:Block[]=v.blocks.map((b:any)=>{
      if(!b||!uuid.test(b.id)||seen.has(b.id)||!blockTypes.includes(b.type))fail('Некорректный блок');
      seen.add(b.id);
      const clean:Block={id:b.id,type:b.type};
      const str=(s:any,max:number)=>{if(s==null)return '';if(typeof s!=='string'||s.length>max)fail('Некорректное поле');return s;};
      if(textTypes.includes(b.type))clean.html=str(b.html,30000);
      extraFields(b,clean);
      if(mediaTypes.includes(b.type)){
        clean.src=str(b.src,2048);clean.caption=str(b.caption,500);
        if(clean.src && clean.src!=='/media/cover.png' && !/^\/media\/[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm|pdf|gif)$/i.test(clean.src) && !safeUrl(clean.src))fail('Некорректный адрес медиа');
      }
      if(b.type==='button'){
        clean.label=str(b.label,64);
        if(!['url','ephemeral','screen','copy','disabled'].includes(b.action))fail('Некорректная кнопка');
        clean.action=b.action;
        if(['danger','success','primary','link'].includes(b.style))clean.style=b.style;
        if(/^\d{1,20}$/.test(b.emojiId||''))clean.emojiId=b.emojiId;
        if(b.action==='copy')clean.copyText=str(b.copyText,256);
        else if(b.action==='disabled'){}
        else if(b.action==='url'){clean.url=str(b.url,2048);if(clean.url&&!safeUrl(clean.url))fail('Некорректная ссылка');}
        else {clean.target=str(b.target,36);if(b.action==='ephemeral'&&clean.target&&clean.target!==p.ephemeral?.id)fail('Документ не найден');clean.replace=!!b.replace;}
      }
      return clean;
    });
    return {id:v.id,blocks};
  };
  const main=post(p.main);if(main.id!==original.main.id)fail('Некорректный основной документ');
  const ephemeral=p.ephemeral?post(p.ephemeral):null;
  if(ephemeral?.id===main.id)fail('Документы должны различаться');
  return {...original,name:p.name.trim(),main,ephemeral,autoSync:p.autoSync!==false,browserLinks:p.browserLinks===true,status:'draft',updatedAt:now()};
}
async function save(e:Env,p:Project,create=false){
  const statements=[
    sql(e,create?'INSERT OR IGNORE INTO projects(id,body,updated_at) VALUES(?,?,?)':'UPDATE projects SET body=?,updated_at=? WHERE id=?',
      ...(create?[p.id,JSON.stringify(p),p.updatedAt]:[JSON.stringify(p),p.updatedAt,p.id])),
    sql(e,'DELETE FROM callbacks WHERE project_id=?',p.id)
  ];
  if(!p.browserLinks)statements.push(sql(e,'DELETE FROM screen_shares WHERE project_id LIKE ?',p.id+':%'));
  for(const doc of [p.main,p.ephemeral]) if(doc)for(const b of doc.blocks)
    if(b.type==='button'&&b.action==='ephemeral'&&p.ephemeral&&b.target===p.ephemeral.id)
      statements.push(sql(e,'INSERT INTO callbacks(data,project_id,button_id,target_id) VALUES(?,?,?,?)','rp:'+b.id.replaceAll('-',''),p.id,b.id,b.target));
    else if(b.type==='button'&&b.action==='screen'&&b.target) {
      if(b.target===p.id || !await project(e,b.target))fail('Выбранный экран не найден');
      statements.push(sql(e,'INSERT INTO callbacks(data,project_id,button_id,target_id) VALUES(?,?,?,?)','rp:'+b.id.replaceAll('-',''),p.id,b.id,b.target));
    }
  await e.DB.batch(statements);return p;
}
function fresh(name:string):Project {
  const date=now();
  return {id:uid(),name,createdAt:date,updatedAt:date,status:'draft',main:{id:uid(),blocks:[{id:uid(),type:'heading',html:'Новый пост'},{id:uid(),type:'text',html:'Начните писать здесь…'}]},ephemeral:null};
}
async function seed(e:Env){
  const exists=await sql(e,'SELECT id FROM projects LIMIT 1').first();
  if(exists)return;
  // Fixed identifiers make concurrent first requests idempotent.
  const p=fresh('Studio Notes · Выпуск 01');
  p.id='00000000-0000-4000-8000-000000000001';
  p.ephemeral={id:uid(),blocks:[{id:uid(),type:'heading',html:'Детали выпуска'},{id:uid(),type:'text',html:'Спасибо за интерес! Это персональное сообщение.'}]};
  const button=uid();
  p.main.blocks=[{id:uid(),type:'heading',html:'Новый выпуск Studio Notes'},{id:uid(),type:'text',html:'Открываем новую главу. Идеи и обновления для вашей команды.'},{id:uid(),type:'image',src:'/media/cover.png',caption:'Обложка выпуска'},{id:button,type:'button',label:'Открыть детали',action:'ephemeral',target:p.ephemeral.id,replace:true}];
  await e.DB.batch([
    sql(e,'INSERT OR IGNORE INTO projects VALUES(?,?,?)',p.id,JSON.stringify(p),p.updatedAt),
    sql(e,'INSERT OR IGNORE INTO callbacks VALUES(?,?,?,?)','rp:'+button.replaceAll('-',''),p.id,button,p.ephemeral.id)
  ]);
}
async function compile(e:Env,post:Post,origin:string,source:Project,nativeNavigation=false){
  const blocks:any[]=[],files=new Map<string,Blob>();
  const mediaRefs:string[]=[];
  const botId=e.TELEGRAM_BOT_TOKEN?.split(':')[0]||'';
  const resolveMedia=async(src:string,kind:string)=>{
    mediaRefs.push(src);
    if(!src.startsWith('/media/')){if(!safeUrl(src))fail('Некорректный URL медиа');return src;}
    const cached=await sql(e,'SELECT file_id FROM telegram_media WHERE bot_id=? AND src=?',botId,src).first<{file_id:string}>();
    if(cached)return cached.file_id;
    const key=src.slice(7);let blob:Blob;
    if(key==='cover.png'){
      const r=await e.ASSETS.fetch(new Request(origin+'/cover.png'));if(!r.ok)fail('Обложка не найдена');blob=await r.blob();
    }else{
      const obj=await mediaBlob(e,key);if(!obj)fail('Файл не найден');
      const prefix=kind==='photo'?'image/':kind==='video'||kind==='animation'?'video/':kind==='audio'||kind==='voice_note'?'audio/':'';
      if(prefix&&!obj.type.startsWith(prefix)&&!(kind==='animation'&&obj.type==='image/gif'))fail('Неверный тип файла');blob=obj;
    }
    const name='file'+files.size;files.set(name,blob);return 'attach://'+name;
  };
  let row:any[]=[];let nativeRow:any[]=[];const keyboard:any[][]=[];let count=0;let length=0;
  const flush=()=>{if(row.length){
    if(nativeNavigation)keyboard.push(nativeRow);
    else blocks.push(richButtonRow(row));
    row=[];nativeRow=[];
  }};
  for(const b of post.blocks){
    length+=Array.from(plainText(b.html||'')).length+Array.from(b.label||'').length+Array.from(b.caption||'').length;
    if(length>32768)fail('Превышен лимит текста Telegram');
    if(b.type==='button'){
      if(!b.label?.trim())fail('Укажите название кнопки');
      const button:any={text:b.emojiId?[{type:'custom_emoji',custom_emoji_id:b.emojiId,alternative_text:'🙂'},b.label.trim()]:b.label.trim()};
      if(b.style&&!(b.style==='link'&&!['screen','ephemeral'].includes(b.action||'')))button.style=b.style;
      if(b.action==='url'&&safeUrl(b.url))button.url=b.url;
      else if(b.action==='copy'&&b.copyText)button.copy_text={text:b.copyText};
      else if(b.action==='disabled')button.disabled={};
      else if(b.action==='ephemeral'||b.action==='screen'){
        if(!b.target||!uuid.test(b.id))fail('Кнопка не связана с документом');
        button.callback_data='rp:'+b.id.replaceAll('-','');
      }else fail('Некорректная ссылка кнопки');
      row.push(button);
      if(nativeNavigation){
        const native:any={...button,text:b.label.trim()};
        if(b.emojiId)native.icon_custom_emoji_id=b.emojiId;
        if(native.style==='link')delete native.style;
        if(b.action==='screen'||b.action==='ephemeral')native.callback_data=navigationData(b.id);
        nativeRow.push(native);
      }
      if(row.length===8)flush();
      if(b.action==='screen'&&b.target&&source.browserLinks){
        const token=await shareToken(e,b.target,source.id);
        const link={text:'↗ Экран в браузере',url:origin+'/s/'+token};
        row.push(link);if(nativeNavigation)nativeRow.push(link);
        if(row.length===8)flush();
      }
      continue;
    }
    flush();
    const text=richText(b.html||'');
    const extra=extraBlock(b);if(extra){blocks.push(extra);continue;}
    if(textTypes.includes(b.type)&&!plainText(b.html||''))continue;
    if(b.type==='heading')blocks.push({type:'heading',size:b.size||2,text});
    if(b.type==='text')blocks.push({type:'paragraph',text});
    if(b.type==='quote')blocks.push({type:'blockquote',blocks:[{type:'paragraph',text}]});
    if(b.type==='code')blocks.push({type:'pre',text:plainText(b.html||''),...(b.language?{language:b.language}:{})});
    if(b.type==='list')blocks.push({type:'list',items:listItems(plainText(b.html||'').split('\n').filter(Boolean),b)});
    if(b.type==='divider')blocks.push({type:'divider'});
    if(galleryTypes.includes(b.type)){
      const gallery:any[]=[];
      for(const src of b.sources||[])if(src){if(++count>50)fail('Слишком много медиа');gallery.push({type:'photo',photo:{type:'photo',media:await resolveMedia(src,'photo')}});}
      if(gallery.length)blocks.push({type:b.type,blocks:gallery,...(b.caption?{caption:{text:b.caption}}:{})});
    }
    if(mediaTypes.includes(b.type)){
      if(++count>50)fail('Слишком много медиа');
      const type=b.type==='image'?'photo':b.type;
      const media=await resolveMedia(b.src||'',type);
      blocks.push({type,[type]:{type,media,...(['photo','video','animation'].includes(type)&&b.spoiler?{has_spoiler:true}:{}),...(['photo','video','animation'].includes(type)&&b.captionAbove?{show_caption_above_media:true}:{})},...(b.caption?{caption:{text:b.caption}}:{})});
    }
  }
  flush();if(!blocks.length&&keyboard.length)blocks.push({type:'paragraph',text:'\u200b'});
  if(!blocks.length)fail('Сообщение пустое');
  const rich_message={blocks};
  const ids=emojiNodes(rich_message).map(n=>n.custom_emoji_id);
  if(ids.length){
    applyEmojiAlternatives(rich_message,await emojiAlternatives(e,ids));
  }
  return {rich_message,files,mediaRefs,...(nativeNavigation?{reply_markup:{inline_keyboard:keyboard}}:{})};
}
async function rememberMedia(e:Env,refs:string[],message:any){
  if(!message?.rich_message?.blocks)return;
  const ids:string[]=[];
  const walk=(blocks:any[])=>{for(const b of blocks||[]){
    if(['photo','video','audio','document','animation','voice_note'].includes(b.type)){
      const value=b[b.type];ids.push((Array.isArray(value)?value[value.length-1]:value)?.file_id||'');
    }else if(Array.isArray(b.blocks))walk(b.blocks);
  }};
  walk(message.rich_message.blocks);
  if(ids.length!==refs.length)return;
  const bot=e.TELEGRAM_BOT_TOKEN?.split(':')[0]||'';
  const statements=refs.flatMap((src,i)=>src.startsWith('/media/')&&ids[i]?[sql(e,'INSERT OR REPLACE INTO telegram_media VALUES(?,?,?)',bot,src,ids[i])]:[]);
  if(statements.length)try{await e.DB.batch(statements);}catch{/* cache is optional */}
}
async function syncEntry(e:Env,entry:any,origin:string,expected?:string){
  const p=await project(e,entry.project_id);if(!p)fail('Проект не найден');
  if(expected&&p.updatedAt!==expected)return {done:false,warning:'',delivery:undefined};
  const c=await compile(e,p.main,origin,p);
  if(expected){
    const row=await sql(e,'SELECT updated_at FROM projects WHERE id=?',p.id).first<{updated_at:string}>();
    if(row?.updated_at!==expected)return {done:false,warning:'',delivery:undefined};
  }
  let warning='';
  let delivery:{keyboardButtons:number;richButtons:number}|undefined;
  try{
    // Older publications may still have a classic keyboard below the message.
    // Explicitly remove it when moving buttons into the rich message body.
    const result=await sendRich(e,{chat_id:entry.chat_id,message_id:entry.message_id,rich_message:c.rich_message,reply_markup:{inline_keyboard:[]}},c.files,'editMessageText');
    const countRichButtons=(value:any):number=>!value||typeof value!=='object'?0:
      Array.isArray(value)?value.reduce((n,v)=>n+countRichButtons(v),0):
      (value.type==='button'?1:0)+Object.values(value).reduce<number>((n,v)=>n+countRichButtons(v),0);
    if(result&&typeof result==='object')delivery={
      keyboardButtons:(result.reply_markup?.inline_keyboard||[]).reduce((n:number,row:any[])=>n+row.length,0),
      richButtons:countRichButtons(result.rich_message)
    };
    await rememberMedia(e,c.mediaRefs,result);
    warning=emojiDeliveryWarning(c.rich_message,result?.rich_message);
  }catch(error){if(!(error instanceof Error)||!error.message.includes('message is not modified'))throw error;}
  await sql(e,"UPDATE projects SET body=json_set(body,'$.status','published') WHERE id=? AND updated_at=?",p.id,p.updatedAt).run();
  return {done:true,warning,delivery};
}
const pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function runPublicationSync(e:Env,id:string,version:string,origin:string){
  await pause(2200);
  const lease=uid();
  let locked=false;
  for(let i=0;i<7;i++){
    const row=await sql(e,'UPDATE publication_sync SET lease_until=?,lease_id=?,state=\'running\' WHERE project_id=? AND version=? AND lease_until<? RETURNING project_id',
      Date.now()+15000,lease,id,version,Date.now()).first();
    if(row){locked=true;break;}
    const current=await sql(e,'SELECT version FROM publication_sync WHERE project_id=?',id).first<{version:string}>();
    if(current?.version!==version)return;
    await pause(1800);
  }
  if(!locked)return;
  try{
    const entry=await sql(e,'SELECT * FROM publications WHERE project_id=? ORDER BY created_at DESC LIMIT 1',id).first<any>();
    if(!entry)fail('Публикация не найдена');
    const result=await syncEntry(e,entry,origin,version);
    await sql(e,'UPDATE publication_sync SET state=?,detail=? WHERE project_id=? AND version=?',result.done?'done':'superseded',result.warning,id,version).run();
  }catch(error){
    const detail=error instanceof Error?error.message:'Ошибка Telegram';
    await sql(e,'UPDATE publication_sync SET state=\'error\',detail=? WHERE project_id=? AND version=?',
      (e.TELEGRAM_BOT_TOKEN?detail.replaceAll(e.TELEGRAM_BOT_TOKEN,'[скрыто]'):detail).slice(0,250),id,version).run();
  }finally{
    await sql(e,'UPDATE publication_sync SET lease_until=0,lease_id=NULL WHERE project_id=? AND lease_id=?',id,lease).run();
  }
}
async function queuePublicationSync(e:Env,p:Project,origin:string,ctx?:{waitUntil(p:Promise<unknown>):void}){
  if(p.autoSync===false||!ctx)return;
  const entry=await sql(e,'SELECT id FROM publications WHERE project_id=? ORDER BY created_at DESC LIMIT 1',p.id).first();
  if(!entry)return;
  await sql(e,"INSERT INTO publication_sync(project_id,version,state,detail) VALUES(?,?,'pending','') ON CONFLICT(project_id) DO UPDATE SET version=excluded.version,state='pending',detail=''",p.id,p.updatedAt).run();
  ctx.waitUntil(runPublicationSync(e,p.id,p.updatedAt,origin).catch(()=>{}));
}
async function sendRich(e:Env,payload:Record<string,unknown>,files:Map<string,Blob>,method='sendRichMessage'){
  if(!files.size)return tg(e,method,payload);
  const form=new FormData();
  for(const [k,v] of Object.entries(payload))form.set(k,typeof v==='string'?v:JSON.stringify(v));
  const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','application/pdf':'pdf','video/mp4':'mp4','video/webm':'webm','audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg'};
  for(const [k,blob] of files)form.set(k,blob,k+'.'+(extensions[blob.type]||'bin'));
  return tg(e,method,form);
}
async function channel(e:Env,chatId:string){
  if(!/^(?:@[a-zA-Z0-9_]{5,32}|-\d+)$/.test(chatId))fail('Укажите @username или ID канала');
  const bot=await tg(e,'getMe',{}), chat=await tg(e,'getChat',{chat_id:chatId});
  if(chat.type!=='channel')fail('Это не канал');
  let member:any;
  try {member=await tg(e,'getChatMember',{chat_id:chat.id,user_id:bot.id});}
  catch {fail('Добавьте бота в администраторы канала с правом публикации');}
  if(member.status!=='creator'&&!(member.status==='administrator'&&member.can_post_messages))fail('Добавьте бота в администраторы с правом публикации');
  return {bot:bot.username,chatId:String(chat.id),title:chat.title,canPost:true};
}
async function traceScreen(e:Env,stage:string,detail:string){
  try{
    await e.DB.batch([
      sql(e,'INSERT INTO screen_diagnostics(created_at,stage,detail) VALUES(?,?,?)',now(),stage,detail.slice(0,250)),
      sql(e,'DELETE FROM screen_diagnostics WHERE id NOT IN (SELECT id FROM screen_diagnostics ORDER BY id DESC LIMIT 100)')
    ]);
  }catch{/* diagnostics must not interrupt delivery */}
}
async function callback(e:Env,q:any,origin:string){
  const answer=async(text?:string)=>{try{await tg(e,'answerCallbackQuery',{callback_query_id:q.id,...(text?{text,show_alert:true}:{})});}catch{/* expired */}};
  const reject=async(stage:string,text:string)=>{await traceScreen(e,stage,'Переход отклонён');if(q?.id)await answer(text);};
  const key=navigationKey(q?.data);
  if(!q?.id||!q?.from?.id||!q?.message||!key){await reject('invalid_query','Кнопка недоступна');return;}
  const m=await sql(e,'SELECT * FROM callbacks WHERE data=?',key).first<any>();
  if(!m){await reject('missing_mapping','Кнопка устарела. Обновите публикацию в студии.');return;}
  const p=await project(e,m.project_id), chat=String(q.message.chat?.id||'');
  const ephemeral=typeof q.message.ephemeral_message_id==='number';
  const view=ephemeral?await sql(e,'SELECT * FROM view_origins WHERE chat_id=? AND ephemeral_id=? AND user_id=?',chat,q.message.ephemeral_message_id,q.from.id).first<any>():null;
  const valid=ephemeral
    ?await sql(e,'SELECT 1 FROM origins WHERE chat_id=? AND ephemeral_id=? AND user_id=? AND project_id=?',chat,q.message.ephemeral_message_id,q.from.id,m.project_id).first()
    :await sql(e,'SELECT 1 FROM publications WHERE chat_id=? AND message_id=? AND project_id=?',chat,q.message.message_id||0,m.project_id).first();
  const validView=view?view.project_id===m.project_id:!!valid;
  const doc=ephemeral?(view?.document==='main'?p?.main:p?.ephemeral):p?.main;
  const b=doc?.blocks.find(b=>b.id===m.button_id&&b.type==='button'&&(b.action==='ephemeral'||b.action==='screen'));
  if(!validView||!b||!p||b.target!==m.target_id){await reject('invalid_origin','Кнопка недоступна. Обновите публикацию в студии.');return;}
  const target=b.action==='screen'?await project(e,m.target_id):p;
  const targetDoc=b.action==='screen'?target?.main:target?.ephemeral;
  if(!target||!targetDoc||(b.action==='ephemeral'&&targetDoc.id!==m.target_id)){await reject('missing_target','Экран недоступен');return;}
  let stage='compile';
  try{
    const c=await compile(e,targetDoc,origin,target,true);
    const document=b.action==='screen'?'main':'ephemeral';
    if(ephemeral && (view || b.action==='screen')){
      stage='edit_ephemeral';
      await sendRich(e,{chat_id:chat,receiver_user_id:q.from.id,ephemeral_message_id:q.message.ephemeral_message_id,rich_message:c.rich_message,reply_markup:c.reply_markup},c.files,'editEphemeralMessageText');
      await sql(e,'INSERT OR REPLACE INTO view_origins VALUES(?,?,?,?,?)',chat,q.message.ephemeral_message_id,q.from.id,target.id,document).run();
    }else{
      stage='send_ephemeral';
      const result=await sendRich(e,{rich_message:c.rich_message,reply_markup:c.reply_markup,ephemeral_message_parameters:{callback_query_id:q.id,...(!ephemeral?{replace_callback_query_message:b.action==='screen'||!!b.replace}:{})}},c.files);
      if(typeof result?.ephemeral_message_id!=='number')throw Error('Telegram не вернул ID персонального сообщения');
      await sql(e,'INSERT OR REPLACE INTO view_origins VALUES(?,?,?,?,?)',chat,result.ephemeral_message_id,q.from.id,target.id,document).run();
      await rememberMedia(e,c.mediaRefs,result);
    }
    await answer();
    await traceScreen(e,stage+'_ok','Telegram принял запрос');
  }catch(error){
    const message=error instanceof Error?error.message:'Ошибка';
    await traceScreen(e,stage+'_error',e.TELEGRAM_BOT_TOKEN?message.replaceAll(e.TELEGRAM_BOT_TOKEN,'[скрыто]'):message);
    await answer('Не удалось открыть экран. Проверьте диагностику в студии.');
  }
}
function fileKind(bytes:Uint8Array):{ext:string;mime:string}|null {
  const s=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b));
  if(s(0,5)==='%PDF-')return {ext:'pdf',mime:'application/pdf'};
  if(['GIF87a','GIF89a'].includes(s(0,6)))return {ext:'gif',mime:'image/gif'};
  if(bytes[0]===137&&s(1,4)==='PNG'&&bytes[4]===13&&bytes[5]===10)return {ext:'png',mime:'image/png'};
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {ext:'jpg',mime:'image/jpeg'};
  if(s(0,4)==='RIFF'&&s(8,12)==='WEBP')return {ext:'webp',mime:'image/webp'};
  if(s(0,4)==='OggS')return {ext:'ogg',mime:'audio/ogg'};
  if(s(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224))return {ext:'mp3',mime:'audio/mpeg'};
  if(s(4,8)==='ftyp')return /M4A|M4B/.test(s(8,12))?{ext:'m4a',mime:'audio/mp4'}:{ext:'mp4',mime:'video/mp4'};
  if(bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return {ext:'webm',mime:'video/webm'};
  return null;
}
export default {
  async fetch(req:Request,e:Env,ctx?:{waitUntil(p:Promise<unknown>):void}):Promise<Response>{
    const url=new URL(req.url),path=url.pathname,origin=url.origin;
    try {
      if(req.method==='GET'){
        const view=path.match(/^\/api\/shared\/([a-f0-9]{64})$/);
        if(view){const data=await sharedView(e,view[1]);return data?json(data):json({error:'Экран не найден'},404);}
        const media=path.match(/^\/shared-media\/([a-f0-9]{64})\/([a-zA-Z0-9.-]+)$/);
        if(media){
          const p=await sharedProject(e,media[1]),key=media[2],src='/media/'+key;
          if(!p||!p.main.blocks.some(b=>b.src===src||b.sources?.includes(src)))return new Response(null,{status:404});
          if(key==='cover.png')return e.ASSETS.fetch(new Request(origin+'/cover.png'));
          if(!/^[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm|pdf|gif)$/i.test(key))return new Response(null,{status:404});
          const blob=await mediaBlob(e,key);if(!blob)return new Response(null,{status:404});
          const headers:Record<string,string>={'Content-Type':blob.type,'Cache-Control':'private, max-age=60','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
          const range=req.headers.get('Range')?.match(/^bytes=(\d+)-(\d*)$/);
          if(range){
            const start=Number(range[1]),end=Math.min(range[2]?Number(range[2]):blob.size-1,blob.size-1);
            if(start>end||start>=blob.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
            headers['Content-Range']='bytes '+start+'-'+end+'/'+blob.size;headers['Content-Length']=String(end-start+1);
            return new Response(blob.slice(start,end+1,blob.type),{status:206,headers});
          }
          return new Response(blob,{headers});
        }
        const emoji=path.match(/^\/shared-emoji\/([a-f0-9]{64})\/(\d{1,20})$/);
        if(emoji){
          const p=await sharedProject(e,emoji[1]),id=emoji[2];
          if(!p||!p.main.blocks.some(b=>b.emojiId===id||(b.html||'').includes('data-emoji-id="'+id+'"')))return new Response(null,{status:404});
          const blob=await emojiBlob(e,id,url.searchParams.get('animated')==='1');
          return new Response(blob,{headers:{'Content-Type':blob.type,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'}});
        }
        if(/^\/s\/[a-f0-9]{64}$/.test(path)){
          const r=await e.ASSETS.fetch(new Request(origin+'/'));
          const headers=new Headers(r.headers);headers.set('Referrer-Policy','no-referrer');headers.set('Cache-Control','no-store');
          return new Response(r.body,{status:r.status,headers});
        }
      }
      if(path==='/telegram/webhook'&&req.method==='POST'){
        const secret=req.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
        if(!e.TELEGRAM_WEBHOOK_SECRET||!await equal(secret,e.TELEGRAM_WEBHOOK_SECRET))return json({error:'Forbidden'},403);
        if(Number(req.headers.get('Content-Length')||0)>2*1024*1024)return json({error:'Update too large'},413);
        const update=await req.json() as any;
        if(!Number.isSafeInteger(update.update_id))return json({error:'Invalid update'},400);
        const claim=await sql(e,"INSERT OR IGNORE INTO updates VALUES(?,'processing') RETURNING id",update.update_id).first();
        if(!claim)return json({ok:true});
        try {if(update.callback_query)await callback(e,update.callback_query,origin);
          const m=update.message;
          if(m?.chat?.type==='private'&&String(m.from?.id)===await miniOwner(e)){
            const ids=[...new Set<string>((m.entities||m.caption_entities||[]).filter((x:any)=>x.type==='custom_emoji').map((x:any)=>String(x.custom_emoji_id)).filter((x:string)=>/^\d{1,20}$/.test(x)))];
            if(ids.length)await tg(e,'sendMessage',{chat_id:m.chat.id,text:'ID премиум-эмодзи:\n'+ids.join('\n')});
          }
          await sql(e,"UPDATE updates SET state='done' WHERE id=?",update.update_id).run();
        }catch{await sql(e,"UPDATE updates SET state='failed' WHERE id=?",update.update_id).run();}
        return json({ok:true});
      }
      if(path==='/api/miniapp/claim'&&req.method==='POST'){
        if(req.headers.get('Origin')!==origin||req.headers.get('X-Studio-Request')!=='1')return json({error:'Forbidden'},403);
        const user=await telegramUser(req,e);
        if(!user||!e.STUDIO_PASSWORD)return json({error:'Откройте студию в Telegram'},403);
        const ip=req.headers.get('CF-Connecting-IP')||'local';
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip))),x=>x.toString(16).padStart(2,'0')).join('');
        const key='attempt:'+digest,minute=Math.floor(Date.now()/60000);
        const attempt=await sql(e,'INSERT INTO miniapp_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN value LIKE ? THEN substr(value,1,instr(value,\':\')) || (CAST(substr(value,instr(value,\':\')+1) AS INTEGER)+1) ELSE excluded.value END RETURNING value',key,minute+':1',minute+':%').first<{value:string}>();
        if(Number(attempt?.value.split(':')[1])>5)return json({error:'Повторите через минуту'},429);
        const body=await req.json() as any;
        if(typeof body.password!=='string'||!await equal(body.password,e.STUDIO_PASSWORD))return json({error:'Неверный пароль'},403);
        await sql(e,"INSERT OR REPLACE INTO miniapp_settings VALUES('owner',?)",user).run();
        return json({ok:true});
      }
      // The application shell contains no private data and must load before Telegram initData is available.
      if(req.method==='GET' && (path==='/'||path==='/index.html'||path.startsWith('/assets/')||path==='/cover.png'))
        return e.ASSETS.fetch(req);
      if(!e.STUDIO_PASSWORD||e.STUDIO_PASSWORD.length<16)return json({error:'Настройте STUDIO_PASSWORD на сервере'},503);
      const basic=await authorized(req,e);
      if(!basic){
        const user=await telegramUser(req,e);
        if(!user||user!==await miniOwner(e)){
          if(req.headers.get('X-Telegram-Init-Data'))return json({error:'Привяжите Telegram с помощью пароля студии'},403);
          return new Response('Вход в Rich Post Studio',{status:401,headers:{'WWW-Authenticate':'Basic realm="Rich Post Studio", charset="UTF-8"','Cache-Control':'no-store'}});
        }
      }
      if(path.startsWith('/api/')){
        if(path!=='/api/media' && Number(req.headers.get('Content-Length')||0)>2*1024*1024)return json({error:'Запрос слишком большой'},413);
        if(!['GET','HEAD'].includes(req.method) && (req.headers.get('X-Studio-Request')!=='1'||req.headers.get('Origin')!==origin))
          return json({error:'Недопустимый запрос'},403);
        const emoji=path.match(/^\/api\/emoji\/(\d{1,20})$/);
        if(emoji&&req.method==='GET'){
          const blob=await emojiBlob(e,emoji[1],url.searchParams.get('animated')==='1');
          return new Response(blob,{headers:{'Content-Type':blob.type,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'}});
        }
        if(path==='/api/emoji-previews'&&req.method==='POST'){
          const body=await req.json() as any;
          if(!Array.isArray(body.ids)||body.ids.length>32||body.ids.some((id:unknown)=>typeof id!=='string'||!/^\d{1,20}$/.test(id)))fail('Некорректные ID эмодзи');
          const ids=[...new Set<string>(body.ids)];
          if(!ids.length)return json({items:[]});
          const stickers=await tg(e,'getCustomEmojiStickers',{custom_emoji_ids:ids});
          const byId=new Map<string,any>((stickers||[]).map((s:any)=>[s.custom_emoji_id,s]));
          const items:{id:string;url:string;animated:boolean}[]=[];
          let cursor=0;
          await Promise.all(Array.from({length:Math.min(4,ids.length)},async()=>{
            while(cursor<ids.length){
              const id=ids[cursor++],sticker=byId.get(id);if(!sticker)continue;
              try{
                const original=await mediaBlob(e,'emoji-asset:'+id);
                const image=original?.type.startsWith('image/')?original:await emojiBlob(e,id,false,sticker);
                if(image.size>256*1024)continue;
                items.push({id,url:'data:'+image.type+';base64,'+encode(new Uint8Array(await image.arrayBuffer())),animated:!!(sticker.is_animated||sticker.is_video)});
              }catch{/* individual emoji can be retried separately */}
            }
          }));
          return json({items});
        }
        if(path==='/api/emoji-pack'&&req.method==='POST'){
          const body=await req.json() as any;
          const input=String(body.link||'').trim();
          const match=input.match(/^(?:(?:https?:\/\/)?(?:www\.)?t\.me\/addemoji\/|tg:\/\/addemoji\?set=)?([A-Za-z][A-Za-z0-9_]{0,63})(?:\?.*)?$/i);
          if(!match)fail('Вставьте ссылку на набор t.me/addemoji/…');
          const pack=await tg(e,'getStickerSet',{name:match[1]});
          if(pack.sticker_type!=='custom_emoji')fail('Это не набор премиум-эмодзи');
          return json({name:pack.name,title:pack.title,items:pack.stickers.filter((s:any)=>/^\d{1,20}$/.test(s.custom_emoji_id||'')).slice(0,200).map((s:any)=>({id:s.custom_emoji_id,emoji:s.emoji||'🙂'}))});
        }
        if(path==='/api/emoji-check'&&req.method==='POST'){
          const b=await req.json() as any,p=await project(e,String(b.projectId||''));
          if(!p)fail('Проект не найден');
          const nodes=[p.main,p.ephemeral].filter(Boolean).flatMap(d=>d!.blocks.flatMap(block=>[
            ...emojiNodes(richText(block.html||'')),
            ...(block.emojiId?[{type:'custom_emoji' as const,custom_emoji_id:block.emojiId,alternative_text:'🙂'}]:[])
          ]));
          const alternatives=await emojiAlternatives(e,nodes.map(n=>n.custom_emoji_id));
          return json({total:nodes.length,unique:new Set(nodes.map(n=>n.custom_emoji_id)).size,
            found:nodes.filter(n=>alternatives.has(n.custom_emoji_id)).length,
            differentAlternatives:nodes.filter(n=>alternatives.has(n.custom_emoji_id)&&alternatives.get(n.custom_emoji_id)!==n.alternative_text).length});
        }
        if(path==='/api/version'&&req.method==='GET'){
          const row=await sql(e,'SELECT updated_at FROM projects WHERE id=?',url.searchParams.get('id')||'').first<{updated_at:string}>();
          return row?json({updatedAt:row.updated_at}):json({error:'Проект не найден'},404);
        }
        const syncStatus=path.match(/^\/api\/projects\/([0-9a-f-]+)\/sync-status$/);
        if(syncStatus&&req.method==='GET'){
          const row=await sql(e,'SELECT version,state,detail FROM publication_sync WHERE project_id=?',syncStatus[1]).first();
          return json(row||{state:'none'});
        }
        if(path==='/api/telegram/diagnostics'&&req.method==='GET'){
          const events=await sql(e,'SELECT created_at,stage,detail FROM screen_diagnostics ORDER BY id DESC LIMIT 20').all();
          return json({events:events.results});
        }
        const revoke=path.match(/^\/api\/projects\/([0-9a-f-]+)\/revoke-share$/);
        if(revoke&&req.method==='POST'){
          await sql(e,'DELETE FROM screen_shares WHERE project_id=? OR project_id LIKE ?',revoke[1],'%:'+revoke[1]).run();
          return json({ok:true});
        }
        const legacyRevoke=path.match(/^\/api\/projects\/([0-9a-f-]+)\/revoke-legacy-links$/);
        if(legacyRevoke&&req.method==='POST'){
          const p=await project(e,legacyRevoke[1]);if(!p)fail('Проект не найден');
          const targets=[...new Set([p.main,p.ephemeral].flatMap(d=>(d?.blocks||[]).filter(b=>b.action==='screen'&&b.target).map(b=>b.target!)))];
          if(targets.length)await e.DB.batch(targets.map(id=>sql(e,'DELETE FROM screen_shares WHERE project_id=?',id)));
          return json({ok:true});
        }
        if(path==='/api/state'&&req.method==='GET'){
          await seed(e);
          const h=await sql(e,'SELECT * FROM publications ORDER BY created_at DESC').all<any>();
          let rows:{results:{body:string}[]};
          if(url.searchParams.get('compact')==='1'){
            const choice=await sql(e,"SELECT id FROM projects ORDER BY CASE WHEN id=? THEN 0 WHEN json_extract(body,'$.name') LIKE '%Studio Notes%' THEN 1 ELSE 2 END,updated_at DESC LIMIT 1",url.searchParams.get('selected')||'').first<{id:string}>();
            rows=await sql(e,`SELECT CASE WHEN id=? THEN body WHEN json_type(body,'$.ephemeral')='object' THEN json_set(body,'$.main.blocks',json('[]'),'$.ephemeral.blocks',json('[]')) ELSE json_set(body,'$.main.blocks',json('[]')) END AS body FROM projects ORDER BY updated_at DESC`,choice?.id||'').all<{body:string}>();
          }else rows=await sql(e,'SELECT body FROM projects ORDER BY updated_at DESC').all<{body:string}>();
          const projects=rows.results.map(r=>JSON.parse(r.body) as Project);
          return json({projects,history:h.results.map(r=>({id:r.id,projectId:r.project_id,chatId:r.chat_id,messageId:r.message_id,createdAt:r.created_at})),telegram:{configured:!!e.TELEGRAM_BOT_TOKEN,mode:'webhook',serverSync:true}});
        }
        if(path==='/api/projects'&&req.method==='POST'){
          const body=await req.json() as any;return json(await save(e,fresh(String(body.name||'Новый проект').trim().slice(0,120)),true),201);
        }
        const match=path.match(/^\/api\/projects\/([0-9a-f-]+)$/);
        if(match){
          const p=await project(e,match[1]);if(!p)return json({error:'Проект не найден'},404);
          if(req.method==='GET')return json(p);
          if(req.method==='PUT'){
            const saved=await save(e,validate(await req.json(),p));
            await queuePublicationSync(e,saved,origin,ctx);
            return json(saved);
          }
        }
        if(path==='/api/media'&&req.method==='POST'){
          if(Number(req.headers.get('Content-Length')||0)>21*1024*1024)fail('Файл слишком большой');
          const form=await req.formData(),file=form.get('file');
          if(!(file instanceof File)||file.size>20*1024*1024)fail('Файл превышает 20 МБ');
          const bytes=await file.arrayBuffer(),kind=fileKind(new Uint8Array(bytes));
          if(!kind)fail('Неподдерживаемый тип файла');
          if(kind.mime.startsWith('image/')&&file.size>10*1024*1024)fail('Изображение превышает 10 МБ');
          const key=uid()+'.'+kind.ext;
          const statements=[sql(e,'INSERT INTO media VALUES(?,?,?)',key,kind.mime,file.size)];
          const raw=new Uint8Array(bytes),size=512*1024;
          for(let offset=0,part=0;offset<raw.length;offset+=size,part++)
            statements.push(sql(e,'INSERT INTO media_chunks VALUES(?,?,?)',key,part,encode(raw.subarray(offset,offset+size))));
          await e.DB.batch(statements);
          return json({src:'/media/'+key,mime:kind.mime},201);
        }
        if(path==='/api/telegram/check'&&req.method==='POST'){
          const b=await req.json() as any;return json(b.chatId?await channel(e,String(b.chatId).trim()):{bot:(await tg(e,'getMe',{})).username});
        }
        if(path==='/api/telegram/webhook'&&req.method==='POST'){
          if(!e.TELEGRAM_WEBHOOK_SECRET)fail('Webhook secret не настроен');
          await tg(e,'setWebhook',{url:origin+'/telegram/webhook',secret_token:e.TELEGRAM_WEBHOOK_SECRET,allowed_updates:['callback_query','message']});
          return json({ok:true});
        }
        if(path==='/api/telegram/miniapp'&&req.method==='POST'){
          await tg(e,'setChatMenuButton',{menu_button:{type:'web_app',text:'Студия',web_app:{url:origin+'/'}}});
          return json({ok:true});
        }
        if(path==='/api/publish'&&req.method==='POST'){
          const b=await req.json() as any,p=await project(e,String(b.projectId));
          if(!p)fail('Проект не найден');
          const ch=await channel(e,String(b.chatId||'').trim()),c=await compile(e,p.main,origin,p);
          if(p.ephemeral)await compile(e,p.ephemeral,origin,p);
          const result=await sendRich(e,{chat_id:ch.chatId,rich_message:c.rich_message},c.files);
          await rememberMedia(e,c.mediaRefs,result);
          const entry={id:uid(),projectId:p.id,chatId:String(result.chat.id),messageId:result.message_id,createdAt:now()};
          p.status='published';
          await e.DB.batch([
            sql(e,'INSERT INTO publications VALUES(?,?,?,?,?)',entry.id,p.id,entry.chatId,entry.messageId,entry.createdAt),
            sql(e,"UPDATE projects SET body=json_set(body,'$.status','published') WHERE id=? AND updated_at=?",p.id,p.updatedAt)
          ]);return json({...entry,emojiWarning:emojiDeliveryWarning(c.rich_message,result?.rich_message)});
        }
        if(path==='/api/sync'&&req.method==='POST'){
          const b=await req.json() as any;
          const entry=await sql(e,'SELECT * FROM publications WHERE id=?',String(b.publicationId||'')).first<any>();
          if(!entry)fail('Публикация не найдена');
          const result=await syncEntry(e,entry,origin);
          return json({ok:true,emojiWarning:result.warning,delivery:result.delivery});
        }
        return json({error:'Маршрут не найден'},404);
      }
      if(path.startsWith('/media/')){
        const key=path.slice(7);
        if(key==='cover.png')return e.ASSETS.fetch(new Request(origin+'/cover.png'));
        if(!/^[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm|pdf|gif)$/i.test(key))return new Response(null,{status:404});
        const obj=await mediaBlob(e,key);
        return obj?new Response(obj,{headers:{'Content-Type':obj.type,'Cache-Control':'private, max-age=300','X-Content-Type-Options':'nosniff'}}):new Response(null,{status:404});
      }
      return e.ASSETS.fetch(req);
    }catch(error){const message=error instanceof Error?error.message:'Ошибка сервера';return json({error:e.TELEGRAM_BOT_TOKEN?message.replaceAll(e.TELEGRAM_BOT_TOKEN,'[скрыто]'):message},400);}
  }
};
