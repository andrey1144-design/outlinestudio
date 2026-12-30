import React, { useMemo, useState } from 'react';
import { Clock, Search, Sparkles, X } from 'lucide-react';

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

export function EmojiKeyboard({onInsert,onClose,premiumIds,renderPremium}:{onInsert:(emoji:string,id?:string)=>void;onClose:()=>void;premiumIds:string[];renderPremium:(id:string)=>React.ReactNode}){
  const [tab,setTab]=useState('Лица');
  const [search,setSearch]=useState('');
  const [id,setId]=useState('');
  const [recent,setRecent]=useState(()=>readList('studio-emoji-recent'));
  const [saved,setSaved]=useState(()=>readList('studio-emoji-premium'));
  const ids=[...new Set([...saved,...premiumIds])].filter(x=>/^\d{1,20}$/.test(x));
  const list=useMemo(()=>{
    const all=[...new Set(groups.flatMap(g=>g.items))];
    if(search.trim())return all.filter(x=>x.includes(search.trim())||(keywords[x]||'').includes(search.trim().toLowerCase()));
    return tab==='Недавние'?recent:groups.find(g=>g.name===tab)?.items||[];
  },[tab,search,recent]);
  function choose(emoji:string,custom?:string){
    if(!custom){const next=[emoji,...recent.filter(x=>x!==emoji)];setRecent(next);saveList('studio-emoji-recent',next);}
    else {const next=[custom,...ids.filter(x=>x!==custom)];setSaved(next);saveList('studio-emoji-premium',next);}
    onInsert(emoji,custom);
  }
  return <section className="emoji-keyboard" aria-label="Клавиатура эмодзи" onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault();}}>
    <div className="emoji-keyboard-head"><strong>Эмодзи</strong><button className="icon-btn" onClick={onClose} aria-label="Закрыть клавиатуру"><X size={18}/></button></div>
    <div className="emoji-search"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);if(e.target.value)setTab('Поиск');}} placeholder="Поиск эмодзи"/></div>
    <div className="emoji-tabs">
      {['Недавние',...groups.map(g=>g.name),'Премиум'].map(t=><button key={t} className={tab===t&&!search?'active':''} onClick={()=>{setTab(t);setSearch('');}}>{t==='Недавние'?<Clock size={15}/>:t==='Премиум'?<><Sparkles size={14}/> Премиум</>:t}</button>)}
    </div>
    {tab==='Премиум'&&!search?<><div className="emoji-grid">{ids.map(x=><button key={x} title={'Премиум '+x} onClick={()=>choose('🙂',x)}>{renderPremium(x)}</button>)}</div>
      <div className="premium-add"><input inputMode="numeric" value={id} onChange={e=>setId(e.target.value.replace(/\D/g,'').slice(0,20))} placeholder="ID премиум-эмодзи"/><button className="primary" disabled={!id} onClick={()=>{choose('🙂',id);setId('');}}>Вставить</button></div>
      <small>Перешлите эмодзи боту, чтобы получить его ID.</small></>:<div className="emoji-grid">{list.map((x,i)=><button key={x+i} onClick={()=>choose(x)} aria-label={keywords[x]||x}>{x}</button>)}{!list.length&&<small>Пока ничего не найдено</small>}</div>}
  </section>;
}
