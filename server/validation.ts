import { textTypes, mediaTypes, extraFields } from '../shared/blocks.js';
export { richText } from '../shared/rich.js';
import { safeUrl } from '../shared/rich.js';
import { blockTypes, type Project, type Block, type Post } from '../shared/model.js';
import { db } from './db.js';
export { safeUrl } from '../shared/rich.js';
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
      if(textTypes.includes(b.type)) clean.html=str(b.html??'',30000,'текст');
      extraFields(b,clean);
      if(mediaTypes.includes(b.type)){
        const src=str(b.src??'',2048,'медиа');
        if(src && src!=='/media/cover.png' && !/^\/media\/[0-9a-f-]{36}\.(png|jpg|webp|mp4|mp3|m4a|ogg|webm|pdf|gif)$/i.test(src) && !safeUrl(src)) throw new Error('Некорректный адрес медиа');
        if(src.startsWith('/media/') && src!=='/media/cover.png' && !db.prepare('SELECT id FROM Media WHERE filename=?').get(src.slice(7))) throw new Error('Файл не найден');
        clean.src=src; clean.caption=str(b.caption??'',500,'подпись');
      }
      if(b.type==='button'){
        clean.label=str(b.label??'',64,'кнопка');
        if(!['url','ephemeral','screen','copy','disabled'].includes(b.action)) throw new Error('Некорректный тип кнопки');
        clean.action=b.action;
        if(['danger','success','primary','link'].includes(b.style))clean.style=b.style;
        if(/^\d{1,20}$/.test(b.emojiId||''))clean.emojiId=b.emojiId;
        if(b.action==='copy')clean.copyText=str(b.copyText??'',256,'текст копирования');
        else if(b.action==='disabled'){}
        else if(b.action==='url') {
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
  return {...original,name,main,ephemeral,autoSync:input.autoSync!==false,browserLinks:input.browserLinks===true,updatedAt:new Date().toISOString()};
}
