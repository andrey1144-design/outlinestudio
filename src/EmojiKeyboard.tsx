import React, { useMemo, useState } from 'react';
import { Clock, Search, Sparkles, X, Plus, Smile, Hand, Shapes, Leaf, Apple, ExternalLink } from 'lucide-react';

const groups=[
  {name:'Лица',items:'😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😍 🥰 😘 😗 😋 😛 😜 🤪 😎 🤩 🥳 🥹 🥲 😏 😒 😔 😢 😭 😤 😠 😱 😳 🥺 😴 🤔 🤨 🫠 🫡 🤗 🤭 🤫 🤐 🫥 😬 🙄 😶 🥱'.split(' ')},
  {name:'Жесты',items:'👍 👎 👏 🙌 👐 🤝 🙏 👌 ✌️ 🤞 🫰 🤟 🤘 👋 ✋ 🖐️ 👆 👇 👉 👈 ☝️ 💪 🫶 ✍️ 🤌 👀 🧠 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 💖 💗 💓 💞 💕 💘 💝 ❤️‍🔥 ❤️‍🩹'.split(' ')},
  {name:'Символы',items:'✨ ⭐ 🌟 💫 🔥 💥 ⚡ 🌈 ☀️ 🌙 ☁️ ❄️ ☔ 🎉 🎊 🎈 🎁 🏆 🥇 🎯 🎨 🎵 🎶 ✅ ☑️ ✔️ ❌ ❗ ❓ 💡 📌 📍 🔔 🔥 💎 🚀 💻 📱 📷 📚 📝 🔗 🔒 🔑 🕒 ♻️'.split(' ')},
  {name:'Природа',items:'🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐸 🐵 🐥 🦄 🐝 🦋 🐢 🐬 🐳 🐠 🌸 🌷 🌹 🌻 🌼 🌺 🌱 🌿 🍀 🌳 🌵 🍄 🍁 🍂 🌍 🪐 🌊'.split(' ')},
  {name:'Еда',items:'🍎 🍓 🍒 🍑 🍋 🍉 🍇 🥝 🍕 🍔 🍟 🌮 🍣 🍜 🍩 🍪 🎂 🧁 🍫 🍿 ☕ 🫖 🥤 🧋 🍞 🥐 🧀 🥑 🍳'.split(' ')}
];
const keywords:Record<string,string>={'😂':'смех смешно laugh','❤️':'сердце любовь love heart','🔥':'огонь fire','👍':'лайк палец like','✨':'звезды блеск sparkle','🎉':'праздник party','😊':'улыбка smile','🚀':'ракета rocket','✅':'галочка check','🥳':'праздник party','😭':'плач слезы cry','😍':'любовь eyes','🤔':'думаю think'};
function readList(key:string):string[]{try{return JSON.parse(localStorage.getItem(key)||'[]').filter((x:unknown)=>typeof x==='string').slice(0,40);}catch{return [];}}
function saveList(key:string,list:string[]){try{localStorage.setItem(key,JSON.stringify([...new Set(list)].slice(0,40)));}catch{/* storage unavailable */}}

export type EmojiChoice={emoji:string;id?:string};
type Pack={name:string;title:string;items:{id:string;emoji:string}[]};
function readPacks():Pack[]{try{return JSON.parse(localStorage.getItem('studio-emoji-packs')||'[]').filter((p:Pack)=>typeof p.name==='string'&&Array.isArray(p.items)).slice(0,12);}catch{return [];}}
export function EmojiKeyboard({onInsert,onInsertArt,onClose,premiumIds,renderPremium,importPack}:{onInsert:(emoji:string,id?:string)=>void;onInsertArt:(rows:(EmojiChoice|null)[][])=>void;onClose:()=>void;premiumIds:string[];renderPremium:(id:string,alt?:string)=>React.ReactNode;importPack:(link:string)=>Promise<Pack>}){
  const [tab,setTab]=useState('Лица');
  const [search,setSearch]=useState('');
  const [id,setId]=useState('');
  const [recent,setRecent]=useState(()=>readList('studio-emoji-recent'));
  const [saved,setSaved]=useState(()=>readList('studio-emoji-premium'));
  const [packs,setPacks]=useState(readPacks);
  const [importOpen,setImportOpen]=useState(false);
  const [link,setLink]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [art,setArt]=useState(false);
  const [brush,setBrush]=useState<EmojiChoice>({emoji:'🙂'});
  const [cells,setCells]=useState<(EmojiChoice|null)[]>(()=>Array(40).fill(null));
  const allPremium=[...new Map([...[...saved,...premiumIds].map(id=>({id,emoji:'🙂'})),...packs.flatMap(p=>p.items)].map(x=>[x.id,x])).values()].filter(x=>/^\d{1,20}$/.test(x.id));
  const packItems=packs.find(p=>p.name===tab)?.items;
  const ids=[...new Set([...saved,...premiumIds])].filter(x=>/^\d{1,20}$/.test(x));
  const list=useMemo(()=>{
    const all=[...new Set(groups.flatMap(g=>g.items))];
    if(search.trim())return all.filter(x=>x.includes(search.trim())||(keywords[x]||'').includes(search.trim().toLowerCase()));
    return tab==='Недавние'?recent:groups.find(g=>g.name===tab)?.items||[];
  },[tab,search,recent]);
  function choose(emoji:string,custom?:string){
    if(art){setBrush({emoji,id:custom});return;}
    if(!custom){const next=[emoji,...recent.filter(x=>x!==emoji)];setRecent(next);saveList('studio-emoji-recent',next);}
    else {const next=[custom,...ids.filter(x=>x!==custom)];setSaved(next);saveList('studio-emoji-premium',next);}
    onInsert(emoji,custom);
  }
  async function doImport(){
    setLoading(true);setError('');
    try{
      const pack=await importPack(link);
      if(!pack.items.length)throw Error('В наборе нет эмодзи');
      const next=[pack,...packs.filter(p=>p.name!==pack.name)].slice(0,12);
      setPacks(next);try{localStorage.setItem('studio-emoji-packs',JSON.stringify(next));}catch{/* storage unavailable */}
      setTab(pack.name);setSearch('');setLink('');setImportOpen(false);
    }catch(e){setError((e as Error).message);}finally{setLoading(false);}
  }
  const visiblePremium=packItems||allPremium;
  const tabIcons:Record<string,React.ElementType>={'Лица':Smile,'Жесты':Hand,'Символы':Shapes,'Природа':Leaf,'Еда':Apple};
  return <section className="emoji-keyboard" aria-label="Клавиатура эмодзи" onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault();}}>
    <div className="emoji-keyboard-head"><strong>Эмодзи</strong><button className="icon-btn" onClick={onClose} aria-label="Закрыть клавиатуру"><X size={18}/></button></div>
    <div className="emoji-search"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);if(e.target.value)setTab('Поиск');}} placeholder="Поиск эмодзи"/></div>
    <div className="emoji-tabs">
      {['Недавние',...groups.map(g=>g.name),'Премиум',...packs.map(p=>p.name)].map(t=>{const Icon=tabIcons[t];return <button key={t} title={packs.find(p=>p.name===t)?.title||t} aria-label={t} className={tab===t&&!search?'active':''} onClick={()=>{setTab(t);setSearch('');setImportOpen(false);}}>{t==='Недавние'?<Clock size={17}/>:t==='Премиум'?<Sparkles size={17}/>:Icon?<Icon size={17}/>:<span>✦</span>}</button>;})}
      <button title="Добавить набор" aria-label="Добавить набор" className={importOpen?'active':''} onClick={()=>setImportOpen(v=>!v)}><Plus size={18}/></button>
    </div>
    {importOpen&&<div className="emoji-import"><a href="https://t.me/addemoji/AIActions" target="_blank" rel="noreferrer"><ExternalLink size={15}/> Пример набора в Telegram</a>
      <label className="check-label"><input type="checkbox" checked={art} onChange={e=>setArt(e.target.checked)}/> Эмодзи-арт</label>
      <div className="premium-add"><input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={link} onChange={e=>setLink(e.target.value)} placeholder="t.me/addemoji/…"/><button className="secondary" disabled={!link.trim()||loading} onClick={()=>void doImport()}>{loading?'…':'Импорт'}</button></div>
      {error&&<small role="alert">{error}</small>}</div>}
    {art&&<div className="emoji-art"><small>Выберите эмодзи и нажимайте на клетки</small><div className="art-grid">{cells.map((c,i)=><button key={i} onClick={()=>setCells(old=>old.map((v,j)=>j===i?brush:v))}>{c?.id?renderPremium(c.id,c.emoji):c?.emoji||'·'}</button>)}</div><div className="premium-add"><button className="secondary" onClick={()=>setCells(Array(40).fill(null))}>Очистить</button><button className="primary" onClick={()=>{onInsertArt(Array.from({length:5},(_,i)=>cells.slice(i*8,i*8+8)));setArt(false);}}>Вставить арт</button></div></div>}
    {(tab==='Премиум'||packItems)&&!search?<><div className="emoji-grid">{visiblePremium.map(x=><button key={x.id} title={'Премиум '+x.id} onClick={()=>choose(x.emoji,x.id)}>{renderPremium(x.id,x.emoji)}</button>)}{!visiblePremium.length&&<small>Добавьте набор по ссылке через +</small>}</div>
      {tab==='Премиум'&&<><div className="premium-add"><input inputMode="numeric" value={id} onChange={e=>setId(e.target.value.replace(/\D/g,'').slice(0,20))} placeholder="ID премиум-эмодзи"/><button className="primary" disabled={!id} onClick={()=>{choose('🙂',id);setId('');}}>Вставить</button></div>
      <small>Или перешлите эмодзи боту, чтобы получить ID.</small></>}</>:<><small className="emoji-section-title">{search?'Поиск':tab==='Лица'?'Смайлы и люди':tab}</small><div className="emoji-grid">{list.map((x,i)=><button key={x+i} onClick={()=>choose(x)} aria-label={keywords[x]||x}>{x}</button>)}{!list.length&&<small>Пока ничего не найдено</small>}</div></>}
  </section>;
}
