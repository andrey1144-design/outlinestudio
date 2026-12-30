type Preview={id:string;url:string;animated:boolean};
const cache=new Map<string,Preview>();
const pending=new Map<string,{promise:Promise<Preview|null>;resolve:(v:Preview|null)=>void}>();
const queue:string[]=[];
let scheduled=false;
export function emojiPreview(id:string,initData:()=>string):Promise<Preview|null>{
  const saved=cache.get(id);if(saved)return Promise.resolve(saved);
  const existing=pending.get(id);if(existing)return existing.promise;
  let resolve!:(v:Preview|null)=>void;
  const promise=new Promise<Preview|null>(r=>{resolve=r;});
  pending.set(id,{promise,resolve});queue.push(id);
  if(!scheduled){scheduled=true;setTimeout(()=>void flush(initData),0);}
  return promise;
}
async function flush(initData:()=>string){
  scheduled=false;
  const ids=queue.splice(0);
  const batches:string[][]=[];
  for(let i=0;i<ids.length;i+=32)batches.push(ids.slice(i,i+32));
  async function worker(){
    while(batches.length){
      const batch=batches.shift()!;
      let items:Preview[]=[];
      try{
        const data=initData();
        const res=await fetch('/api/emoji-previews',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Request':'1',...(data?{'X-Telegram-Init-Data':data}:{})},body:JSON.stringify({ids:batch})});
        if(res.ok)items=(await res.json() as {items:Preview[]}).items||[];
      }catch{/* fall back to individual assets */}
      const found=new Map(items.map(item=>[item.id,item]));
      for(const id of batch){
        const item=found.get(id)||null;
        if(item){cache.set(id,item);if(cache.size>500)cache.delete(cache.keys().next().value!);}
        pending.get(id)?.resolve(item);pending.delete(id);
      }
    }
  }
  await Promise.all([worker(),worker()]);
}
