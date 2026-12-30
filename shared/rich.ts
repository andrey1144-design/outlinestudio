import { parseDocument } from 'htmlparser2';
export function safeUrl(s:unknown):s is string {
  if(typeof s!=='string'||s.length>2048)return false;
  try {const u=new URL(s);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}
}
const tags:Record<string,string>={b:'bold',strong:'bold',i:'italic',em:'italic',u:'underline',s:'strikethrough',strike:'strikethrough',del:'strikethrough',code:'code'};
export function richText(html:string):any {
  const walk=(n:any,depth=0):any=>{
    if(depth>16)throw new Error('Слишком глубокое форматирование');
    if(n.type==='text')return n.data;
    if(n.name==='br')return '\n';
    if(['script','style','iframe','object'].includes(n.name))return '';
    const children=(n.children||[]).map((child:any)=>walk(child,depth+1));
    const content=children.length===1?children[0]:children;
    if(tags[n.name])return {type:tags[n.name],text:content};
    if(n.name==='a'&&safeUrl(n.attribs?.href))return {type:'url',text:content,url:n.attribs.href};
    if(['div','p'].includes(n.name))return [...children,'\n'];
    return content;
  };
  const nodes=parseDocument(html).children.map(n=>walk(n));
  return nodes.length===1?nodes[0]:nodes;
}
export function plainText(html:string):string {
  const walk=(n:any):string=>n.type==='text'?n.data:n.name==='br'?'\n':(n.children||[]).map(walk).join('')+(['p','div','li'].includes(n.name)?'\n':'');
  return parseDocument(html).children.map(walk).join('').trim();
}
