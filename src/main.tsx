import React, { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Layers3, LayoutGrid, PenLine, History, Settings2, Plus, ChevronRight, ChevronDown, Send, Eye, FileText, LockKeyhole, Check, Cloud, CircleHelp, MoreHorizontal, GripVertical, Heading, Type, Quote, List, Code2, Minus, Image as ImageIcon, Video, AudioLines, MousePointer2, Bold, Italic, Underline, Strikethrough, Link2, ArrowUp, ArrowDown, Trash2, Upload, ExternalLink, ShieldCheck, X, Menu, AlertCircle, Smartphone, Search, Bot, ChevronLeft, MoreVertical, ArrowUpDown, Paperclip, Smile, AlignLeft, Undo2, Redo2, Table2, Sigma } from 'lucide-react';
import type { Block, BlockType, Project, Publication } from '../shared/model.js';
import { textTypes, mediaTypes, galleryTypes } from '../shared/model.js';
import { EmojiKeyboard, type EmojiChoice } from './EmojiKeyboard.js';
import { GalleryEditor } from './GalleryEditor.js';
import { emojiPreview } from './emojiPreview.js';
import './style.css';
import './composer.css';

type Page='editor'|'projects'|'history'|'settings';
type Doc='main'|'ephemeral';
type State={projects:Project[];history:Publication[];telegram:{configured:boolean;mode:string;serverSync?:boolean}};
const uid=()=>crypto.randomUUID();
const telegramApp=()=> (window as any).Telegram?.WebApp;
const initData=()=>String(telegramApp()?.initData||new URLSearchParams(location.hash.slice(1)).get('tgWebAppData')||'');
type Resource={promise:Promise<string>;url?:string;users:number};
const resources=new Map<string,Resource>();
let resourceLoads=0;
const resourceWaiters:(()=>void)[]=[];
async function fetchResource(src:string){
  if(resourceLoads>=6)await new Promise<void>(resolve=>resourceWaiters.push(resolve));
  else resourceLoads++;
  try{return await fetch(src,{headers:initData()?{'X-Telegram-Init-Data':initData()}:{}});}
  finally{const next=resourceWaiters.shift();if(next)next();else resourceLoads--;}
}
function acquireResource(src:string){
  const key=initData()+'|'+src;
  let entry=resources.get(key);
  if(!entry){
    const item:Resource={users:0,promise:Promise.resolve('')};
    item.promise=fetchResource(src).then(r=>{if(!r.ok)throw Error('Медиа недоступно');return r.blob();}).then(blob=>item.url=URL.createObjectURL(blob)).catch(e=>{resources.delete(key);throw e;});
    resources.set(key,item);entry=item;
  }
  entry.users++;
  return {promise:entry.promise,release:()=>{
    entry!.users=Math.max(0,entry!.users-1);
    if(resources.size>48)for(const [k,v] of resources){if(resources.size<=48)break;if(!v.users&&v.url){URL.revokeObjectURL(v.url);resources.delete(k);}}
  }};
}
function decorateEmoji(root:HTMLElement,shareToken?:string){
  let active=true;
  const handles:ReturnType<typeof acquireResource>[]=[];
  const cleanups:(()=>void)[]=[];
  const observer=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){observer?.unobserve(entry.target);load(entry.target as HTMLElement);}
  },{rootMargin:'150px'}):undefined;
  async function load(node:HTMLElement){
    const id=node.dataset.emojiId||'';if(!/^\d{1,20}$/.test(id))return;
    const path=shareToken?'/shared-emoji/'+shareToken+'/'+id:'/api/emoji/'+id;
    const showImage=(url:string)=>{if(active&&node.isConnected){node.style.backgroundImage='url("'+url+'")';node.classList.remove('emoji-pending','emoji-unavailable');node.classList.add('emoji-image');}};
    const preview=shareToken?null:await emojiPreview(id,initData);
    if(!active||!node.isConnected)return;
    if(preview){showImage(preview.url);if(!preview.animated)return;}
    const asset=acquireResource(path+'?animated=1');handles.push(asset);
    asset.promise.then(async assetUrl=>{
        if(!active||!node.isConnected)return;
        const blob=await (await fetch(assetUrl)).blob();
        if(!active||!node.isConnected)return;
        if(blob.type.startsWith('image/')){showImage(assetUrl);return;}
        node.classList.remove('emoji-pending');
        node.classList.add('emoji-image');
        const layer=document.createElement('span');layer.className='emoji-render';layer.contentEditable='false';layer.setAttribute('aria-hidden','true');
        if(blob.type==='video/webm'){
          const video=document.createElement('video');video.src=assetUrl;video.muted=true;video.loop=true;video.autoplay=true;video.playsInline=true;layer.append(video);node.append(layer);
          video.addEventListener('loadeddata',()=>{node.style.backgroundImage='';},{once:true});
          cleanups.push(()=>layer.remove());
        }else if(blob.type==='application/x-tgsticker'&&typeof DecompressionStream!=='undefined'){
          const data=await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json();
          const {default:player}=await import('lottie-web/build/player/lottie_light');
          if(!active||!node.isConnected)return;
          node.append(layer);
          const animation=player.loadAnimation({container:layer,renderer:'svg',loop:true,autoplay:true,animationData:data,rendererSettings:{preserveAspectRatio:'xMidYMid meet'}});
          animation.addEventListener('DOMLoaded',()=>{node.style.backgroundImage='';});
          cleanups.push(()=>{animation.destroy();layer.remove();});
        }else{
          node.classList.remove('emoji-image');
          const thumb=acquireResource(path);handles.push(thumb);showImage(await thumb.promise);
        }
    }).catch(()=>{
      if(!active)return;
      if(preview)return;
      node.classList.remove('emoji-image');
      const thumb=acquireResource(path);handles.push(thumb);
      thumb.promise.then(showImage).catch(()=>{if(active){node.classList.remove('emoji-pending');node.classList.add('emoji-unavailable');}});
    });
  }
  for(const node of root.querySelectorAll<HTMLElement>('[data-emoji-id]')){
    node.dataset.emojiAlt=node.textContent?.slice(0,32)||'🙂';node.classList.add('emoji-pending');
    if(observer)observer.observe(node);else load(node);
    cleanups.push(()=>{node.querySelector('.emoji-render')?.remove();node.style.backgroundImage='';node.classList.remove('emoji-image','emoji-unavailable','emoji-pending');delete node.dataset.emojiAlt;});
  }
  return ()=>{active=false;observer?.disconnect();cleanups.forEach(f=>f());handles.forEach(h=>h.release());};
}
function Formatted({html,className,shareToken}:{html:string;className?:string;shareToken?:string}){
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>ref.current?decorateEmoji(ref.current,shareToken):undefined,[html,shareToken]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{__html:cleanHtml(html)}}/>;
}
function EmojiIcon({id,shareToken,alt='🙂'}:{id:string;shareToken?:string;alt?:string}){
  const ref=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>ref.current?decorateEmoji(ref.current,shareToken):undefined,[id,shareToken,alt]);
  return /^\d{1,20}$/.test(id)?<span ref={ref}><span data-emoji-id={id}>{alt}</span></span>:null;
}
function PrivateMedia({src,kind='image',alt=''}:{src:string;kind?:'image'|'video'|'audio'|'document';alt?:string}){
  const [url,setUrl]=useState('');
  const [requestedSrc,setRequestedSrc]=useState('');
  const ref=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    let active=true,handle:ReturnType<typeof acquireResource>|undefined,observer:IntersectionObserver|undefined;
    setUrl('');
    if(!initData()||!src.startsWith('/media/')){setUrl(src);return;}
    if(kind!=='image'&&requestedSrc!==src)return;
    const load=()=>{if(handle)return;handle=acquireResource(src);handle.promise.then(u=>{if(active)setUrl(u);}).catch(()=>{});};
    if(kind==='image'&&'IntersectionObserver' in window&&ref.current){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){load();observer?.disconnect();}},{rootMargin:'500px'});observer.observe(ref.current);}else load();
    return ()=>{active=false;observer?.disconnect();handle?.release();};
  },[src,kind,requestedSrc]);
  const onDemand=!!initData()&&src.startsWith('/media/')&&kind!=='image'&&requestedSrc!==src;
  return <span ref={ref} className={'private-media '+(!url?'media-pending':'')}>{onDemand?<button className="secondary small" onClick={()=>setRequestedSrc(src)}>Загрузить {kind==='video'?'видео':kind==='audio'?'аудио':'документ'}</button>:!url?null:kind==='image'?<img src={url} alt={alt} loading="lazy" decoding="async"/>:kind==='document'?<a href={url} target="_blank" rel="noreferrer">📄 {alt||'Документ'}</a>:kind==='video'?<video src={url} controls preload="metadata"/>:<audio src={url} controls preload="none"/>}</span>;
}
const meta:Record<BlockType,{label:string;icon:React.ElementType}> = {
  heading:{label:'Заголовок',icon:Heading},text:{label:'Текст',icon:Type},quote:{label:'Цитата',icon:Quote},
  list:{label:'Список',icon:List},code:{label:'Код',icon:Code2},divider:{label:'Разделитель',icon:Minus},
  image:{label:'Изображение',icon:ImageIcon},video:{label:'Видео',icon:Video},audio:{label:'Аудио',icon:AudioLines},
  button:{label:'Кнопка',icon:MousePointer2},
  footer:{label:'Сноска',icon:Type},pullquote:{label:'Выделенная цитата',icon:Quote},expandable_quote:{label:'Сворачиваемая цитата',icon:Quote},
  details:{label:'Раскрывающийся блок',icon:ChevronDown},table:{label:'Таблица',icon:Layers3},math:{label:'Формула LaTeX',icon:Code2},
  anchor:{label:'Якорь',icon:Link2},map:{label:'Карта',icon:ExternalLink},collage:{label:'Коллаж',icon:ImageIcon},
  slideshow:{label:'Слайд-шоу',icon:ImageIcon},document:{label:'Документ',icon:FileText},animation:{label:'Анимация',icon:Video},voice_note:{label:'Голосовое',icon:AudioLines}
};
async function api(path:string, method='GET', body?:unknown):Promise<any>{
  const form=body instanceof FormData;
  const r=await fetch('/api'+path,{method,headers:{'X-Studio-Request':'1',...(initData()?{'X-Telegram-Init-Data':initData()}:{}),...(!form&&body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:form?body:JSON.stringify(body)});
  const json=await r.json();
  if(!r.ok) throw new Error(json.error||'Ошибка запроса');
  return json;
}
function cleanHtml(html:string):string {
  const doc=new DOMParser().parseFromString(html,'text/html');
  const allowed=new Set(['B','STRONG','I','EM','U','S','STRIKE','DEL','CODE','BR','A','DIV','P','SPAN','MARK','SUB','SUP']);
  const visit=(node:Element)=>{
    for(const child of [...node.children]){
      const customId=child.getAttribute('data-emoji-id');
      if(customId&&/^\d{1,20}$/.test(customId)){
        const copy=child.getAttribute('data-emoji-alt')||child.textContent?.slice(0,32)||'🙂';
        const span=doc.createElement('span');span.dataset.emojiId=customId;span.contentEditable='false';span.textContent=copy;
        child.replaceWith(span);continue;
      }
      visit(child);
      if(!allowed.has(child.tagName)){child.replaceWith(...child.childNodes);continue;}
      const href=child.getAttribute('href');
      const emoji=child.getAttribute('data-emoji-id'),spoiler=child.hasAttribute('data-spoiler');
      const kind=child.getAttribute('data-rich-type'),value=child.getAttribute('data-rich-value')||'',format=child.getAttribute('data-rich-format')||'';
      for(const attr of [...child.attributes]) child.removeAttribute(attr.name);
      if(child.tagName==='A' && href && /^https?:\/\//i.test(href)) child.setAttribute('href',href);
      if(child.tagName==='SPAN'&&emoji&&/^\d{1,20}$/.test(emoji)){child.textContent=(child.textContent||'🙂').slice(0,32);child.setAttribute('data-emoji-id',emoji);child.setAttribute('contenteditable','false');}
      else if(child.tagName==='SPAN'&&kind&&['date_time','mathematical_expression','anchor_link','reference','reference_link','email_address','phone_number','bank_card_number','ton_address','mention','hashtag','cashtag','bot_command','text_mention','button_url'].includes(kind)&&value.length<=1000){
        child.setAttribute('data-rich-type',kind);child.setAttribute('data-rich-value',value);if(format)child.setAttribute('data-rich-format',format);
      }
      else if(child.tagName==='SPAN'&&spoiler)child.setAttribute('data-spoiler','');
      else if(child.tagName==='SPAN')child.replaceWith(...child.childNodes);
    }
  };
  visit(doc.body); return doc.body.innerHTML;
}
function pastedRichHtml(html:string):string|null{
  if(!html)return null;
  const doc=new DOMParser().parseFromString(html,'text/html');
  let found=false;
  for(const el of [...doc.body.querySelectorAll('tg-emoji,[data-emoji-id],[data-document-id],img[src^="tg://emoji"],a[href^="tg://emoji"]')]){
    const link=el.getAttribute('src')||el.getAttribute('href')||'';
    const id=el.getAttribute('emoji-id')||el.getAttribute('document_id')||el.getAttribute('data-emoji-id')||el.getAttribute('data-document-id')||link.match(/[?&]id=(\d{1,20})/)?.[1];
    if(!id||!/^\d{1,20}$/.test(id))continue;
    const span=doc.createElement('span');span.dataset.emojiId=id;span.textContent=el.getAttribute('alt')||el.textContent||'🙂';el.replaceWith(span);found=true;
  }
  return found?cleanHtml(doc.body.innerHTML):null;
}
function RichText({block,onChange,onFocus,activeRef}:{block:Block;onChange:(html:string)=>void;onFocus:()=>void;activeRef:React.MutableRefObject<HTMLDivElement|null>}){
  const ref=useRef<HTMLDivElement>(null);
  const cleanup=useRef<()=>void>(()=>{});
  const refresh=()=>{cleanup.current();if(ref.current)cleanup.current=decorateEmoji(ref.current);};
  useLayoutEffect(()=>{
    if(ref.current&&document.activeElement!==ref.current){
      const html=cleanHtml(block.html||'');
      if(cleanHtml(ref.current.innerHTML)!==html){cleanup.current();ref.current.innerHTML=html;}
      refresh();
    }
  },[block.id,block.html]);
  useEffect(()=>()=>cleanup.current(),[block.id]);
  return <div ref={ref} className={'editable '+(block.type==='heading'?'editable-heading':'')+(block.type==='code'?' editable-code':'')}
    contentEditable suppressContentEditableWarning role="textbox" aria-label={meta[block.type].label}
    onFocus={()=>{activeRef.current=ref.current;onFocus();}}
    onPaste={e=>{e.preventDefault();const rich=pastedRichHtml(e.clipboardData.getData('text/html'));if(rich)document.execCommand('insertHTML',false,rich);else document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));}}
    onInput={()=>{onChange(cleanHtml(ref.current?.innerHTML||''));refresh();}}/>;
}
function App(){
  const [state,setState]=useState<State|null>(null);
  const [selected,setSelected]=useState('');
  const [page,setPage]=useState<Page>('editor');
  const [doc,setDoc]=useState<Doc>('main');
  const [previewDoc,setPreviewDoc]=useState<Doc>('main');
  const [saveState,setSaveState]=useState('Сохранено');
  const [modal,setModal]=useState<'new'|'publish'|'rename'|'help'|'projectSettings'|null>(null);
  const [addOpen,setAddOpen]=useState(false);
  const [mobileNav,setMobileNav]=useState(false);
  const [emojiOpen,setEmojiOpen]=useState(false);
  const [formatOpen,setFormatOpen]=useState(false);
  const [mobileOptions,setMobileOptions]=useState(false);
  const [reordering,setReordering]=useState(false);
  const [mobilePreview,setMobilePreview]=useState(false);
  const edits=useRef(new Map<string,{undo:Project[];redo:Project[];time:number}>());
  const imagePicker=useRef<HTMLInputElement>(null);
  const filePicker=useRef<HTMLInputElement>(null);
  const [notice,setNotice]=useState('');
  const [name,setName]=useState('');
  const [channel,setChannel]=useState(()=>localStorage.getItem('rich-channel')||'');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState('');
  const [search,setSearch]=useState('');
  const [claim,setClaim]=useState(false);
  const [password,setPassword]=useState('');
  const activeRef=useRef<HTMLDivElement|null>(null);
  const latest=useRef<Project|null>(null);
  const revision=useRef(0);
  const savedRevision=useRef(0);
  const synced=useRef(new Map<string,number>());
  const dirty=useRef(new Map<string,number>());
  const selection=useRef<Range|null>(null);
  const [syncState,setSyncState]=useState('');
  const queue=useRef<Promise<void>>(Promise.resolve());
  const loaded=useRef(new Set<string>());
  const loadedAt=useRef(new Map<string,number>());
  const pendingProjects=useRef(new Map<string,Promise<Project>>());
  const project=state?.projects.find(p=>p.id===selected);
  const previewIds=[...new Set([project?.main,project?.ephemeral].flatMap(d=>(d?.blocks||[]).flatMap(b=>[
    ...[...(b.html||'').matchAll(/data-emoji-id="(\d{1,20})"/g)].map(m=>m[1]),...(b.emojiId?[b.emojiId]:[])
  ])))].join(',');
  useEffect(()=>{
    if(previewIds)for(const id of previewIds.split(','))void emojiPreview(id,initData);
  },[previewIds]);
  const previewProject=useDeferredValue(project);
  const previewProjects=useDeferredValue(state?.projects);
  const current=project?.[doc];
  const notify=(s:string)=>{setNotice(s);window.setTimeout(()=>setNotice(n=>n===s?'':n),4500);};
  function toggleEmoji(){
    if(!emojiOpen){
      const s=window.getSelection();
      if(s?.rangeCount&&activeRef.current?.contains(s.anchorNode))selection.current=s.getRangeAt(0).cloneRange();
      activeRef.current?.blur();setAddOpen(false);setFormatOpen(false);
    }
    setEmojiOpen(!emojiOpen);
  }
  useEffect(()=>{
    const viewport=window.visualViewport;
    const resize=()=>{
      const height=viewport?.height||window.innerHeight,top=viewport?.offsetTop||0;
      const style=document.documentElement.style;
      style.setProperty('--app-vh',height+'px');
      style.setProperty('--visual-top',top+'px');
      style.setProperty('--visual-bottom',Math.max(0,window.innerHeight-height-top)+'px');
    };
    resize();window.addEventListener('resize',resize);viewport?.addEventListener('resize',resize);viewport?.addEventListener('scroll',resize);
    return ()=>{window.removeEventListener('resize',resize);viewport?.removeEventListener('resize',resize);viewport?.removeEventListener('scroll',resize);};
  },[]);
  useEffect(()=>{
    const ready=()=>{telegramApp()?.ready?.();telegramApp()?.expand?.();};
    ready();window.addEventListener('telegram-sdk-ready',ready);
    const remembered=localStorage.getItem('rich-selected');
    api('/state?compact=1'+(remembered?'&selected='+encodeURIComponent(remembered):'')).then((s:State)=>{
      setState(s);
      const p=s.projects.find(x=>x.id===remembered)||s.projects.find(x=>x.name.includes('Studio Notes'))||s.projects[0];
      if(p){loaded.current.add(p.id);loadedAt.current.set(p.id,Date.now());setSelected(p.id);latest.current=p;}
    }).catch(e=>{if(initData())setClaim(true);else notify(e.message);});
    return ()=>window.removeEventListener('telegram-sdk-ready',ready);
  },[]);
  useEffect(()=>{
    const remember=()=>{const s=window.getSelection();if(s?.rangeCount&&activeRef.current?.contains(s.anchorNode))selection.current=s.getRangeAt(0).cloneRange();};
    document.addEventListener('selectionchange',remember);return ()=>document.removeEventListener('selectionchange',remember);
  },[]);
  async function loadProject(p:Project):Promise<Project>{
    if(latest.current?.id===p.id)return latest.current;
    if(loaded.current.has(p.id)&&Date.now()-(loadedAt.current.get(p.id)||0)<10000)return p;
    let task=pendingProjects.current.get(p.id);
    if(!task){
      task=api('/projects/'+p.id).then((full:Project)=>{
        loaded.current.add(full.id);
        loadedAt.current.set(full.id,Date.now());
        setState(s=>s?{...s,projects:s.projects.map(x=>x.id===full.id?full:x)}:s);
        return full;
      }).finally(()=>pendingProjects.current.delete(p.id));
      pendingProjects.current.set(p.id,task);
    }
    return task;
  }
  useEffect(()=>{
    let active=true,inFlight=false;
    const refresh=async()=>{
      const p=latest.current,rev=revision.current;
      if(!p||inFlight||document.visibilityState!=='visible'||rev!==savedRevision.current||activeRef.current===document.activeElement)return;
      inFlight=true;
      try{
        const v=await api('/version?id='+p.id);
        if(v.updatedAt!==p.updatedAt){
          const full:Project=await api('/projects/'+p.id);
          if(active&&latest.current?.id===p.id&&revision.current===rev){
            latest.current=full;loadedAt.current.set(p.id,Date.now());
            setState(s=>s?{...s,projects:s.projects.map(x=>x.id===p.id?full:x)}:s);
          }
        }
      }catch{/* retry on next visibility change or interval */}
      finally{inFlight=false;}
    };
    const onVisible=()=>{void refresh();};
    document.addEventListener('visibilitychange',onVisible);window.addEventListener('focus',onVisible);
    const timer=window.setInterval(onVisible,20000);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onVisible);};
  },[]);
  async function claimTelegram(){
    setBusy(true);
    try {await api('/miniapp/claim','POST',{password});setPassword('');setClaim(false);const s:State=await api('/state?compact=1');setState(s);const p=s.projects.find(x=>x.name.includes('Studio Notes'))||s.projects[0];if(p){loaded.current.add(p.id);setSelected(p.id);latest.current=p;}}
    catch(e){notify((e as Error).message);}finally{setBusy(false);}
  }
  async function watchPublicationSync(id:string,version:string,rev:number){
    for(let i=0;i<18;i++){
      await new Promise(r=>setTimeout(r,2500));
      if(latest.current?.id!==id||revision.current!==rev)return;
      try{
        const job=await api('/projects/'+id+'/sync-status');
        if(job.version!==version)continue;
        if(job.state==='done'){setSyncState(job.detail||'В Telegram обновлено');if(job.detail)notify(job.detail);return;}
        if(job.state==='error'){setSyncState('Ошибка Telegram: '+job.detail);notify('Не удалось обновить пост: '+job.detail);return;}
        if(job.state==='pending'||job.state==='running')setSyncState('Обновление в Telegram…');
        else return;
      }catch{return;}
    }
  }
  function persist(){
    const snapshot=latest.current, rev=revision.current;
    if(!snapshot || rev===savedRevision.current) return queue.current;
    queue.current=queue.current.catch(()=>{}).then(async()=>{
      if(rev<=savedRevision.current) return;
      try{
        const saved:Project=await api('/projects/'+snapshot.id,'PUT',snapshot);
        savedRevision.current=rev;
        if(revision.current===rev) setSaveState('Сохранено');
        if(state?.telegram.serverSync&&snapshot.autoSync!==false&&state.history.some(h=>h.projectId===snapshot.id)){
          setSyncState('Обновление в Telegram…');void watchPublicationSync(snapshot.id,saved.updatedAt,rev);
        }
      }catch(e){setSaveState('Ошибка сохранения');notify((e as Error).message);throw e;}
    });
    return queue.current;
  }
  useEffect(()=>{
    if(revision.current===savedRevision.current) return;
    const t=window.setTimeout(()=>{void persist().catch(()=>{});},650);
    return ()=>window.clearTimeout(t);
  },[state?.projects]);
  const publication=state?.history.find(h=>h.projectId===selected);
  async function syncPost(entry:Publication){
    const rev=revision.current;
    await persist();
    if(latest.current?.id!==entry.projectId||revision.current!==rev)return;
    setSyncState('Обновление в Telegram…');
    const task=queue.current.catch(()=>{}).then(async()=>{
      if(latest.current?.id!==entry.projectId||revision.current!==rev)return;
      const result=await api('/sync','POST',{publicationId:entry.id});
      synced.current.set(entry.id,dirty.current.get(entry.projectId)??rev);
      if(revision.current===rev){setSyncState(result.emojiWarning||'В Telegram обновлено');if(result.emojiWarning)notify(result.emojiWarning);setState(s=>s?{...s,projects:s.projects.map(p=>p.id===entry.projectId?{...p,status:'published'}:p)}:s);}
    });
    queue.current=task;
    try{await task;}catch(e){setSyncState('Ошибка обновления Telegram');notify((e as Error).message);throw e;}
  }
  useEffect(()=>{
    if(state?.telegram.serverSync||!publication||!project||project.autoSync===false||!dirty.current.has(project.id)||synced.current.get(publication.id)===dirty.current.get(project.id))return;
    const t=window.setTimeout(()=>{void syncPost(publication).catch(()=>{});},2200);
    return ()=>window.clearTimeout(t);
  },[selected,project,publication]);
  function update(p:Project,record=true){
    if(record&&latest.current?.id===p.id){
      const h=edits.current.get(p.id)||{undo:[],redo:[],time:0};
      const t=Date.now();
      if(t-h.time>700||!h.undo.length)h.undo.push(latest.current);
      h.undo=h.undo.slice(-60);h.redo=[];h.time=t;edits.current.set(p.id,h);
    }
    p={...p,status:'draft',updatedAt:new Date().toISOString()};
    latest.current=p; revision.current++; setSaveState('Сохранение…');
    dirty.current.set(p.id,revision.current);
    setState(s=>s?{...s,projects:s.projects.map(x=>x.id===p.id?p:x).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}:s);
  }
  function undoRedo(redo=false){
    const p=latest.current,h=p&&edits.current.get(p.id);
    if(!p||!h)return;
    const from=redo?h.redo:h.undo,to=redo?h.undo:h.redo,next=from.pop();
    if(!next)return;
    to.push(p);h.time=0;activeRef.current?.blur();selection.current=null;update(next,false);
  }
  function insertEmoji(emoji:string,id?:string){
    insertEmojiRows([[{emoji,id}]]);
  }
  function insertEmojiRows(rows:(EmojiChoice|null)[][]){
    const fragment=document.createDocumentFragment();
    rows.forEach((row,i)=>{
      if(i)fragment.append(document.createElement('br'));
      row.forEach(choice=>{
        if(!choice){fragment.append(document.createTextNode('　'));return;}
        if(choice.id&&/^\d{1,20}$/.test(choice.id)){
          const span=document.createElement('span');span.dataset.emojiId=choice.id;span.contentEditable='false';span.textContent=choice.emoji;fragment.append(span);
        }else fragment.append(document.createTextNode(choice.emoji));
      });
    });
    let el=activeRef.current;
    if(!el?.isConnected)el=[...document.querySelectorAll<HTMLDivElement>('.editable')].at(-1)||null;
    if(!el){
      const p=latest.current;if(!p?.[doc])return;
      const wrapper=document.createElement('div');wrapper.append(fragment);const html=wrapper.innerHTML;
      update({...p,[doc]:{...p[doc]!,blocks:[...p[doc]!.blocks,{id:uid(),type:'text',html}]}});
      return;
    }
    const range=selection.current&&el.contains(selection.current.commonAncestorContainer)?selection.current.cloneRange():document.createRange();
    if(!selection.current||!el.contains(range.commonAncestorContainer)){range.selectNodeContents(el);range.collapse(false);}
    range.deleteContents();
    const last=fragment.lastChild;if(!last)return;
    range.insertNode(fragment);range.setStartAfter(last);range.collapse(true);
    activeRef.current=el;selection.current=range.cloneRange();
    if(document.activeElement===el){const s=window.getSelection();s?.removeAllRanges();s?.addRange(range);}
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  async function addPickedFile(file?:File,imageOnly=false){
    if(!file)return;
    const type:BlockType=imageOnly||file.type.startsWith('image/')?'image':file.type.startsWith('video/')?'video':file.type.startsWith('audio/')?'audio':'document';
    const projectId=latest.current?.id,documentId=latest.current?.[doc]?.id;
    const form=new FormData();form.append('file',file);
    try{
      const r=await api('/media','POST',form),p=latest.current;
      if(!p||p.id!==projectId||p[doc]?.id!==documentId)return;
      update({...p,[doc]:{...p[doc]!,blocks:[...p[doc]!.blocks,{id:uid(),type,src:r.src}]}});
      notify('Файл добавлен');
    }catch(e){notify((e as Error).message);}
  }
  async function selectProject(p:Project){
    try {
      await persist();
      if(!state?.telegram.serverSync&&latest.current?.id!==p.id&&publication&&project?.autoSync!==false&&dirty.current.has(publication.projectId)&&synced.current.get(publication.id)!==dirty.current.get(publication.projectId))
        await syncPost(publication);
      p=await loadProject(p);
    }catch(e){notify((e as Error).message);return;}
    if(latest.current?.id===p.id) p=latest.current;
    latest.current=p;setSelected(p.id);localStorage.setItem('rich-selected',p.id);
    setSyncState('');setEmojiOpen(false);setFormatOpen(false);setMobilePreview(false);setReordering(false);
    setDoc('main');setPreviewDoc('main');setPage('editor');setMobileNav(false);setAddOpen(false);
  }
  function changeBlock(id:string,patch:Partial<Block>){
    const p=latest.current;if(!p||!p[doc]) return;
    update({...p,[doc]:{...p[doc]!,blocks:p[doc]!.blocks.map(b=>b.id===id?{...b,...patch}:b)}});
  }
  function addBlock(type:BlockType){
    const p=latest.current;if(!p||!p[doc]) return;
    const b:Block={id:uid(),type};
    if(textTypes.includes(type)) b.html=type==='list'?'Первый пункт':'';
    if(type==='table')b.rows=[['Столбец 1','Столбец 2'],['','']];
    if(galleryTypes.includes(type))b.sources=[''];
    if(type==='button') Object.assign(b,{label:'Новая кнопка',action:'url',url:''});
    update({...p,[doc]:{...p[doc]!,blocks:[...p[doc]!.blocks,b]}});setAddOpen(false);
  }
  function moveBlock(id:string,dir:number){
    const p=latest.current;if(!p||!p[doc])return;
    const blocks=[...p[doc]!.blocks], i=blocks.findIndex(b=>b.id===id), j=i+dir;
    if(j<0||j>=blocks.length)return;
    [blocks[i],blocks[j]]=[blocks[j],blocks[i]];
    update({...p,[doc]:{...p[doc]!,blocks}});
  }
  function removeBlock(id:string){
    const p=latest.current;if(!p||!p[doc])return;
    update({...p,[doc]:{...p[doc]!,blocks:p[doc]!.blocks.filter(b=>b.id!==id)}});
  }
  function createEphemeral(){
    const p=latest.current;if(!p)return;
    update({...p,ephemeral:{id:uid(),blocks:[{id:uid(),type:'text',html:'Персональное сообщение'}]}});
    setDoc('ephemeral');setPreviewDoc('ephemeral');
  }
  function deleteEphemeral(){
    const p=latest.current;if(!p)return;
    if(!confirm('Удалить эфемерное сообщение и отвязать кнопки?'))return;
    const unlink=(blocks:Block[])=>blocks.map(b=>b.action==='ephemeral'?{...b,target:''}:b);
    update({...p,main:{...p.main,blocks:unlink(p.main.blocks)},ephemeral:null});
    setDoc('main');setPreviewDoc('main');
  }
  async function uploadFile(b:Block,file?:File){
    if(!file)return;
    const form=new FormData();form.append('file',file);
    try {const r=await api('/media','POST',form);changeBlock(b.id,{src:r.src});notify('Файл загружен');}
    catch(e){notify((e as Error).message);}
  }
  async function uploadGallery(b:Block,files:File[]){
    const projectId=latest.current?.id,documentId=latest.current?.[doc]?.id;
    try{
      const uploaded:string[]=[];
      for(const file of files){const form=new FormData();form.append('file',file);const r=await api('/media','POST',form);uploaded.push(r.src);}
      const p=latest.current,block=p?.[doc]?.blocks.find(x=>x.id===b.id);
      if(p&&p.id===projectId&&p[doc]?.id===documentId&&block)changeBlock(b.id,{sources:[...(block.sources||[]).filter(Boolean),...uploaded].slice(0,10)});
    }catch(e){notify((e as Error).message);}
  }
  function format(command:string){
    if(command==='emoji'){toggleEmoji();return;}
    if(!activeRef.current?.isConnected){notify('Выберите текстовый блок');return;}
    activeRef.current.focus();
    if(selection.current&&activeRef.current.contains(selection.current.commonAncestorContainer)){
      const s=window.getSelection();s?.removeAllRanges();s?.addRange(selection.current);
    }
    if(command==='link'){
      const url=prompt('URL ссылки (https://…)');
      if(!url||!/^https?:\/\//i.test(url))return;
      document.execCommand('createLink',false,url);
    }else if(['date_time','mathematical_expression','anchor_link','reference','reference_link','email_address','phone_number','bank_card_number','ton_address','mention','hashtag','cashtag','bot_command','text_mention','button_url'].includes(command)){
      const value=prompt(command==='date_time'?'Дата и время (например 2027-01-15 12:00)':command==='mathematical_expression'?'Формула LaTeX':command==='text_mention'?'Числовой ID пользователя':command==='button_url'?'URL кнопки (https://…)':'Значение или имя ссылки');
      if(value===null)return;
      const node=document.createElement('span');node.dataset.richType=command;
      if(command==='date_time'){
        const time=Date.parse(value);if(!Number.isFinite(time))return;node.dataset.richValue=String(Math.floor(time/1000));node.dataset.richFormat='wDt';
      }else node.dataset.richValue=value.slice(0,1000);
      node.textContent=command==='mathematical_expression'?value:window.getSelection()?.toString()||prompt('Текст',value)||value;
      document.execCommand('insertHTML',false,node.outerHTML);
    }else if(['spoiler','mark','sub','sup','code'].includes(command)){
      const s=window.getSelection(),text=s?.toString()||prompt('Текст')||'';
      if(!text)return;
      const node=document.createElement(command==='spoiler'?'span':command);if(command==='spoiler')node.dataset.spoiler='';node.textContent=text;
      document.execCommand('insertHTML',false,node.outerHTML);
    }else document.execCommand(command);
    activeRef.current.dispatchEvent(new Event('input',{bubbles:true}));
  }
  async function createProject(){
    if(!name.trim())return;
    setBusy(true);
    try {await persist();const p=await api('/projects','POST',{name});loaded.current.add(p.id);setState(s=>s?{...s,projects:[p,...s.projects]}:s);setModal(null);setName('');await selectProject(p);}
    catch(e){notify((e as Error).message);}finally{setBusy(false);}
  }
  async function rename(){
    if(!latest.current||!name.trim())return;
    update({...latest.current,name:name.trim()});setModal(null);
  }
  async function checkConnection(withChannel:boolean){
    setBusy(true);setResult('');
    try {const r=await api('/telegram/check','POST',withChannel?{chatId:channel}:{});
      setResult(withChannel?'Доступ к каналу «'+r.title+'» подтверждён':'Бот @'+r.bot+' подключён');}
    catch(e){setResult('Ошибка: '+(e as Error).message);}finally{setBusy(false);}
  }
  async function setupWebhook(){
    setBusy(true);setResult('');
    try {await api('/telegram/webhook','POST',{});setResult('Webhook Telegram установлен');}
    catch(e){setResult('Ошибка: '+(e as Error).message);}finally{setBusy(false);}
  }
  async function publishPost(){
    if(!selected||!channel.trim())return;
    setBusy(true);setResult('');
    try {await persist();const r=await api('/publish','POST',{projectId:selected,chatId:channel});
      localStorage.setItem('rich-channel',channel);
      setState(s=>s?{...s,history:[r,...s.history],projects:s.projects.map(p=>p.id===selected?{...p,status:'published'}:p)}:s);
      setResult('Опубликовано · message_id '+r.messageId+(r.emojiWarning?'\n'+r.emojiWarning:''));
      synced.current.set(r.id,revision.current);setSyncState(r.emojiWarning||'В Telegram опубликовано');
    }catch(e){setResult('Ошибка: '+(e as Error).message);}finally{setBusy(false);}
  }
  const openNew=()=>{setName('');setModal('new');};
  async function revokeLegacyLinks(){
    if(!project||!confirm('Старые ссылки на связанные экраны используются и в других постах. Отозвать их во всех публикациях?'))return;
    try{await api('/projects/'+project.id+'/revoke-legacy-links','POST',{});notify('Старые ссылки отозваны');}
    catch(e){notify((e as Error).message);}
  }
  const openPublish=()=>{setResult('');setModal('publish');};
  const switchPage=(p:Page)=>{setPage(p);setMobileNav(false);setSearch('');};
  const nav:[Page,React.ElementType,string][]=[['projects',LayoutGrid,'Проекты'],['editor',PenLine,'Редактор'],['history',History,'Публикации'],['settings',Settings2,'Настройки']];
  return <div className="app-shell">
    {mobileNav&&<div className="nav-scrim" onClick={()=>setMobileNav(false)}/>}
    <aside className={'sidebar '+(mobileNav?'sidebar-open':'')}>
      <div className="brand"><div className="brand-mark"><Layers3 size={25} strokeWidth={2.2}/></div><div><strong>Rich Post</strong><span>STUDIO</span></div></div>
      <div className="side-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <nav className="nav">{nav.map(([key,Icon,label])=><button key={key} className={page===key?'nav-active':''} onClick={()=>switchPage(key)}><Icon size={19}/><span>{label}</span>{page===key&&<span className="active-dot"/>}</button>)}</nav>
      <div className="side-divider"/>
      <div className="side-section"><span>ПРОЕКТЫ</span><button className="icon-btn" title="Новый проект" onClick={openNew}><Plus size={17}/></button></div>
      <div className="project-shortcuts">{state?.projects.map((p,i)=><button key={p.id} className={'project-link '+(selected===p.id&&page==='editor'?'selected':'')} onClick={()=>void selectProject(p)}>
        <span className={'project-icon tone-'+(i%4)}><FileText size={16}/></span><span className="project-link-text"><strong>{p.name}</strong><small>{p.status==='published'?'Опубликован':'Черновик'}</small></span>
      </button>)}</div>
      <button className="new-project" onClick={openNew}><Plus size={17}/> Новый проект</button>
      <div className="side-bottom"><div className="workspace-avatar"><Layers3 size={18}/></div><div><strong>Локальная студия</strong><small>Рабочее пространство</small></div><button className="icon-btn" title="Справка" onClick={()=>setModal('help')}><CircleHelp size={18}/></button></div>
    </aside>
    <div className={'main-shell '+(page==='editor'?'composer-shell':'')}>
      {page==='editor'&&<header className="mobile-composer-header">
        <div className="mobile-app-title"><strong>Rich Post Studio</strong><div>
          <button aria-label="Настройки проекта" onClick={()=>{setMobileOptions(false);setModal('projectSettings');}}><Settings2 size={19}/></button>
          <button aria-label="Меню" onClick={()=>setMobileOptions(v=>!v)}><MoreVertical size={19}/></button>
          <button aria-label="Закрыть студию" onClick={()=>{if(telegramApp()?.close)telegramApp().close();else switchPage('projects');}}><X size={20}/></button>
        </div></div>
        <div className="mobile-draft-bar">
          <button className="mobile-square" aria-label="К проектам" onClick={()=>switchPage('projects')}><ChevronLeft size={20}/></button>
          <button className="mobile-draft-title" onClick={()=>{if(project){setName(project.name);setModal('rename');}}}><small>● {syncState|| (saveState==='Сохранено'?'Черновик':saveState)}</small><strong>{project?.name||'Без названия'}</strong></button>
          <button className={'mobile-square '+(reordering?'mobile-selected':'')} aria-label="Порядок блоков" onClick={()=>setReordering(v=>!v)}><ArrowUpDown size={19}/></button>
          <button className="mobile-next" onClick={openPublish} disabled={!project}><Send size={16}/> Далее</button>
        </div>
        {mobileOptions&&<div className="mobile-options">
          <button onClick={()=>{setMobileOptions(false);switchPage('projects');}}>Проекты</button>
          <button onClick={()=>{setDoc('main');setPreviewDoc('main');setMobileOptions(false);setMobilePreview(false);}}>Основной пост</button>
          <button onClick={()=>{if(!project?.ephemeral)createEphemeral();else{setDoc('ephemeral');setPreviewDoc('ephemeral');}setMobileOptions(false);setMobilePreview(false);}}>Эфемерное сообщение</button>
          <button onClick={()=>{setMobilePreview(v=>!v);setMobileOptions(false);}}>{mobilePreview?'Редактировать':'Предпросмотр'}</button>
          <button onClick={()=>{setMobileOptions(false);switchPage('settings');}}>Настройки бота</button>
          <button onClick={()=>{setMobileOptions(false);switchPage('history');}}>Публикации</button>
        </div>}
      </header>}
      <header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)}><Menu size={21}/></button>
        <div className="crumb"><span>Студия</span><ChevronRight size={15}/><strong>{nav.find(n=>n[0]===page)?.[2]}</strong></div>
        <div className="top-actions"><span className={'connection '+(state?.telegram.configured?'connected':'')}><i/> {state?.telegram.configured?'Бот настроен':'Бот не подключён'}</span>
          {page==='editor'&&<button className="primary" onClick={openPublish} disabled={!project}><Send size={16}/> Опубликовать</button>}</div>
      </header>
      {page==='editor'&&project&&current&&<main className={'workspace '+(mobilePreview?'mobile-preview ':'')+(reordering?'reordering ':'')+(formatOpen?'format-open':'')}>
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> РАБОЧАЯ ОБЛАСТЬ</div><h1>Редактор поста</h1><p>Создавайте и оформляйте Rich Messages для Telegram.</p></div>
          <div className="save-indicator"><Cloud size={17}/>{saveState}</div></div>
        <div className="editor-grid">
          <section className="editor-column">
            <div className="project-heading"><div className="project-heading-icon"><FileText size={19}/></div><div className="project-heading-text"><span>ТЕКУЩИЙ ПРОЕКТ</span><strong>{project.name}</strong></div>
              <button className="icon-btn" title="Переименовать проект" onClick={()=>{setName(project.name);setModal('rename');}}><MoreHorizontal size={21}/></button>
              <button className="icon-btn" title="Настройки проекта" onClick={()=>setModal('projectSettings')}><Settings2 size={20}/></button></div>
            {publication&&<div className="sync-controls">
              <button className="secondary small" onClick={()=>void syncPost(publication).catch(()=>{})}>Обновить в канале</button>
              {syncState&&<small>{syncState}</small>}
            </div>}
            <div className="doc-tabs">
              <button className={doc==='main'?'tab-active':''} onClick={()=>{setDoc('main');setPreviewDoc('main');}}><FileText size={16}/> Основной пост</button>
              <button className={doc==='ephemeral'?'tab-active':''} onClick={()=>{if(!project.ephemeral)createEphemeral();else{setDoc('ephemeral');setPreviewDoc('ephemeral');}}}><LockKeyhole size={16}/> Эфемерное</button>
            </div>
            <div className="editor-card">
              <div className="editor-card-head"><div><h2>{doc==='main'?'Содержимое поста':'Персональное сообщение'}</h2><p>{doc==='main'?'Редактируйте блоки и форматируйте текст':'Видно только пользователю, нажавшему кнопку'}</p></div>
                {doc==='ephemeral'&&<button className="icon-btn" title="Удалить эфемерное сообщение" onClick={deleteEphemeral}><Trash2 size={17}/></button>}</div>
              <div className="formatbar" onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault();}}>
                {([[Bold,'bold','Жирный'],[Italic,'italic','Курсив'],[Underline,'underline','Подчёркнутый'],[Strikethrough,'strikeThrough','Зачёркнутый'],[Link2,'link','Ссылка']] as [React.ElementType,string,string][]).map(([Icon,cmd,label])=><button key={cmd} title={label} onClick={()=>format(cmd)}><Icon size={17}/></button>)}
                <span className="toolbar-sep"/>
                {([['spoiler','Спойлер'],['mark','Выделение'],['sub','Нижний индекс'],['sup','Верхний индекс'],['code','Моноширинный'],['emoji','Премиум-эмодзи']] as [string,string][]).map(([cmd,label])=><button key={cmd} title={label} onClick={()=>format(cmd)}>{({spoiler:'▧',mark:'▰',sub:'x₂',sup:'x²',code:'</>',emoji:'✨'} as Record<string,string>)[cmd]}</button>)}
                <select aria-label="Дополнительное форматирование" value="" onChange={e=>format(e.target.value)}><option value="" disabled>Ещё</option>{Object.entries({date_time:'Дата и время',mathematical_expression:'Формула',anchor_link:'Ссылка на якорь',reference:'Сноска',reference_link:'Ссылка на сноску',email_address:'Email',phone_number:'Телефон',bank_card_number:'Номер карты',ton_address:'TON-адрес',mention:'Упоминание',text_mention:'Упоминание по ID',hashtag:'Хештег',cashtag:'Каскадный тег',bot_command:'Команда бота',button_url:'Кнопка в тексте'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
              </div>
              <small className="format-note">Для премиум-эмодзи перешлите сообщение с ним боту в личные сообщения и вставьте полученный ID через ✨.</small>
              <div className="blocks">{current.blocks.map((b,i)=>{
                const Icon=meta[b.type].icon;
                return <div className="block" key={b.id}>
                  <div className="block-head"><div className="block-label"><GripVertical size={15} className="grip"/><Icon size={15}/><span>{meta[b.type].label}</span></div>
                    <div className="block-actions"><button title="Выше" disabled={i===0} onClick={()=>moveBlock(b.id,-1)}><ArrowUp size={14}/></button><button title="Ниже" disabled={i===current.blocks.length-1} onClick={()=>moveBlock(b.id,1)}><ArrowDown size={14}/></button><button title="Удалить блок" onClick={()=>removeBlock(b.id)}><Trash2 size={14}/></button></div></div>
                  {textTypes.includes(b.type)&&<RichText block={b} onChange={html=>changeBlock(b.id,{html})} onFocus={()=>{}} activeRef={activeRef}/>}
                  {b.type==='heading'&&<label className="field">Размер заголовка<select value={b.size||2} onChange={e=>changeBlock(b.id,{size:Number(e.target.value)})}>{[1,2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>}
                  {b.type==='list'&&<><small className="field-note">Каждый пункт с новой строки. Для отметок используйте [x] и [ ].</small>
                    <label className="check-label"><input type="checkbox" checked={!!b.ordered} onChange={e=>changeBlock(b.id,{ordered:e.target.checked})}/> Нумерованный список</label>
                    <label className="check-label"><input type="checkbox" checked={!!b.checklist} onChange={e=>changeBlock(b.id,{checklist:e.target.checked})}/> Список с отметками</label></>}
                  {b.type==='code'&&<input placeholder="Язык программирования" value={b.language||''} onChange={e=>changeBlock(b.id,{language:e.target.value})}/>}
                  {b.type==='details'&&<label className="check-label"><input type="checkbox" checked={!!b.open} onChange={e=>changeBlock(b.id,{open:e.target.checked})}/> Открыто по умолчанию</label>}
                  {['details','pullquote','expandable_quote','math','anchor'].includes(b.type)&&<input placeholder={b.type==='math'?'Формула LaTeX':b.type==='anchor'?'Имя якоря':b.type==='details'?'Заголовок':'Автор цитаты'} value={b.title||''} onChange={e=>changeBlock(b.id,{title:e.target.value})}/>}
                  {b.type==='table'&&<><textarea aria-label="Строки таблицы" value={(b.rows||[]).map(r=>r.join(' | ')).join('\n')} onChange={e=>changeBlock(b.id,{rows:e.target.value.split('\n').slice(0,20).map(r=>r.split('|').slice(0,12).map(c=>c.trim()))})}/><small className="field-note">Строки с новой строки, столбцы разделяйте |. Первая строка содержит заголовки.</small>
                    <label className="check-label"><input type="checkbox" checked={!!b.striped} onChange={e=>changeBlock(b.id,{striped:e.target.checked})}/> Полосатая таблица</label>
                    <label className="check-label"><input type="checkbox" checked={!!b.compact} onChange={e=>changeBlock(b.id,{compact:e.target.checked})}/> Компактная таблица</label></>}
                  {b.type==='map'&&<div className="button-fields">{(['latitude','longitude','zoom'] as const).map((key,i)=><label className="field" key={key}>{['Широта','Долгота','Масштаб'][i]}<input type="number" step={key==='zoom'?'1':'any'} value={b[key]??(key==='zoom'?14:0)} onChange={e=>changeBlock(b.id,{[key]:Number(e.target.value)})}/></label>)}<input placeholder="Подпись" value={b.caption||''} onChange={e=>changeBlock(b.id,{caption:e.target.value})}/></div>}
                  {galleryTypes.includes(b.type)&&<GalleryEditor block={b} onChange={patch=>changeBlock(b.id,patch)} onUpload={files=>uploadGallery(b,files)} renderImage={src=><PrivateMedia src={src}/>}/>}
                  {b.type==='divider'&&<hr/>}
                  {mediaTypes.includes(b.type)&&<div className="media-field">
                    {b.src && <PrivateMedia src={b.src} kind={b.type==='document'?'document':b.type==='image'?'image':b.type==='video'||b.type==='animation'?'video':'audio'} alt={b.caption||'Медиа'}/>}
                    <div className="media-controls"><label className="secondary small"><Upload size={15}/> Загрузить<input type="file" accept={b.type==='image'?'image/png,image/jpeg,image/webp':b.type==='animation'?'image/gif,video/mp4':b.type==='video'?'video/mp4,video/webm':b.type==='document'?'application/pdf':'audio/*'} onChange={e=>void uploadFile(b,e.target.files?.[0])}/></label>
                    <input placeholder="или URL файла" value={b.src?.startsWith('/media/')?'':b.src||''} onChange={e=>changeBlock(b.id,{src:e.target.value})}/></div>
                    <input placeholder="Подпись к медиа" value={b.caption||''} onChange={e=>changeBlock(b.id,{caption:e.target.value})}/>
                    {['image','video','animation'].includes(b.type)&&<><label className="check-label"><input type="checkbox" checked={!!b.spoiler} onChange={e=>changeBlock(b.id,{spoiler:e.target.checked})}/> Скрыть под спойлером</label>
                      <label className="check-label"><input type="checkbox" checked={!!b.captionAbove} onChange={e=>changeBlock(b.id,{captionAbove:e.target.checked})}/> Подпись сверху</label></>}
                  </div>}
                  {b.type==='button'&&<div className="button-fields">
                    <input value={b.label||''} placeholder="Название кнопки" onChange={e=>changeBlock(b.id,{label:e.target.value})}/>
                    <select value={b.action||'url'} onChange={e=>changeBlock(b.id,{action:e.target.value as Block['action'],target:e.target.value==='ephemeral'?project.ephemeral?.id||'':'',url:'',replace:true})}><option value="url">URL-кнопка</option><option value="screen">Открыть другой экран</option><option value="ephemeral">Открыть эфемерное сообщение</option><option value="copy">Копировать текст</option><option value="disabled">Неактивная кнопка</option></select>
                    <select aria-label="Стиль кнопки" value={b.style||''} onChange={e=>changeBlock(b.id,{style:(e.target.value||undefined) as Block['style']})}><option value="">Обычный стиль</option><option value="primary">Основной</option><option value="success">Успех</option><option value="danger">Опасность</option>{['screen','ephemeral'].includes(b.action||'')&&<option value="link">Ссылка</option>}</select>
                    <input placeholder="ID премиум-эмодзи (необязательно)" value={b.emojiId||''} onChange={e=>changeBlock(b.id,{emojiId:e.target.value.replace(/\D/g,'').slice(0,20)})}/>
                    {b.action==='copy'&&<input placeholder="Текст для копирования" maxLength={256} value={b.copyText||''} onChange={e=>changeBlock(b.id,{copyText:e.target.value})}/>}
                    {b.action==='screen'&&<select value={b.target||''} onChange={e=>changeBlock(b.id,{target:e.target.value})}><option value="">Выбери экран</option>{state?.projects.filter(p=>p.id!==project.id).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                    {b.action==='url'?<input placeholder="https://…" value={b.url||''} onChange={e=>changeBlock(b.id,{url:e.target.value})}/>:b.action==='ephemeral'?<>
                      <select value={b.target||''} onChange={e=>changeBlock(b.id,{target:e.target.value})}><option value="">Выберите документ</option>{project.ephemeral&&<option value={project.ephemeral.id}>Эфемерное сообщение</option>}</select>
                      {!project.ephemeral&&<button className="secondary small" onClick={createEphemeral}>Создать сообщение</button>}
                      {doc==='main'&&<label className="check-label"><input type="checkbox" checked={!!b.replace} onChange={e=>changeBlock(b.id,{replace:e.target.checked})}/> Заменить исходный пост для получателя</label>}
                    </>:null}
                  </div>}
                </div>;
              })}</div>
              <div className="add-wrap"><button className="add-block" onClick={()=>setAddOpen(!addOpen)}><Plus size={18}/> Добавить блок <ChevronDown size={15}/></button>
                {addOpen&&<div className="add-menu">{(Object.entries(meta) as [BlockType,typeof meta[BlockType]][]).map(([type,m])=><button key={type} onClick={()=>addBlock(type)}><m.icon size={16}/>{m.label}</button>)}</div>}</div>
            </div>
          </section>
          {previewProject&&<Preview project={previewProject} projects={previewProjects||[]} doc={previewDoc} setDoc={setPreviewDoc} loadProject={loadProject}/>}
        </div>
      </main>}
      {page==='projects'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> БИБЛИОТЕКА</div><h1>Проекты</h1><p>Все ваши посты в одном рабочем пространстве.</p></div><button className="primary" onClick={openNew}><Plus size={17}/> Новый проект</button></div>
        <div className="search"><Search size={17}/><input placeholder="Поиск проектов" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="project-cards">{state?.projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map((p,i)=><button className="project-card" key={p.id} onClick={()=>void selectProject(p)}><span className={'project-icon tone-'+i%4}><FileText size={21}/></span><strong>{p.name}</strong><small>{p.status==='published'?'Опубликован':'Черновик'} · {new Date(p.updatedAt).toLocaleDateString('ru-RU')}</small><ChevronRight size={17}/></button>)}</div></main>}
      {page==='history'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> ЖУРНАЛ</div><h1>Публикации</h1><p>История отправленных сообщений в Telegram.</p></div></div>
        <div className="list-panel">{state?.history.length?state.history.map(h=><div className="history-row" key={h.id}><Send size={18}/><div><strong>{state.projects.find(p=>p.id===h.projectId)?.name}</strong><small>Канал {h.chatId} · message_id {h.messageId}</small></div><time>{new Date(h.createdAt).toLocaleString('ru-RU')}</time>
          <button className="secondary small" onClick={()=>{if(!confirm('Обновить это сообщение текущим черновиком?'))return;const p=state.projects.find(x=>x.id===h.projectId);if(p)void selectProject(p).then(()=>{if(latest.current?.id===p.id)return syncPost(h);}).catch(e=>notify(e.message));}}>Обновить</button></div>):<div className="empty"><History size={28}/><strong>Публикаций пока нет</strong><span>Опубликованные сообщения появятся здесь.</span></div>}</div></main>}
      {page==='settings'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> ИНТЕГРАЦИИ</div><h1>Настройки</h1><p>Подключение Telegram Bot API.</p></div></div>
        <div className="settings-card"><div className="project-heading-icon"><Bot size={20}/></div><h2>Telegram-бот</h2><p>Токен хранится на сервере в переменной TELEGRAM_BOT_TOKEN файла .env. После изменения перезапустите сервер.</p>
        <div className="setting-status"><ShieldCheck size={17}/> {state?.telegram.configured?'Токен настроен на сервере':'Токен не настроен'}</div>
        <button className="secondary" disabled={busy} onClick={()=>void checkConnection(false)}>Проверить подключение</button>
        <button className="secondary" disabled={busy||!project} onClick={()=>{if(!project)return;setBusy(true);api('/emoji-check','POST',{projectId:project.id}).then(r=>setResult('Премиум-эмодзи в черновике: '+r.total+'; найдены в Telegram: '+r.found+'; альтернативный символ исправляется при отправке: '+r.differentAlternatives+'. Для канала боту требуется доступ через Fragment.')).catch(e=>setResult(e.message)).finally(()=>setBusy(false));}}>Проверить премиум-эмодзи</button>
        {state?.telegram.mode==='webhook'&&<button className="secondary" disabled={busy||!state.telegram.configured} onClick={()=>void setupWebhook()}>Установить webhook</button>}
        {state?.telegram.mode==='webhook'&&<button className="secondary" disabled={busy||!state.telegram.configured} onClick={()=>{setBusy(true);api('/telegram/miniapp','POST',{}).then(()=>setResult('Кнопка «Студия» добавлена в меню бота')).catch(e=>setResult(e.message)).finally(()=>setBusy(false));}}>Подключить Mini App к боту</button>}
        {state?.telegram.mode==='webhook'&&<button className="secondary" onClick={()=>{setBusy(true);api('/telegram/diagnostics').then(r=>setResult(r.events.length?r.events.map((e:any)=>e.created_at+' · '+e.stage+' · '+e.detail).join('\n'):'Нажмите кнопку экрана в Telegram и повторите проверку.')).catch(e=>setResult(e.message)).finally(()=>setBusy(false));}}>Диагностика экранов</button>}
        <label className="field">Канал<input value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@username или -100…"/></label>
        <button className="secondary" disabled={busy||!channel.trim()} onClick={()=>{localStorage.setItem('rich-channel',channel);void checkConnection(true);}}>Проверить права канала</button>
        {result&&<div className="result">{result}</div>}</div></main>}
      {!state&&<div className="loading">Загрузка студии…</div>}
      {page==='editor'&&project&&<div className="mobile-composer-tools">
        {addOpen&&<div className="mobile-block-menu">{(Object.entries(meta) as [BlockType,typeof meta[BlockType]][]).map(([type,m])=><button key={type} onClick={()=>addBlock(type)}><m.icon size={18}/>{m.label}</button>)}</div>}
        <div className="mobile-tool-row" onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault();}}>
          <button title="Добавить блок" onClick={()=>{setAddOpen(v=>!v);setEmojiOpen(false);}}><Plus size={20}/></button>
          <button title="Добавить изображение" onClick={()=>imagePicker.current?.click()}><ImageIcon size={20}/></button>
          <button title="Прикрепить файл" onClick={()=>filePicker.current?.click()}><Paperclip size={20}/></button>
          <button title="Эмодзи" className={emojiOpen?'tool-active':''} onClick={toggleEmoji}><Smile size={20}/></button>
          <button title="Форматирование" className={formatOpen?'tool-active':''} onClick={()=>{setFormatOpen(v=>!v);setEmojiOpen(false);}}><AlignLeft size={20}/></button>
          <button title="Отменить" disabled={!edits.current.get(selected)?.undo.length} onClick={()=>undoRedo()}><Undo2 size={20}/></button>
          <button title="Повторить" disabled={!edits.current.get(selected)?.redo.length} onClick={()=>undoRedo(true)}><Redo2 size={20}/></button>
          <button title="Добавить таблицу" onClick={()=>addBlock('table')}><Table2 size={20}/></button>
          <button title="Добавить формулу" onClick={()=>addBlock('math')}><Sigma size={20}/></button>
          <button title="Добавить код" onClick={()=>addBlock('code')}><Code2 size={20}/></button>
        </div>
        <input ref={imagePicker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e=>{void addPickedFile(e.target.files?.[0],true);e.target.value='';}}/>
        <input ref={filePicker} type="file" accept="image/*,video/*,audio/*,application/pdf" hidden onChange={e=>{void addPickedFile(e.target.files?.[0]);e.target.value='';}}/>
        <div className="mobile-credit">Rich Post Studio</div>
      </div>}
      {page==='editor'&&emojiOpen&&<EmojiKeyboard onInsert={insertEmoji} onInsertArt={insertEmojiRows} importPack={link=>api('/emoji-pack','POST',{link})} onClose={()=>setEmojiOpen(false)} renderPremium={(id,alt)=><EmojiIcon id={id} alt={alt}/>}
        premiumIds={(state?.projects||[]).flatMap(p=>[p.main,p.ephemeral].flatMap(d=>(d?.blocks||[]).flatMap(b=>[...(b.html||'').matchAll(/data-emoji-id="(\d{1,20})"/g)].map(m=>m[1]).concat(b.emojiId?[b.emojiId]:[]))))}/>}
    </div>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><div className="modal" role="dialog" aria-modal="true">
      <div className="modal-head"><h2>{modal==='new'?'Новый проект':modal==='rename'?'Переименовать проект':modal==='publish'?'Публикация в Telegram':modal==='projectSettings'?'Настройки проекта':'Справка'}</h2><button className="icon-btn" onClick={()=>setModal(null)}><X size={19}/></button></div>
      {modal==='projectSettings'&&project&&<>
        <p>{project.name}</p>
        <label className="check-label"><input type="checkbox" checked={project.browserLinks===true} onChange={e=>update({...project,browserLinks:e.target.checked})}/> Добавлять кнопку «Экран в браузере»</label>
        <small className="field-note">По умолчанию выключено. Переходы по кнопкам внутри Telegram продолжают работать. Чтобы убрать кнопку из уже опубликованного поста, обновите его в канале.</small>
        <label className="check-label"><input type="checkbox" checked={project.autoSync!==false} onChange={e=>update({...project,autoSync:e.target.checked})}/> Автоматически обновлять последнюю публикацию</label>
        {publication&&<button className="secondary" onClick={()=>{setModal(null);void syncPost(publication).catch(()=>{});}}>{project.browserLinks?'Обновить в канале':'Обновить в канале без браузерной кнопки'}</button>}
        <button className="secondary" onClick={()=>{setModal(null);setResult('');switchPage('settings');}}><Settings2 size={16}/> Настройки бота</button>
        {state?.telegram.serverSync&&<details><summary>Ранее созданные ссылки</summary><p>Старые ссылки на связанные экраны могли использоваться в других постах. Отзыв отключит их во всех публикациях.</p><button className="secondary" onClick={()=>void revokeLegacyLinks()}>Отозвать старые ссылки из этого поста</button></details>}
        <button className="primary" onClick={()=>{setModal(null);void persist().catch(()=>{});}}>Готово</button>
      </>}
      {(modal==='new'||modal==='rename')&&<><label className="field">Название проекта<input autoFocus value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void (modal==='new'?createProject():rename());}}/></label><button className="primary" disabled={!name.trim()||busy} onClick={()=>void (modal==='new'?createProject():rename())}>{modal==='new'?'Создать проект':'Сохранить'}</button></>}
      {modal==='publish'&&<><p>Отправьте основной пост в канал. Персональные сообщения будут доступны по связанным кнопкам.</p>
        {project?.main.blocks.some(b=>b.emojiId||b.html?.includes('data-emoji-id='))&&<div className="warning">Для премиум-эмодзи в канале Telegram требует дополнительное имя бота, приобретённое на Fragment. Без этого Telegram может показать обычные символы. <a href="https://core.telegram.org/bots/api#formatting-options" target="_blank" rel="noreferrer">Правила Telegram</a></div>}
        {project?.browserLinks&&<p>Включена кнопка браузера. Любой, у кого есть ссылка, сможет открыть соответствующий экран.</p>}
        <label className="field">Проект<select value={selected} onChange={e=>{const p=state?.projects.find(x=>x.id===e.target.value);if(p)void selectProject(p);}}>{state?.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field">ID или username канала<input value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@username или -100…"/></label>
        <div className="publish-summary"><Eye size={16}/> {project?.main.blocks.length} блоков · {project?.ephemeral?'с эфемерным сообщением':'без эфемерного сообщения'}</div>
        <div className="publish-preview"><strong>Предпросмотр публикации</strong>{project?.main.blocks.slice(0,4).map(b=>b.type==='image'&&b.src?<PrivateMedia key={b.id} src={b.src}/>:b.html?<Formatted key={b.id} html={b.html}/>:null)}</div>
        {!state?.telegram.configured&&<div className="warning"><AlertCircle size={16}/> Настройте TELEGRAM_BOT_TOKEN в .env</div>}
        <div className="modal-actions"><button className="secondary" disabled={busy||!channel.trim()} onClick={()=>void checkConnection(true)}>Проверить канал</button><button className="primary" disabled={busy||!channel.trim()||!state?.telegram.configured} onClick={()=>void publishPost()}><Send size={16}/> {busy?'Отправка…':'Опубликовать'}</button></div>
        {result&&<div className="result">{result}</div>}</>}
      {modal==='help'&&<p>Создайте проект, добавьте блоки и свяжите кнопку с эфемерным сообщением. Настройте токен в файле .env, затем добавьте бота в администраторы канала. Подробности находятся в README.md.</p>}
    </div></div>}
    {notice&&<div className="toast"><AlertCircle size={16}/>{notice}</div>}
    {claim&&<div className="modal-backdrop"><div className="modal"><h2>Привязать Telegram</h2><p>Введите пароль студии для доступа из этого аккаунта Telegram.</p><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Пароль студии"/><button className="primary" disabled={busy||!password} onClick={()=>void claimTelegram()}>Привязать</button></div></div>}
  </div>;
}
function Preview({project,projects,doc,setDoc,loadProject}:{project:Project;projects:Project[];doc:Doc;setDoc:(d:Doc)=>void;loadProject:(p:Project)=>Promise<Project>}){
  const [screen,setScreen]=useState('');
  const [screenEphemeral,setScreenEphemeral]=useState(false);
  useEffect(()=>{setScreen('');setScreenEphemeral(false);},[project.id,doc]);
  const shown=screen?projects.find(p=>p.id===screen):project;
  const post=screen?shown?.[screenEphemeral?'ephemeral':'main']:project[doc];
  return <aside className="preview-column"><div className="preview-card">
    <div className="preview-head"><div className="preview-title"><span className="preview-icon"><Eye size={18}/></span><div><h2>Предпросмотр</h2><p>Telegram Rich Message</p></div></div><span className="live-tag"><i/> LIVE</span></div>
    <div className="preview-tabs"><button className={doc==='main'&&!screen?'chosen':''} onClick={()=>{setScreen('');setDoc('main');}}>Основной</button><button disabled={!project.ephemeral} className={doc==='ephemeral'&&!screen?'chosen':''} onClick={()=>{setScreen('');setDoc('ephemeral');}}>Эфемерный</button></div>
    <div className="telegram-stage"><div className="chat-label"><span className="chat-avatar"><Send size={14}/></span><span>Telegram</span><span className="chat-dot"/></div>
      <div className="bubble">{post?.blocks.map(b=>{
        if(b.type==='image') return b.src?<div className="bubble-media" key={b.id}><PrivateMedia src={b.src} alt={b.caption||''}/>{b.caption&&<small>{b.caption}</small>}</div>:null;
        if(mediaTypes.includes(b.type))return b.src?<PrivateMedia key={b.id} src={b.src} alt={b.caption} kind={b.type==='document'?'document':b.type==='video'||b.type==='animation'?'video':'audio'}/>:null;
        if(galleryTypes.includes(b.type))return <div key={b.id} className="bubble-gallery">{b.sources?.filter(Boolean).map((src,i)=><PrivateMedia key={i} src={src}/>)}<small>{b.caption}</small></div>;
        if(b.type==='table')return <table key={b.id}><tbody>{b.rows?.map((row,i)=><tr key={i}>{row.map((cell,j)=>i===0?<th key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table>;
        if(b.type==='math'||b.type==='anchor'||b.type==='map')return <div key={b.id} className="bubble-special">{b.type==='map'?('📍 '+(b.latitude||0)+', '+(b.longitude||0)):b.title||'…'}</div>;
        if(b.type==='details'||b.type==='expandable_quote')return <details key={b.id}><summary>{b.title||'Подробнее'}</summary><Formatted html={b.html||''}/></details>;
        if(b.type==='button')return <button key={b.id} className="bubble-button" disabled={b.action==='disabled'} onClick={()=>{if(b.action==='screen'&&b.target){const p=projects.find(x=>x.id===b.target);if(p)void loadProject(p).then(()=>{setScreen(p.id);setScreenEphemeral(false);}).catch(()=>{});}else if(b.action==='ephemeral'&&shown?.ephemeral){if(screen)setScreenEphemeral(true);else setDoc('ephemeral');}else if(b.action==='copy')void navigator.clipboard?.writeText(b.copyText||'');else if(b.action==='url'&&b.url&&/^https?:\/\//i.test(b.url))window.open(b.url,'_blank','noopener,noreferrer');}}>{b.emojiId&&<EmojiIcon id={b.emojiId}/>} {b.label||'Кнопка'} {['screen','ephemeral'].includes(b.action||'')?<ChevronRight size={14}/>:<ExternalLink size={13}/>}</button>;
        if(b.type==='divider')return <hr key={b.id}/>;
        return <Formatted key={b.id} className={'bubble-'+b.type} html={b.html||''}/>;
      })}<div className="bubble-time">12:45 <Check size={13}/><Check size={13}/></div></div>
    </div>
    <div className="preview-foot"><Smartphone size={15}/> Приближённый вид в Telegram</div>
  </div>
  <div className="privacy-note"><span><ShieldCheck size={19}/></span><div><strong>Приватный ответ</strong><p>Эфемерное сообщение увидит только пользователь, нажавший кнопку.</p></div></div>
  </aside>;
}
function SharedViewer({token}:{token:string}){
  const [view,setView]=useState<{name:string;blocks:Block[]}|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      if(document.visibilityState!=='visible')return;
      try{
        const r=await fetch('/api/shared/'+token,{cache:'no-store'});
        if(!r.ok)throw Error('Экран недоступен');
        const data=await r.json();if(active){setView(data);setError('');document.title=data.name+' · Rich Post Studio';}
      }catch{if(active)setError('Не удалось загрузить экран');}
    };
    void load();const timer=window.setInterval(()=>void load(),20000);
    const visible=()=>{void load();};document.addEventListener('visibilitychange',visible);
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[token]);
  return <main className="shared-viewer">
    <header><button className="mobile-square" onClick={()=>{if(document.referrer.startsWith(location.origin+'/s/'))history.back();else location.reload();}} aria-label="Назад"><ChevronLeft size={20}/></button><strong>{view?.name||'Экран'}</strong></header>
    {!view&&<p>{error||'Загрузка…'}</p>}
    {view&&<article>{view.blocks.map(b=>{
      if(b.type==='button'){
        const url=b.url||'';
        const label=<>{b.emojiId&&<EmojiIcon id={b.emojiId} shareToken={token}/>} {b.label||'Кнопка'}</>;
        if(b.action==='url'&&(/^(https?:\/\/|\/s\/[a-f0-9]{64}$)/i.test(url)))
          return <a key={b.id} className="shared-button" href={url} {...(url.startsWith('http')?{target:'_blank',rel:'noreferrer noopener'}:{})}>{label} <ChevronRight size={16}/></a>;
        if(b.action==='copy')return <button key={b.id} className="shared-button" onClick={()=>void navigator.clipboard?.writeText(b.copyText||'')}>{label}</button>;
        return null;
      }
      if(b.type==='image')return b.src?<figure key={b.id}><img src={b.src} loading="lazy" decoding="async" alt={b.caption||''}/>{b.caption&&<figcaption>{b.caption}</figcaption>}</figure>:null;
      if(galleryTypes.includes(b.type))return <div className="bubble-gallery" key={b.id}>{b.sources?.filter(Boolean).map((src,i)=><img src={src} key={i} loading="lazy" alt=""/>)}{b.caption&&<small>{b.caption}</small>}</div>;
      if(mediaTypes.includes(b.type))return b.src?<div key={b.id}>{b.type==='document'?<a href={b.src} target="_blank" rel="noreferrer">📄 {b.caption||'Документ'}</a>:b.type==='video'||b.type==='animation'?<video src={b.src} controls preload="none"/>:<audio src={b.src} controls preload="none"/>}</div>:null;
      if(b.type==='divider')return <hr key={b.id}/>;
      if(b.type==='table')return <table key={b.id}><tbody>{b.rows?.map((row,i)=><tr key={i}>{row.map((cell,j)=>i===0?<th key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table>;
      if(b.type==='details'||b.type==='expandable_quote')return <details key={b.id} open={b.open}><summary>{b.title||'Подробнее'}</summary><Formatted html={b.html||''} shareToken={token}/></details>;
      if(['math','anchor','map'].includes(b.type))return <p key={b.id}>{b.type==='map'?('📍 '+b.latitude+', '+b.longitude):b.title}</p>;
      return <Formatted key={b.id} className={'shared-'+b.type} html={b.html||''} shareToken={token}/>;
    })}</article>}
  </main>;
}
const sharedToken=location.pathname.match(/^\/s\/([a-f0-9]{64})$/)?.[1];
createRoot(document.getElementById('root')!).render(sharedToken?<SharedViewer token={sharedToken}/>:<App/>);
