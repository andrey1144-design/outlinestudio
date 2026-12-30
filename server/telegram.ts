import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { db, dataDir, getProject, id, now } from './db.js';
import { richText, safeUrl } from './validation.js';
import type { Post, Project } from '../shared/model.js';

export class TelegramError extends Error {
  constructor(message:string, public code=502) { super(message); }
}
export const configured=()=>!!process.env.TELEGRAM_BOT_TOKEN;
export async function telegram(method:string, payload:Record<string,any>={}, files:Map<string,string>=new Map()):Promise<any> {
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token) throw new TelegramError('Токен бота не настроен на сервере',503);
  let body:BodyInit; let headers:Record<string,string>={};
  if(files.size){
    const form=new FormData();
    for(const [k,v] of Object.entries(payload)) form.set(k,typeof v==='string'?v:JSON.stringify(v));
    for(const [key,path] of files) {
      const bytes=await readFile(path);
      form.set(key,new Blob([new Uint8Array(bytes)]),key+extname(path));
    }
    body=form;
  } else { headers={'Content-Type':'application/json'}; body=JSON.stringify(payload); }
  try {
    const res=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers,body,signal:AbortSignal.timeout(method==='getUpdates'?35000:12000)});
    const json=await res.json() as any;
    if(!json.ok) throw new TelegramError(String(json.description||'Ошибка Telegram').replaceAll(token,'[скрыто]'),json.error_code||502);
    return json.result;
  } catch(e) {
    if(e instanceof TelegramError) throw e;
    throw new TelegramError('Не удалось связаться с Telegram. Проверьте сеть и состояние бота.');
  }
}
export function compile(post:Post):{rich_message:{blocks:any[]},files:Map<string,string>} {
  const blocks:any[]=[]; const files=new Map<string,string>();
  const mediaCount=post.blocks.filter(b=>['image','video','audio'].includes(b.type)).length;
  if(mediaCount>50) throw new Error('Telegram допускает до 50 медиа в сообщении');
  if(post.blocks.reduce((n,b)=>n+Array.from(plainText(b.html||'')).length+Array.from(b.label||'').length+Array.from(b.caption||'').length,0)>32768)
    throw new Error('Текст превышает лимит Telegram в 32768 символов');
  let row:any[]=[];
  const flush=()=>{ if(row.length){blocks.push({type:'buttons',buttons:row,align:'left'});row=[];} };
  for(const b of post.blocks){
    if(b.type==='button'){
      const label=b.label?.trim();
      if(!label) throw new Error('У кнопки нет названия');
      let button:any={text:label};
      if(b.action==='url' && safeUrl(b.url)) button.url=b.url;
      else if(b.action==='ephemeral'||b.action==='screen'){
        const m=db.prepare('SELECT data,targetId FROM CallbackMappings WHERE buttonId=?').get(b.id) as any;
        if(!m || m.targetId!==b.target) throw new Error('Кнопка не связана с эфемерным сообщением');
        button.callback_data=m.data;
      } else throw new Error('Укажите корректную ссылку для кнопки');
      row.push(button); if(row.length===8) flush(); continue;
    }
    flush();
    if(['heading','text','quote','list','code'].includes(b.type) && !plainText(b.html||'')) continue;
    const text=richText(b.html||'');
    if(b.type==='heading') blocks.push({type:'heading',size:2,text});
    if(b.type==='text') blocks.push({type:'paragraph',text});
    if(b.type==='quote') blocks.push({type:'blockquote',blocks:[{type:'paragraph',text}]});
    if(b.type==='code') blocks.push({type:'pre',text:plainText(b.html||'')});
    if(b.type==='list'){
      const lines=plainText(b.html||'').split('\n').filter(Boolean);
      blocks.push({type:'list',items:lines.map(line=>({blocks:[{type:'paragraph',text:line}]}))});
    }
    if(b.type==='divider') blocks.push({type:'divider'});
    if(b.type==='image'||b.type==='video'||b.type==='audio'){
      if(!b.src) throw new Error('Укажите файл или URL для медиа');
      let media=b.src;
      if(media.startsWith('/media/')){
        const filename=media.slice(7);
        const mime=filename==='cover.png'?'image/png':(db.prepare('SELECT mime FROM Media WHERE filename=?').get(filename) as any)?.mime;
        const expected=b.type==='image'?'image/':b.type+'/';
        if(!mime?.startsWith(expected)) throw new Error('Тип файла не соответствует блоку');
        const path=filename==='cover.png'?resolve('assets',filename):resolve(dataDir,'uploads',filename);
        const key='file'+files.size; files.set(key,path); media='attach://'+key;
      } else if(!safeUrl(media)) throw new Error('Некорректный URL медиа');
      const type=b.type==='image'?'photo':b.type;
      blocks.push({type,[type]:{type,media},...(b.caption?{caption:{text:b.caption}}:{})});
    }
  }
  flush();
  if(!blocks.length) throw new Error('Сообщение пустое');
  return {rich_message:{blocks},files};
}
import { parseDocument } from 'htmlparser2';
function plainText(html:string):string {
  const walk=(n:any):string=>n.type==='text'?n.data:n.name==='br'?'\n':(n.children||[]).map(walk).join('')+(['p','div','li'].includes(n.name)?'\n':'');
  return parseDocument(html).children.map(walk).join('').trim();
}
export async function checkChannel(chatId:string) {
  if(!/^(?:@[a-zA-Z0-9_]{5,32}|-\d+)$/.test(chatId)) throw new Error('Укажите @username или числовой ID канала');
  const bot=await telegram('getMe');
  const chat=await telegram('getChat',{chat_id:chatId});
  if(chat.type!=='channel') throw new Error('Указанный чат не является каналом');
  const member=await telegram('getChatMember',{chat_id:chat.id,user_id:bot.id});
  const canPost=member.status==='creator'||(member.status==='administrator' && member.can_post_messages===true);
  if(!canPost) throw new Error('Добавьте бота в администраторы канала с правом публикации');
  db.prepare('INSERT OR REPLACE INTO TelegramConnections VALUES(?,?,?)').run(String(chat.id),chat.title||chatId,now());
  return {bot:bot.username,chatId:String(chat.id),title:chat.title,canPost};
}
export async function publish(project:Project, chatId:string) {
  const channel=await checkChannel(chatId);
  const c=compile(project.main);
  // Validate linked documents before publishing a button that could not be served.
  if(project.ephemeral) compile(project.ephemeral);
  const result=await telegram('sendRichMessage',{chat_id:channel.chatId,rich_message:c.rich_message},c.files);
  const entry={id:id(),projectId:project.id,chatId:String(result.chat.id),messageId:result.message_id,createdAt:now()};
  db.prepare('INSERT INTO PublicationHistory VALUES(?,?,?,?,?)').run(entry.id,entry.projectId,entry.chatId,entry.messageId,entry.createdAt);
  db.prepare("UPDATE Projects SET status='published' WHERE id=?").run(project.id);
  return entry;
}
export async function handleCallback(q:any, api:typeof telegram=telegram) {
  const data=q?.data;
  const answer=async(text?:string)=>{try {await api('answerCallbackQuery',{callback_query_id:q.id,...(text?{text}:{})});} catch { /* expired query */ }};
  if(typeof data!=='string'|| !/^rp:[0-9a-f]{32}$/.test(data) || !q?.from?.id || !q?.message) { await answer('Кнопка недоступна'); return; }
  const mapping=db.prepare('SELECT * FROM CallbackMappings WHERE data=?').get(data) as any;
  if(!mapping){await answer('Кнопка устарела');return;}
  const project=getProject(mapping.projectId);
  const chatId=String(q.message.chat?.id??'');
  const ephId=q.message.ephemeral_message_id;
  const fromEphemeral=typeof ephId==='number';
  const view=fromEphemeral?db.prepare('SELECT * FROM ViewOrigins WHERE chatId=? AND ephemeralId=? AND userId=?').get(chatId,ephId,q.from.id) as any:null;
  const origin=view?view.projectId===mapping.projectId:fromEphemeral
    ? db.prepare('SELECT 1 FROM EphemeralOrigins WHERE chatId=? AND ephemeralId=? AND userId=? AND projectId=?').get(chatId,ephId,q.from.id,mapping.projectId)
    : db.prepare('SELECT 1 FROM PublicationHistory WHERE chatId=? AND messageId=? AND projectId=?').get(chatId,q.message.message_id??0,mapping.projectId);
  const doc=fromEphemeral?(view?.document==='main'?project?.main:project?.ephemeral):project?.main;
  const button=doc?.blocks.find(b=>b.id===mapping.buttonId && b.type==='button' && (b.action==='ephemeral'||b.action==='screen'));
  const target=button?.action==='screen'?getProject(mapping.targetId):project;
  const targetDoc=button?.action==='screen'?target?.main:target?.ephemeral;
  if(!origin || !button || !target || !targetDoc || (button.action==='ephemeral' && targetDoc.id!==mapping.targetId) || button.target!==mapping.targetId) {await answer('Кнопка недоступна');return;}
  await answer();
  const c=compile(targetDoc);
  const document=button.action==='screen'?'main':'ephemeral';
  if(fromEphemeral && (view || button.action==='screen')){
    await api('editEphemeralMessageText',{chat_id:chatId,receiver_user_id:q.from.id,ephemeral_message_id:ephId,rich_message:c.rich_message},c.files);
    db.prepare('INSERT OR REPLACE INTO ViewOrigins VALUES(?,?,?,?,?)').run(chatId,ephId,q.from.id,target.id,document);
    return;
  }
  // Omitting receiver_user_id binds delivery to the user who pressed this query.
  const result=await api('sendRichMessage',{
    rich_message:c.rich_message,
    ephemeral_message_parameters:{callback_query_id:q.id,...(!fromEphemeral?{replace_callback_query_message:button.action==='screen'||!!button.replace}:{})}
  },c.files);
  if(result?.ephemeral_message_id) db.prepare('INSERT OR REPLACE INTO ViewOrigins VALUES(?,?,?,?,?)').run(chatId,result.ephemeral_message_id,q.from.id,target.id,document);
}
export async function processUpdate(update:any) {
  if(!Number.isSafeInteger(update?.update_id)) return;
  const claim=db.prepare("INSERT OR IGNORE INTO Updates VALUES(?,'processing',?)").run(update.update_id,now());
  if(!claim.changes) return;
  try {
    if(update.callback_query) await handleCallback(update.callback_query);
    db.prepare("UPDATE Updates SET state='done',updatedAt=? WHERE id=?").run(now(),update.update_id);
  } catch(e) {
    // Do not retry an ambiguous send, which could duplicate a personal message.
    db.prepare("UPDATE Updates SET state='failed',updatedAt=? WHERE id=?").run(now(),update.update_id);
    console.error('Ошибка обработки update:',e instanceof Error?e.message:'неизвестная ошибка');
  }
}
export async function poll() {
  let offset=Number((db.prepare("SELECT value FROM Settings WHERE key='offset'").get() as any)?.value||0);
  while(configured()){
    try {
      const updates=await telegram('getUpdates',{offset,timeout:25,allowed_updates:['callback_query']});
      for(const u of updates){
        await processUpdate(u);
        offset=u.update_id+1;
        db.prepare("INSERT OR REPLACE INTO Settings VALUES('offset',?)").run(String(offset));
      }
    } catch(e) {
      console.error('Polling:',e instanceof Error?e.message:'ошибка');
      await new Promise(r=>setTimeout(r,5000));
    }
  }
}
