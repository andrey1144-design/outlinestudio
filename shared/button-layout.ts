// Inline rich text buttons stay in the message body, in document order.
export function richButtonRow(buttons:Record<string,unknown>[]) {
  const text:unknown[]=[];
  for(const button of buttons){
    if(text.length)text.push(' ');
    text.push({type:'button',button});
  }
  return {type:'paragraph',text};
}
