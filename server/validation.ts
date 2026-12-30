import { parseDocument } from 'htmlparser2';
import { blockTypes, type Project, type Block, type Post } from '../shared/model.js';
import { db } from './db.js';
export function safeUrl(s: unknown): s is string {
  if (typeof s !== 'string' || s.length > 2048) return false;
  try { const u=new URL(s); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; }
}
const tags: Record<string,string> = { b:'bold',strong:'bold',i:'italic',em:'italic',u:'underline',s:'strikethrough',strike:'strikethrough',del:'strikethrough',code:'code' };
export function richText(html: string): any {
  const walk=(n:any,depth=0):any => {
    if(depth>16) throw new Error('Слишком глубокое форматирование');
    if(n.type==='text') return n.data;
    if(n.name==='br') return '\n';
    if(['script','style','iframe','object'].includes(n.name)) return '';
    const children=(n.children||[]).map((child:any)=>walk(child,depth+1));
    const content=children.length===1 ? children[0] : children;
    if(tags[n.name]) return {type:tags[n.name],text:content};
    if(n.name==='a' && safeUrl(n.attribs?.href)) return {type:'url',text:content,url:n.attribs.href};
    if(['div','p'].includes(n.name)) return [...children,'\n'];
    return content;
  };
  const nodes=parseDocument(html).children.map(n=>walk(n));
  return nodes.length===1 ? nodes[0] : nodes;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function str(v:unknown, max:number, field:string):string {
  if(typeof v!=='string' || v.length>max) throw new Error('Некорректное поле '+field);
  return v;
}
export function validateContent(input:any, original:Project):Project {
  const name=str(input.name,120,'название').trim();
  if(!name) throw new Error('Введите название проекта');
  const seen=new Set<string>();
  const parsePost=(v:any, expectedId?:string):Post => {
    if(!v || !uuid.test(v.id) || (expectedId && v.id!==expectedId)) throw new Error('Некорректный документ');
    if(!Array.isArray(v.blocks) || v.blocks.length>100) throw new Error('Слишком много блоков');
    const blocks:Block[]=v.blocks.map((b:any)=>{
      if(!b || !uuid.test(b.id) || seen.has(b.id) || !blockTypes.includes(b.type)) throw new Error('Некорректный блок');
      seen.add(b.id);
      const owner=db.prepare('SELECT projectId FROM Buttons WHERE id=?').get(b.id) as any;
      if(owner && owner.projectId!==original.id) throw new Error('Блок принадлежит другому проекту');
      const clean:Block={id:b.id,type:b.type};
      if(['heading','text','quote','list','code'].includes(b.type)) clean.html=str(b.html??'',30000,'текст');
      if(['image','video','audio'].includes(b.type)){
        const src=str(b.src??'',2048,'медиа');
        if(src && src!=='/media/cover.png' && !/^\/media\/[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm)$/i.test(src) && !safeUrl(src)) throw new Error('Некорректный адрес медиа');
        if(src.startsWith('/media/') && src!=='/media/cover.png' && !db.prepare('SELECT id FROM Media WHERE filename=?').get(src.slice(7))) throw new Error('Файл не найден');
        clean.src=src; clean.caption=str(b.caption??'',500,'подпись');
      }
      if(b.type==='button'){
        clean.label=str(b.label??'',64,'кнопка');
        if(!['url','ephemeral','screen'].includes(b.action)) throw new Error('Некорректный тип кнопки');
        clean.action=b.action;
        if(b.action==='url') {
          clean.url=str(b.url??'',2048,'ссылка');
          if(clean.url && !safeUrl(clean.url)) throw new Error('Ссылка должна начинаться с http:// или https://');
        } else {
          clean.target=str(b.target??'',36,'цель');
          if(b.action==='ephemeral' && clean.target && clean.target!==input.ephemeral?.id) throw new Error('Эфемерный документ не найден');
          if(b.action==='screen' && clean.target && (clean.target===original.id || !db.prepare('SELECT id FROM Projects WHERE id=?').get(clean.target))) throw new Error('Экран не найден');
          clean.replace=!!b.replace;
        }
      }
      return clean;
    });
    return {id:v.id,blocks};
  };
  const main=parsePost(input.main,original.main.id);
  const ephemeral=input.ephemeral ? parsePost(input.ephemeral) : null;
  if(ephemeral && ephemeral.id===main.id) throw new Error('Документы должны иметь разные идентификаторы');
  if(ephemeral) {
    const owner=db.prepare('SELECT projectId FROM EphemeralPosts WHERE id=?').get(ephemeral.id) as any;
    if(owner && owner.projectId!==original.id) throw new Error('Документ принадлежит другому проекту');
  }
  return {...original,name,main,ephemeral,updatedAt:new Date().toISOString()};
}
