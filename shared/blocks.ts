import type { Block } from './model.js';
import { galleryTypes, mediaTypes } from './model.js';
export { textTypes, mediaTypes, galleryTypes } from './model.js';
import { richText, safeUrl } from './rich.js';

export function extraFields(b:any, clean:Block):void {
  const str=(v:any,max:number)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max)throw Error('Некорректное поле блока');return v;};
  if(b.type==='heading')clean.size=Math.max(1,Math.min(6,Math.round(Number(b.size)||2)));
  if(b.type==='list'){clean.ordered=!!b.ordered;clean.checklist=!!b.checklist;}
  if(b.type==='code')clean.language=str(b.language,64);
  if(b.type==='details')clean.open=!!b.open;
  if(mediaTypes.includes(b.type)){clean.spoiler=!!b.spoiler;clean.captionAbove=!!b.captionAbove;}
  if(['details','pullquote','expandable_quote'].includes(b.type))clean.title=str(b.title,500);
  if(b.type==='math'||b.type==='anchor')clean.title=str(b.title,1000);
  if(b.type==='table'){
    clean.striped=!!b.striped;clean.compact=!!b.compact;
    if(b.rows!=null&&(!Array.isArray(b.rows)||b.rows.length>20))throw Error('Слишком много строк');
    clean.rows=(b.rows||[]).map((row:any)=>{if(!Array.isArray(row)||row.length>12)throw Error('Слишком много столбцов');return row.map((cell:any)=>str(cell,1000));});
  }
  if(galleryTypes.includes(b.type)){
    if(b.sources!=null&&(!Array.isArray(b.sources)||b.sources.length>10))throw Error('Слишком много изображений');
    clean.sources=(b.sources||[]).map((v:any)=>{const s=str(v,2048);if(s&&!/^\/media\/(?:cover\.png|[0-9a-f-]{36}\.(?:png|jpg|webp))$/i.test(s)&&!safeUrl(s))throw Error('Некорректное изображение');return s;});
    clean.caption=str(b.caption,500);
  }
  if(b.type==='map'){
    for(const [key,min,max] of [['latitude',-90,90],['longitude',-180,180],['zoom',0,24]] as const){
      if(b[key]!=null && (!Number.isFinite(b[key])||b[key]<min||b[key]>max))throw Error('Некорректные координаты');
      clean[key]=b[key]??(key==='zoom'?14:0);
    }
    clean.caption=str(b.caption,500);
  }
}

export function extraBlock(b:Block):any|undefined {
  const text=richText(b.html||'');
  if(b.type==='footer')return {type:'footer',text};
  if(b.type==='pullquote')return {type:'pullquote',text,...(b.title?{credit:b.title}:{})};
  if(b.type==='expandable_quote')return {type:'expandable_blockquote',blocks:[{type:'paragraph',text}],...(b.title?{credit:b.title}:{})};
  if(b.type==='details')return {type:'details',summary:b.title||'Подробнее',blocks:[{type:'paragraph',text}],...(b.open?{is_open:true}:{})};
  if(b.type==='math'&&b.title)return {type:'mathematical_expression',expression:b.title};
  if(b.type==='anchor'&&b.title)return {type:'anchor',name:b.title};
  if(b.type==='table'&&b.rows?.length)return {type:'table',is_bordered:true,...(b.striped?{is_striped:true}:{}),...(b.compact?{is_compact:true}:{}),cells:b.rows.map((r,i)=>r.map(t=>({text:t,...(i===0?{is_header:true}:{})})))};
  if(b.type==='map')return {type:'map',location:{latitude:b.latitude||0,longitude:b.longitude||0},zoom:b.zoom??14,width:600,height:400,...(b.caption?{caption:{text:b.caption}}:{})};
  return undefined;
}
export function listItems(lines:string[],b:Block){
  return lines.map((line,i)=>{
    const checked=/^\[[xX ]\]\s*/.test(line),isChecked=/^\[[xX]\]/.test(line);
    const text=b.checklist?line.replace(/^\[[xX ]\]\s*/,''):line;
    return {...(b.checklist||checked?{has_checkbox:true,...(isChecked?{is_checked:true}:{})}:b.ordered?{value:i+1,type:'1'}:{}),blocks:[{type:'paragraph',text}]};
  });
}
