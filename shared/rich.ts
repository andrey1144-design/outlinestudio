import { parseDocument } from 'htmlparser2';
export function safeUrl(s:unknown):s is string {
  if(typeof s!=='string'||s.length>2048)return false;
  try {const u=new URL(s);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}
}
const tags:Record<string,string>={b:'bold',strong:'bold',i:'italic',em:'italic',u:'underline',s:'strikethrough',strike:'strikethrough',del:'strikethrough',code:'code',tgspoiler:'spoiler',mark:'marked',sub:'subscript',sup:'superscript',spoiler:'spoiler'};
export function richText(html:string):any {
  const walk=(n:any,depth=0):any=>{
    if(depth>16)throw new Error('Слишком глубокое форматирование');
    if(n.type==='text')return n.data;
    if(n.name==='br')return '\n';
    if(['script','style','iframe','object'].includes(n.name))return '';
    if(n.name==='span'&&/^\d{1,20}$/.test(n.attribs?.['data-emoji-id']||'')){
      const alternative=(n.children||[]).map((c:any)=>c.type==='text'?c.data:'').join('').slice(0,32)||'🙂';
      return {type:'custom_emoji',custom_emoji_id:n.attribs['data-emoji-id'],alternative_text:alternative};
    }
    if(n.name==='span'&&n.attribs?.['data-spoiler']!==undefined)n.name='spoiler';
    const children=(n.children||[]).map((child:any)=>walk(child,depth+1));
    const content=children.length===1?children[0]:children;
    const kind=n.attribs?.['data-rich-type'],value=n.attribs?.['data-rich-value']||'';
    if(n.name==='span'&&kind==='date_time'&&/^\d{1,12}$/.test(value)){
      const format=n.attribs?.['data-rich-format']||'wDt';
      return {type:kind,text:content,unix_time:Number(value),date_time_format:/^(?:r|w?[dD]?[tT]?)$/.test(format)?format:'wDt'};
    }
    if(n.name==='span'&&kind==='mathematical_expression'&&value)return {type:kind,expression:value};
    if(n.name==='span'&&kind==='text_mention'&&/^\d{1,15}$/.test(value))
      return {type:kind,text:content,user:{id:Number(value),is_bot:false,first_name:typeof content==='string'?content.slice(0,64):'User'}};
    if(n.name==='span'&&kind==='button_url'&&safeUrl(value))
      return {type:'button',button:{text:content,url:value}};
    const identifiers:Record<string,string>={email_address:'email_address',phone_number:'phone_number',bank_card_number:'bank_card_number',ton_address:'address',mention:'username',hashtag:'hashtag',cashtag:'cashtag',bot_command:'bot_command'};
    if(n.name==='span'&&identifiers[kind]&&value.length<=256)return {type:kind,text:content,[identifiers[kind]]:value};
    if(n.name==='span'&&['anchor_link','reference','reference_link'].includes(kind)&&/^[\w-]{0,100}$/.test(value))
      return {type:kind,text:content,[kind==='anchor_link'?'anchor_name':kind==='reference'?'name':'reference_name']:value};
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
