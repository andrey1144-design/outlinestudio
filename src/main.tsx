import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Layers3, LayoutGrid, PenLine, History, Settings2, Plus, ChevronRight, ChevronDown, Send, Eye, FileText, LockKeyhole, Check, Cloud, CircleHelp, MoreHorizontal, GripVertical, Heading, Type, Quote, List, Code2, Minus, Image as ImageIcon, Video, AudioLines, MousePointer2, Bold, Italic, Underline, Strikethrough, Link2, ArrowUp, ArrowDown, Trash2, Upload, ExternalLink, ShieldCheck, X, Menu, AlertCircle, Smartphone, Search, Bot } from 'lucide-react';
import type { Block, BlockType, Project, Publication } from '../shared/model.js';
import './style.css';

type Page='editor'|'projects'|'history'|'settings';
type Doc='main'|'ephemeral';
type State={projects:Project[];history:Publication[];telegram:{configured:boolean;mode:string}};
const uid=()=>crypto.randomUUID();
const telegramApp=()=> (window as any).Telegram?.WebApp;
const initData=()=>String(telegramApp()?.initData||'');
function PrivateMedia({src,kind='image',alt=''}:{src:string;kind?:'image'|'video'|'audio';alt?:string}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    let active=true,objectUrl='';
    if(!initData()||!src.startsWith('/media/')){setUrl(src);return;}
    fetch(src,{headers:{'X-Telegram-Init-Data':initData()}}).then(r=>{if(!r.ok)throw Error();return r.blob();}).then(blob=>{
      if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}
    }).catch(()=>{});
    return ()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[src]);
  return !url?null:kind==='image'?<img src={url} alt={alt}/>:kind==='video'?<video src={url} controls/>:<audio src={url} controls/>;
}
const meta:Record<BlockType,{label:string;icon:React.ElementType}> = {
  heading:{label:'Заголовок',icon:Heading},text:{label:'Текст',icon:Type},quote:{label:'Цитата',icon:Quote},
  list:{label:'Список',icon:List},code:{label:'Код',icon:Code2},divider:{label:'Разделитель',icon:Minus},
  image:{label:'Изображение',icon:ImageIcon},video:{label:'Видео',icon:Video},audio:{label:'Аудио',icon:AudioLines},
  button:{label:'Кнопка',icon:MousePointer2}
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
  const allowed=new Set(['B','STRONG','I','EM','U','S','STRIKE','DEL','CODE','BR','A','DIV','P']);
  const visit=(node:Element)=>{
    for(const child of [...node.children]){
      visit(child);
      if(!allowed.has(child.tagName)){child.replaceWith(...child.childNodes);continue;}
      const href=child.getAttribute('href');
      for(const attr of [...child.attributes]) child.removeAttribute(attr.name);
      if(child.tagName==='A' && href && /^https?:\/\//i.test(href)) child.setAttribute('href',href);
    }
  };
  visit(doc.body); return doc.body.innerHTML;
}
function RichText({block,onChange,onFocus,activeRef}:{block:Block;onChange:(html:string)=>void;onFocus:()=>void;activeRef:React.MutableRefObject<HTMLDivElement|null>}){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(ref.current) ref.current.innerHTML=cleanHtml(block.html||'');},[block.id]);
  return <div ref={ref} className={'editable '+(block.type==='heading'?'editable-heading':'')+(block.type==='code'?' editable-code':'')}
    contentEditable suppressContentEditableWarning role="textbox" aria-label={meta[block.type].label}
    onFocus={()=>{activeRef.current=ref.current;onFocus();}}
    onPaste={e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));}}
    onInput={()=>onChange(cleanHtml(ref.current?.innerHTML||''))}/>;
}
function App(){
  const [state,setState]=useState<State|null>(null);
  const [selected,setSelected]=useState('');
  const [page,setPage]=useState<Page>('editor');
  const [doc,setDoc]=useState<Doc>('main');
  const [previewDoc,setPreviewDoc]=useState<Doc>('main');
  const [saveState,setSaveState]=useState('Сохранено');
  const [modal,setModal]=useState<'new'|'publish'|'rename'|'help'|null>(null);
  const [addOpen,setAddOpen]=useState(false);
  const [mobileNav,setMobileNav]=useState(false);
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
  const queue=useRef<Promise<void>>(Promise.resolve());
  const project=state?.projects.find(p=>p.id===selected);
  const current=project?.[doc];
  const notify=(s:string)=>{setNotice(s);window.setTimeout(()=>setNotice(n=>n===s?'':n),4500);};
  useEffect(()=>{
    telegramApp()?.ready?.();telegramApp()?.expand?.();
    api('/state').then((s:State)=>{
      setState(s);
      const remembered=localStorage.getItem('rich-selected');
      const p=s.projects.find(x=>x.id===remembered)||s.projects.find(x=>x.name.includes('Studio Notes'))||s.projects[0];
      if(p){setSelected(p.id);latest.current=p;}
    }).catch(e=>{if(initData())setClaim(true);else notify(e.message);});
  },[]);
  async function claimTelegram(){
    setBusy(true);
    try {await api('/miniapp/claim','POST',{password});setPassword('');setClaim(false);const s:State=await api('/state');setState(s);const p=s.projects[0];if(p){setSelected(p.id);latest.current=p;}}
    catch(e){notify((e as Error).message);}finally{setBusy(false);}
  }
  function persist(){
    const snapshot=latest.current, rev=revision.current;
    if(!snapshot || rev===savedRevision.current) return queue.current;
    queue.current=queue.current.catch(()=>{}).then(async()=>{
      if(rev<=savedRevision.current) return;
      try{
        await api('/projects/'+snapshot.id,'PUT',snapshot);
        savedRevision.current=rev;
        if(revision.current===rev) setSaveState('Сохранено');
      }catch(e){setSaveState('Ошибка сохранения');notify((e as Error).message);throw e;}
    });
    return queue.current;
  }
  useEffect(()=>{
    if(revision.current===savedRevision.current) return;
    const t=window.setTimeout(()=>{void persist().catch(()=>{});},650);
    return ()=>window.clearTimeout(t);
  },[state?.projects]);
  function update(p:Project){
    p={...p,status:'draft',updatedAt:new Date().toISOString()};
    latest.current=p; revision.current++; setSaveState('Сохранение…');
    setState(s=>s?{...s,projects:s.projects.map(x=>x.id===p.id?p:x).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}:s);
  }
  async function selectProject(p:Project){
    try {await persist();}catch{return;}
    if(latest.current?.id===p.id) p=latest.current;
    latest.current=p;setSelected(p.id);localStorage.setItem('rich-selected',p.id);
    setDoc('main');setPreviewDoc('main');setPage('editor');setMobileNav(false);setAddOpen(false);
  }
  function changeBlock(id:string,patch:Partial<Block>){
    const p=latest.current;if(!p||!p[doc]) return;
    update({...p,[doc]:{...p[doc]!,blocks:p[doc]!.blocks.map(b=>b.id===id?{...b,...patch}:b)}});
  }
  function addBlock(type:BlockType){
    const p=latest.current;if(!p||!p[doc]) return;
    const b:Block={id:uid(),type};
    if(['heading','text','quote','list','code'].includes(type)) b.html=type==='list'?'Первый пункт':'';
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
  function format(command:string){
    if(!activeRef.current){notify('Выберите текстовый блок');return;}
    activeRef.current.focus();
    if(command==='link'){
      const url=prompt('URL ссылки (https://…)');
      if(!url||!/^https?:\/\//i.test(url))return;
      document.execCommand('createLink',false,url);
    }else document.execCommand(command);
    activeRef.current.dispatchEvent(new Event('input',{bubbles:true}));
  }
  async function createProject(){
    if(!name.trim())return;
    setBusy(true);
    try {await persist();const p=await api('/projects','POST',{name});setState(s=>s?{...s,projects:[p,...s.projects]}:s);setModal(null);setName('');await selectProject(p);}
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
      setResult('Опубликовано · message_id '+r.messageId);
    }catch(e){setResult('Ошибка: '+(e as Error).message);}finally{setBusy(false);}
  }
  const openNew=()=>{setName('');setModal('new');};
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
    <div className="main-shell">
      <header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)}><Menu size={21}/></button>
        <div className="crumb"><span>Студия</span><ChevronRight size={15}/><strong>{nav.find(n=>n[0]===page)?.[2]}</strong></div>
        <div className="top-actions"><span className={'connection '+(state?.telegram.configured?'connected':'')}><i/> {state?.telegram.configured?'Бот настроен':'Бот не подключён'}</span>
          {page==='editor'&&<button className="primary" onClick={openPublish} disabled={!project}><Send size={16}/> Опубликовать</button>}</div>
      </header>
      {page==='editor'&&project&&current&&<main className="workspace">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> РАБОЧАЯ ОБЛАСТЬ</div><h1>Редактор поста</h1><p>Создавайте и оформляйте Rich Messages для Telegram.</p></div>
          <div className="save-indicator"><Cloud size={17}/>{saveState}</div></div>
        <div className="editor-grid">
          <section className="editor-column">
            <div className="project-heading"><div className="project-heading-icon"><FileText size={19}/></div><div className="project-heading-text"><span>ТЕКУЩИЙ ПРОЕКТ</span><strong>{project.name}</strong></div>
              <button className="icon-btn" title="Переименовать проект" onClick={()=>{setName(project.name);setModal('rename');}}><MoreHorizontal size={21}/></button></div>
            <div className="doc-tabs">
              <button className={doc==='main'?'tab-active':''} onClick={()=>{setDoc('main');setPreviewDoc('main');}}><FileText size={16}/> Основной пост</button>
              <button className={doc==='ephemeral'?'tab-active':''} onClick={()=>{if(!project.ephemeral)createEphemeral();else{setDoc('ephemeral');setPreviewDoc('ephemeral');}}}><LockKeyhole size={16}/> Эфемерное</button>
            </div>
            <div className="editor-card">
              <div className="editor-card-head"><div><h2>{doc==='main'?'Содержимое поста':'Персональное сообщение'}</h2><p>{doc==='main'?'Редактируйте блоки и форматируйте текст':'Видно только пользователю, нажавшему кнопку'}</p></div>
                {doc==='ephemeral'&&<button className="icon-btn" title="Удалить эфемерное сообщение" onClick={deleteEphemeral}><Trash2 size={17}/></button>}</div>
              <div className="formatbar" onMouseDown={e=>e.preventDefault()}>
                {([[Bold,'bold','Жирный'],[Italic,'italic','Курсив'],[Underline,'underline','Подчёркнутый'],[Strikethrough,'strikeThrough','Зачёркнутый'],[Link2,'link','Ссылка']] as [React.ElementType,string,string][]).map(([Icon,cmd,label])=><button key={cmd} title={label} onClick={()=>format(cmd)}><Icon size={17}/></button>)}
                <span className="toolbar-sep"/><span className="toolbar-hint">Форматирование</span>
              </div>
              <div className="blocks">{current.blocks.map((b,i)=>{
                const Icon=meta[b.type].icon;
                return <div className="block" key={b.id}>
                  <div className="block-head"><div className="block-label"><GripVertical size={15} className="grip"/><Icon size={15}/><span>{meta[b.type].label}</span></div>
                    <div className="block-actions"><button title="Выше" disabled={i===0} onClick={()=>moveBlock(b.id,-1)}><ArrowUp size={14}/></button><button title="Ниже" disabled={i===current.blocks.length-1} onClick={()=>moveBlock(b.id,1)}><ArrowDown size={14}/></button><button title="Удалить блок" onClick={()=>removeBlock(b.id)}><Trash2 size={14}/></button></div></div>
                  {['heading','text','quote','list','code'].includes(b.type)&&<RichText block={b} onChange={html=>changeBlock(b.id,{html})} onFocus={()=>{}} activeRef={activeRef}/>}
                  {b.type==='list'&&<small className="field-note">Каждый пункт с новой строки</small>}
                  {b.type==='divider'&&<hr/>}
                  {['image','video','audio'].includes(b.type)&&<div className="media-field">
                    {b.src && <PrivateMedia src={b.src} kind={b.type as 'image'|'video'|'audio'} alt={b.caption||'Изображение'}/>}
                    <div className="media-controls"><label className="secondary small"><Upload size={15}/> Загрузить<input type="file" accept={b.type==='image'?'image/png,image/jpeg,image/webp':b.type==='video'?'video/mp4,video/webm':'audio/*'} onChange={e=>void uploadFile(b,e.target.files?.[0])}/></label>
                    <input placeholder="или URL файла" value={b.src?.startsWith('/media/')?'':b.src||''} onChange={e=>changeBlock(b.id,{src:e.target.value})}/></div>
                    <input placeholder="Подпись к медиа" value={b.caption||''} onChange={e=>changeBlock(b.id,{caption:e.target.value})}/>
                  </div>}
                  {b.type==='button'&&<div className="button-fields">
                    <input value={b.label||''} placeholder="Название кнопки" onChange={e=>changeBlock(b.id,{label:e.target.value})}/>
                    <select value={b.action||'url'} onChange={e=>changeBlock(b.id,{action:e.target.value as Block['action'],target:e.target.value==='ephemeral'?project.ephemeral?.id||'':'',url:'',replace:true})}><option value="url">URL-кнопка</option><option value="screen">Открыть другой экран</option><option value="ephemeral">Открыть эфемерное сообщение</option></select>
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
          <Preview project={project} projects={state?.projects||[]} doc={previewDoc} setDoc={setPreviewDoc}/>
        </div>
      </main>}
      {page==='projects'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> БИБЛИОТЕКА</div><h1>Проекты</h1><p>Все ваши посты в одном рабочем пространстве.</p></div><button className="primary" onClick={openNew}><Plus size={17}/> Новый проект</button></div>
        <div className="search"><Search size={17}/><input placeholder="Поиск проектов" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="project-cards">{state?.projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map((p,i)=><button className="project-card" key={p.id} onClick={()=>void selectProject(p)}><span className={'project-icon tone-'+i%4}><FileText size={21}/></span><strong>{p.name}</strong><small>{p.status==='published'?'Опубликован':'Черновик'} · {new Date(p.updatedAt).toLocaleDateString('ru-RU')}</small><ChevronRight size={17}/></button>)}</div></main>}
      {page==='history'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> ЖУРНАЛ</div><h1>Публикации</h1><p>История отправленных сообщений в Telegram.</p></div></div>
        <div className="list-panel">{state?.history.length?state.history.map(h=><div className="history-row" key={h.id}><Send size={18}/><div><strong>{state.projects.find(p=>p.id===h.projectId)?.name}</strong><small>Канал {h.chatId} · message_id {h.messageId}</small></div><time>{new Date(h.createdAt).toLocaleString('ru-RU')}</time></div>):<div className="empty"><History size={28}/><strong>Публикаций пока нет</strong><span>Опубликованные сообщения появятся здесь.</span></div>}</div></main>}
      {page==='settings'&&<main className="workspace secondary-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> ИНТЕГРАЦИИ</div><h1>Настройки</h1><p>Подключение Telegram Bot API.</p></div></div>
        <div className="settings-card"><div className="project-heading-icon"><Bot size={20}/></div><h2>Telegram-бот</h2><p>Токен хранится на сервере в переменной TELEGRAM_BOT_TOKEN файла .env. После изменения перезапустите сервер.</p>
        <div className="setting-status"><ShieldCheck size={17}/> {state?.telegram.configured?'Токен настроен на сервере':'Токен не настроен'}</div>
        <button className="secondary" disabled={busy} onClick={()=>void checkConnection(false)}>Проверить подключение</button>
        {state?.telegram.mode==='webhook'&&<button className="secondary" disabled={busy||!state.telegram.configured} onClick={()=>void setupWebhook()}>Установить webhook</button>}
        {state?.telegram.mode==='webhook'&&<button className="secondary" disabled={busy||!state.telegram.configured} onClick={()=>{setBusy(true);api('/telegram/miniapp','POST',{}).then(()=>setResult('Кнопка «Студия» добавлена в меню бота')).catch(e=>setResult(e.message)).finally(()=>setBusy(false));}}>Подключить Mini App к боту</button>}
        <label className="field">Канал<input value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@username или -100…"/></label>
        <button className="secondary" disabled={busy||!channel.trim()} onClick={()=>{localStorage.setItem('rich-channel',channel);void checkConnection(true);}}>Проверить права канала</button>
        {result&&<div className="result">{result}</div>}</div></main>}
      {!state&&<div className="loading">Загрузка студии…</div>}
    </div>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><div className="modal" role="dialog" aria-modal="true">
      <div className="modal-head"><h2>{modal==='new'?'Новый проект':modal==='rename'?'Переименовать проект':modal==='publish'?'Публикация в Telegram':'Справка'}</h2><button className="icon-btn" onClick={()=>setModal(null)}><X size={19}/></button></div>
      {(modal==='new'||modal==='rename')&&<><label className="field">Название проекта<input autoFocus value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void (modal==='new'?createProject():rename());}}/></label><button className="primary" disabled={!name.trim()||busy} onClick={()=>void (modal==='new'?createProject():rename())}>{modal==='new'?'Создать проект':'Сохранить'}</button></>}
      {modal==='publish'&&<><p>Отправьте основной пост в канал. Персональные сообщения будут доступны по связанным кнопкам.</p>
        <label className="field">Проект<select value={selected} onChange={e=>{const p=state?.projects.find(x=>x.id===e.target.value);if(p)void selectProject(p);}}>{state?.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field">ID или username канала<input value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@username или -100…"/></label>
        <div className="publish-summary"><Eye size={16}/> {project?.main.blocks.length} блоков · {project?.ephemeral?'с эфемерным сообщением':'без эфемерного сообщения'}</div>
        <div className="publish-preview"><strong>Предпросмотр публикации</strong>{project?.main.blocks.slice(0,4).map(b=>b.type==='image'&&b.src?<PrivateMedia key={b.id} src={b.src}/>:b.html?<div key={b.id} dangerouslySetInnerHTML={{__html:cleanHtml(b.html)}}/>:null)}</div>
        {!state?.telegram.configured&&<div className="warning"><AlertCircle size={16}/> Настройте TELEGRAM_BOT_TOKEN в .env</div>}
        <div className="modal-actions"><button className="secondary" disabled={busy||!channel.trim()} onClick={()=>void checkConnection(true)}>Проверить канал</button><button className="primary" disabled={busy||!channel.trim()||!state?.telegram.configured} onClick={()=>void publishPost()}><Send size={16}/> {busy?'Отправка…':'Опубликовать'}</button></div>
        {result&&<div className="result">{result}</div>}</>}
      {modal==='help'&&<p>Создайте проект, добавьте блоки и свяжите кнопку с эфемерным сообщением. Настройте токен в файле .env, затем добавьте бота в администраторы канала. Подробности находятся в README.md.</p>}
    </div></div>}
    {notice&&<div className="toast"><AlertCircle size={16}/>{notice}</div>}
    {claim&&<div className="modal-backdrop"><div className="modal"><h2>Привязать Telegram</h2><p>Введите пароль студии для доступа из этого аккаунта Telegram.</p><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Пароль студии"/><button className="primary" disabled={busy||!password} onClick={()=>void claimTelegram()}>Привязать</button></div></div>}
  </div>;
}
function Preview({project,projects,doc,setDoc}:{project:Project;projects:Project[];doc:Doc;setDoc:(d:Doc)=>void}){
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
        if(b.type==='video'||b.type==='audio')return b.src?<PrivateMedia key={b.id} src={b.src} kind={b.type}/>:null;
        if(b.type==='button')return <button key={b.id} className="bubble-button" onClick={()=>{if(b.action==='screen'&&b.target){setScreen(b.target);setScreenEphemeral(false);}else if(b.action==='ephemeral'&&shown?.ephemeral){if(screen)setScreenEphemeral(true);else setDoc('ephemeral');}else if(b.action==='url'&&b.url&&/^https?:\/\//i.test(b.url))window.open(b.url,'_blank','noopener,noreferrer');}}>{b.label||'Кнопка'} {b.action!=='url'?<ChevronRight size={14}/>:<ExternalLink size={13}/>}</button>;
        if(b.type==='divider')return <hr key={b.id}/>;
        const Tag=b.type==='heading'?'h3':b.type==='quote'?'blockquote':b.type==='code'?'pre':'div';
        return <Tag key={b.id} className={'bubble-'+b.type} dangerouslySetInnerHTML={{__html:cleanHtml(b.html||'')}}/>;
      })}<div className="bubble-time">12:45 <Check size={13}/><Check size={13}/></div></div>
    </div>
    <div className="preview-foot"><Smartphone size={15}/> Приближённый вид в Telegram</div>
  </div>
  <div className="privacy-note"><span><ShieldCheck size={19}/></span><div><strong>Приватный ответ</strong><p>Эфемерное сообщение увидит только пользователь, нажавший кнопку.</p></div></div>
  </aside>;
}
createRoot(document.getElementById('root')!).render(<App/>);
