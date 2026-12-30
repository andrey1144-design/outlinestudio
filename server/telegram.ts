import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { db, dataDir, getProject, id, now } from './db.js';
import { richText, safeUrl } from './validation.js';
import type { Post, Project } from '../shared/model.js';
import { textTypes, mediaTypes, galleryTypes, extraBlock, listItems } from '../shared/blocks.js';
import { emojiNodes, applyEmojiAlternatives, emojiDeliveryWarning } from '../shared/emoji.js';
import { richButtonRow } from '../shared/button-layout.js';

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
async function prepareEmoji(message:unknown,api:typeof telegram=telegram){
  const ids=[...new Set(emojiNodes(message).map(n=>n.custom_emoji_id))];
  if(!ids.length)return;
  const alternatives=new Map<string,string>();
  for(let i=0;i<ids.length;i+=200){
    const stickers=await api('getCustomEmojiStickers',{custom_emoji_ids:ids.slice(i,i+200)});
    for(const s of stickers||[])if(s.custom_emoji_id&&s.emoji)alternatives.set(s.custom_emoji_id,s.emoji);
  }
  applyEmojiAlternatives(message,alternatives);
}
export function compile(post:Post):{rich_message:{blocks:any[]},files:Map<string,string>,mediaRefs:string[]} {
  const blocks:any[]=[]; const files=new Map<string,string>();
  const mediaRefs:string[]=[];
  const resolveMedia=(src:string,type:string)=>{
    mediaRefs.push(src);
    if(src.startsWith('/media/')){
      const cached=db.prepare('SELECT fileId FROM TelegramMedia WHERE botId=? AND src=?').get((process.env.TELEGRAM_BOT_TOKEN||'').split(':')[0],src) as any;
      if(cached)return cached.fileId as string;
      const filename=src.slice(7);
      const mime=filename==='cover.png'?'image/png':(db.prepare('SELECT mime FROM Media WHERE filename=?').get(filename) as any)?.mime;
      const expected=type==='photo'?'image/':type==='video'||type==='animation'?'video/':type==='audio'||type==='voice_note'?'audio/':'';
      if(!mime||(expected&&!mime.startsWith(expected)&&!(type==='animation'&&mime==='image/gif')))throw new Error('Тип файла не соответствует блоку');
      const key='file'+files.size;files.set(key,filename==='cover.png'?resolve('assets',filename):resolve(dataDir,'uploads',filename));return 'attach://'+key;
    }
    if(!safeUrl(src))throw new Error('Некорректный URL медиа');return src;
  };
  const mediaCount=post.blocks.filter(b=>mediaTypes.includes(b.type)).length+post.blocks.reduce((n,b)=>n+(b.sources?.length||0),0);
  if(mediaCount>50) throw new Error('Telegram допускает до 50 медиа в сообщении');
  if(post.blocks.reduce((n,b)=>n+Array.from(plainText(b.html||'')).length+Array.from(b.label||'').length+Array.from(b.caption||'').length,0)>32768)
    throw new Error('Текст превышает лимит Telegram в 32768 символов');
  let row:any[]=[];
  const flush=()=>{ if(row.length){blocks.push(richButtonRow(row));row=[];} };
  for(const b of post.blocks){
    if(b.type==='button'){
      const label=b.label?.trim();
      if(!label) throw new Error('У кнопки нет названия');
      let button:any={text:b.emojiId?[{type:'custom_emoji',custom_emoji_id:b.emojiId,alternative_text:'🙂'},label]:label};
      if(b.style&&!(b.style==='link'&&!['screen','ephemeral'].includes(b.action||'')))button.style=b.style;
      if(b.action==='url' && safeUrl(b.url)) button.url=b.url;
      else if(b.action==='copy'&&b.copyText)button.copy_text={text:b.copyText};
      else if(b.action==='disabled')button.disabled={};
      else if(b.action==='ephemeral'||b.action==='screen'){
        const m=db.prepare('SELECT data,targetId FROM CallbackMappings WHERE buttonId=?').get(b.id) as any;
        if(!m || m.targetId!==b.target) throw new Error('Кнопка не связана с эфемерным сообщением');
        button.callback_data=m.data;
      } else throw new Error('Укажите корректную ссылку для кнопки');
      row.push(button); if(row.length===8) flush(); continue;
    }
    flush();
    const extra=extraBlock(b);if(extra){blocks.push(extra);continue;}
    if(textTypes.includes(b.type) && !plainText(b.html||'')) continue;
    const text=richText(b.html||'');
    if(b.type==='heading') blocks.push({type:'heading',size:b.size||2,text});
    if(b.type==='text') blocks.push({type:'paragraph',text});
    if(b.type==='quote') blocks.push({type:'blockquote',blocks:[{type:'paragraph',text}]});
    if(b.type==='code') blocks.push({type:'pre',text:plainText(b.html||''),...(b.language?{language:b.language}:{})});
    if(b.type==='list'){
      const lines=plainText(b.html||'').split('\n').filter(Boolean);
      blocks.push({type:'list',items:listItems(lines,b)});
    }
    if(b.type==='divider') blocks.push({type:'divider'});
    if(galleryTypes.includes(b.type)){
      const gallery=(b.sources||[]).filter(Boolean).map(src=>({type:'photo',photo:{type:'photo',media:resolveMedia(src,'photo')}}));
      if(gallery.length)blocks.push({type:b.type,blocks:gallery,...(b.caption?{caption:{text:b.caption}}:{})});
    }
    if(mediaTypes.includes(b.type)){
      const type=b.type==='image'?'photo':b.type;
      const media=resolveMedia(b.src||'',type);
      blocks.push({type,[type]:{type,media,...(['photo','video','animation'].includes(type)&&b.spoiler?{has_spoiler:true}:{}),...(['photo','video','animation'].includes(type)&&b.captionAbove?{show_caption_above_media:true}:{})},...(b.caption?{caption:{text:b.caption}}:{})});
    }
  }
  flush();
  if(!blocks.length) throw new Error('Сообщение пустое');
  return {rich_message:{blocks},files,mediaRefs};
}
function rememberMedia(refs:string[],message:any){
  if(!message?.rich_message?.blocks)return;
  const ids:string[]=[];
  const walk=(blocks:any[])=>{for(const b of blocks||[]){
    if(['photo','video','audio','document','animation','voice_note'].includes(b.type)){
      const v=b[b.type];ids.push((Array.isArray(v)?v[v.length-1]:v)?.file_id||'');
    }else if(Array.isArray(b.blocks))walk(b.blocks);
  }};
  walk(message.rich_message.blocks);if(ids.length!==refs.length)return;
  const bot=(process.env.TELEGRAM_BOT_TOKEN||'').split(':')[0];
  try{refs.forEach((src,i)=>{if(src.startsWith('/media/')&&ids[i])db.prepare('INSERT OR REPLACE INTO TelegramMedia VALUES(?,?,?)').run(bot,src,ids[i]);});}catch{/* optional cache */}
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
  await prepareEmoji(c.rich_message);
  // Validate linked documents before publishing a button that could not be served.
  if(project.ephemeral) compile(project.ephemeral);
  const result=await telegram('sendRichMessage',{chat_id:channel.chatId,rich_message:c.rich_message},c.files);
  rememberMedia(c.mediaRefs,result);
  const entry={id:id(),projectId:project.id,chatId:String(result.chat.id),messageId:result.message_id,createdAt:now()};
  db.prepare('INSERT INTO PublicationHistory VALUES(?,?,?,?,?)').run(entry.id,entry.projectId,entry.chatId,entry.messageId,entry.createdAt);
  db.prepare("UPDATE Projects SET status='published' WHERE id=?").run(project.id);
  return {...entry,emojiWarning:emojiDeliveryWarning(c.rich_message,result?.rich_message)};
}
export async function syncPublication(publicationId:string){
  const entry=db.prepare('SELECT * FROM PublicationHistory WHERE id=?').get(publicationId) as any;
  if(!entry)throw new Error('Публикация не найдена');
  const p=getProject(entry.projectId);if(!p)throw new Error('Проект не найден');
  const c=compile(p.main);
  await prepareEmoji(c.rich_message);
  let warning='';
  try{const result=await telegram('editMessageText',{chat_id:entry.chatId,message_id:entry.messageId,rich_message:c.rich_message,reply_markup:{inline_keyboard:[]}},c.files);rememberMedia(c.mediaRefs,result);warning=emojiDeliveryWarning(c.rich_message,result?.rich_message);}
  catch(e){if(!(e instanceof Error)||!e.message.includes('message is not modified'))throw e;}
  db.prepare("UPDATE Projects SET status='published' WHERE id=?").run(p.id);
  return {ok:true,emojiWarning:warning};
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
  await prepareEmoji(c.rich_message,api);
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
  rememberMedia(c.mediaRefs,result);
  if(result?.ephemeral_message_id) db.prepare('INSERT OR REPLACE INTO ViewOrigins VALUES(?,?,?,?,?)').run(chatId,result.ephemeral_message_id,q.from.id,target.id,document);
}
export async function processUpdate(update:any) {
  if(!Number.isSafeInteger(update?.update_id)) return;
  const claim=db.prepare("INSERT OR IGNORE INTO Updates VALUES(?,'processing',?)").run(update.update_id,now());
  if(!claim.changes) return;
  try {
    if(update.callback_query) await handleCallback(update.callback_query);
    const m=update.message;
    if(m?.chat?.type==='private'){
      const ids=[...new Set<string>((m.entities||m.caption_entities||[]).filter((x:any)=>x.type==='custom_emoji').map((x:any)=>String(x.custom_emoji_id)).filter((x:string)=>/^\d{1,20}$/.test(x)))];
      if(ids.length)await telegram('sendMessage',{chat_id:m.chat.id,text:'ID премиум-эмодзи:\n'+ids.join('\n')});
    }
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
      const updates=await telegram('getUpdates',{offset,timeout:25,allowed_updates:['callback_query','message']});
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
