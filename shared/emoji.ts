type EmojiNode={type:'custom_emoji';custom_emoji_id:string;alternative_text:string};
export function emojiNodes(value:unknown):EmojiNode[]{
  const found:EmojiNode[]=[];
  const visit=(v:unknown)=>{
    if(!v||typeof v!=='object')return;
    if(Array.isArray(v)){v.forEach(visit);return;}
    const obj=v as Record<string,unknown>;
    if(obj.type==='custom_emoji'&&typeof obj.custom_emoji_id==='string'){
      found.push(obj as EmojiNode);return;
    }
    Object.values(obj).forEach(visit);
  };
  visit(value);return found;
}
export function applyEmojiAlternatives(value:unknown,alternatives:Map<string,string>){
  for(const node of emojiNodes(value)){
    const alt=alternatives.get(node.custom_emoji_id);
    if(!alt)throw new Error('Премиум-эмодзи не найдено в Telegram: '+node.custom_emoji_id);
    node.alternative_text=alt;
  }
}
export function emojiDeliveryWarning(sent:unknown,received:unknown):string{
  const expected=emojiNodes(sent);
  if(!expected.length)return '';
  const counts=new Map<string,number>();
  for(const n of emojiNodes(received))counts.set(n.custom_emoji_id,(counts.get(n.custom_emoji_id)||0)+1);
  const missing=expected.filter(n=>{const count=counts.get(n.custom_emoji_id)||0;if(count)counts.set(n.custom_emoji_id,count-1);return !count;}).length;
  return missing?'Telegram не подтвердил '+missing+' из '+expected.length+' премиум-эмодзи. Для публикации в канале проверьте доступ бота к премиум-эмодзи через Fragment.':'';
}
