// A fresh callback value makes each navigation keyboard distinct. The stable
// prefix still identifies the saved button and is validated on the server.
export function navigationData(buttonId:string):string {
  return 'rp:'+buttonId.replaceAll('-','')+':'+crypto.randomUUID().slice(0,8);
}
export function navigationKey(data:unknown):string|null {
  if(typeof data!=='string')return null;
  const match=data.match(/^(rp:[0-9a-f]{32})(?::[0-9a-f]{8})?$/);
  return match?.[1]||null;
}
