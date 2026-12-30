import React, { useRef, useState } from 'react';
import { Plus, X, LayoutGrid, Columns2, ChevronLeft, ChevronRight, Upload, Link2 } from 'lucide-react';
import type { Block } from '../shared/model.js';

export function GalleryEditor({block,onChange,onUpload,renderImage}:{block:Block;onChange:(patch:Partial<Block>)=>void;onUpload:(files:File[])=>Promise<void>;renderImage:(src:string)=>React.ReactNode}){
  const [adding,setAdding]=useState(false);
  const [url,setUrl]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const sources=(block.sources||[]).filter(Boolean);
  const update=(next:string[])=>onChange({sources:next.slice(0,10)});
  function move(i:number,dir:number){
    const next=[...sources],j=i+dir;if(j<0||j>=next.length)return;
    [next[i],next[j]]=[next[j],next[i]];update(next);
  }
  function addUrl(){
    try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw Error();
      update([...sources,parsed.href]);setUrl('');setAdding(false);setError('');
    }catch{setError('Введите ссылку http или https');}
  }
  return <div className="gallery-editor">
    <div className={'gallery-grid '+(block.type==='slideshow'?'gallery-slides':'')}>
      {sources.map((src,i)=><div className="gallery-tile" key={src+'-'+i}>
        {renderImage(src)}
        <button className="gallery-remove" title="Удалить изображение" onClick={()=>update(sources.filter((_,j)=>i!==j))}><X size={15}/></button>
        <div className="gallery-move"><button disabled={!i} title="Переместить влево" onClick={()=>move(i,-1)}><ChevronLeft size={15}/></button><button disabled={i===sources.length-1} title="Переместить вправо" onClick={()=>move(i,1)}><ChevronRight size={15}/></button></div>
      </div>)}
      {!sources.length&&<button className="gallery-empty" onClick={()=>setAdding(true)}><Plus size={20}/> Добавить изображение</button>}
    </div>
    <div className="gallery-tools">
      <button title="Добавить изображение" disabled={sources.length>=10} onClick={()=>setAdding(v=>!v)}><Plus size={17}/></button>
      <button title="Коллаж" className={block.type==='collage'?'active':''} onClick={()=>onChange({type:'collage'})}><LayoutGrid size={17}/></button>
      <button title="Слайд-шоу" className={block.type==='slideshow'?'active':''} onClick={()=>onChange({type:'slideshow'})}><Columns2 size={17}/></button>
    </div>
    {adding&&<div className="gallery-add">
      <button className="secondary small" disabled={busy} onClick={()=>picker.current?.click()}><Upload size={15}/> Загрузить</button>
      <input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={async e=>{
        const files=Array.from(e.target.files||[]).slice(0,10-sources.length);e.target.value='';if(!files.length)return;
        setBusy(true);try{await onUpload(files);setAdding(false);}finally{setBusy(false);}
      }}/>
      <div className="gallery-url"><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="URL изображения" inputMode="url" autoCapitalize="none" autoCorrect="off" onKeyDown={e=>{if(e.key==='Enter')addUrl();}}/><button title="Добавить ссылку" disabled={!url.trim()} onClick={addUrl}><Link2 size={17}/></button></div>
      {error&&<small role="alert">{error}</small>}
    </div>}
    <input placeholder="Подпись ко всему блоку" value={block.caption||''} onChange={e=>onChange({caption:e.target.value})}/>
  </div>;
}
