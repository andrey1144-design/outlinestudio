import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

test('Локальный редактор и приватная цепочка Telegram', async () => {
  const temp=await mkdtemp(resolve(tmpdir(),'rich-studio-test-'));
  process.env.STUDIO_DATA_DIR=temp;
  process.env.NODE_ENV='test';
  process.env.TELEGRAM_BOT_TOKEN='123:test-token';
  const {app}=await import('../server/index.js');
  const {db}=await import('../server/db.js');
  const {processUpdate,handleCallback}=await import('../server/telegram.js');
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',r));
  const address=server.address();
  assert(address && typeof address!=='string');
  const base='http://127.0.0.1:'+address.port;
  const realFetch=globalThis.fetch;
  const calls:{method:string;body:any}[]=[];
  let failSend=false;
  globalThis.fetch=async (input,init)=>{
    const url=String(input);
    if(!url.startsWith('https://api.telegram.org/')) return realFetch(input,init);
    const method=url.split('/').at(-1)!;
    const body=init?.body instanceof FormData?init.body:JSON.parse(String(init?.body||'{}'));
    calls.push({method,body});
    const result=method==='getMe'?{id:42,username:'test_bot'}:
      method==='getChat'?{id:-1001234567890,type:'channel',title:'Test'}:
      method==='getChatMember'?{status:'administrator',can_post_messages:true}:
      method==='sendRichMessage'?('ephemeral_message_parameters' in body?{ephemeral_message_id:77}:{chat:{id:-1001234567890},message_id:12}):true;
    return Response.json(failSend && method==='sendRichMessage'?{ok:false,error_code:403,description:'Forbidden'}:{ok:true,result});
  };
  const request=async(path:string,method='GET',body?:unknown)=>{
    const form=body instanceof FormData;
    return realFetch(base+'/api'+path,{method,headers:{'X-Studio-Request':'1',...(!form&&body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:form?body:JSON.stringify(body)});
  };
  try {
    const initial=await (await request('/state')).json() as any;
    assert.equal(initial.projects.length,2);
    const compact=await (await request('/state?compact=1')).json() as any;
    assert(compact.projects.some((p:any)=>p.main.blocks.length===0));
    const created=await (await request('/projects','POST',{name:'Тест'})).json() as any;
    assert.equal(created.name,'Тест');
    const form=new FormData();
    form.append('file',new Blob([new Uint8Array(await readFile('assets/cover.png'))],{type:'image/png'}),'cover.png');
    const uploaded=await (await request('/media','POST',form)).json() as any;
    assert.match(uploaded.src,/^\/media\//);
    assert.equal((await realFetch(base+uploaded.src)).status,200);
    const epId=randomUUID();
    created.main.blocks=[
      {id:randomUUID(),type:'heading',html:'<b>Привет</b>'},
      {id:randomUUID(),type:'image',src:uploaded.src},
      {id:randomUUID(),type:'button',label:'Открыть',action:'ephemeral',target:epId,replace:true}
    ];
    created.ephemeral={id:epId,blocks:[
      {id:randomUUID(),type:'text',html:'Личный ответ'},
      {id:randomUUID(),type:'button',label:'Ещё',action:'ephemeral',target:epId,replace:true}
    ]};
    assert.equal((await request('/projects/'+created.id,'PUT',created)).status,200);
    const reopened=await (await request('/projects/'+created.id)).json() as any;
    assert.equal(reopened.ephemeral.id,epId);
    assert.equal(reopened.main.blocks[1].src,uploaded.src);
    assert.equal((await request('/telegram/check','POST',{chatId:'@test_channel'})).status,200);
    const publication=await (await request('/publish','POST',{projectId:created.id,chatId:'@test_channel'})).json() as any;
    const synced=await request('/sync','POST',{publicationId:publication.id});
    assert.equal(synced.status,200);
    assert(calls.some(c=>c.method==='editMessageText'));
    const editBody=calls.find(c=>c.method==='editMessageText')!.body;
    const markup=editBody instanceof FormData?JSON.parse(String(editBody.get('reply_markup'))):editBody.reply_markup;
    assert.deepEqual(markup,{inline_keyboard:[]});
    assert.equal(publication.messageId,12);
    const send=calls.find(c=>c.method==='sendRichMessage')!;
    assert(send.body instanceof FormData);
    const rich=JSON.parse(send.body.get('rich_message') as string);
    assert.equal(rich.blocks[0].text.type,'bold');
    assert.equal(rich.blocks[1].photo.media,'attach://file0');
    assert.equal(rich.blocks[2].type,'paragraph');
    assert.equal(rich.blocks[2].text[0].type,'button');
    const data=rich.blocks[2].text[0].button.callback_data;
    assert.match(data,/^rp:[0-9a-f]{32}$/);
    const query={id:'query1',from:{id:123},data,message:{chat:{id:-1001234567890},message_id:12}};
    calls.length=0;
    await processUpdate({update_id:100,callback_query:query});
    assert.deepEqual(calls.map(c=>c.method),['answerCallbackQuery','sendRichMessage']);
    assert.deepEqual(calls[1].body.ephemeral_message_parameters,{callback_query_id:'query1',replace_callback_query_message:true});
    assert.equal(calls[1].body.chat_id,undefined);
    await processUpdate({update_id:100,callback_query:query});
    assert.equal(calls.length,2);
    const nested=(db.prepare('SELECT data FROM CallbackMappings WHERE buttonId=?').get(created.ephemeral.blocks[1].id) as any).data;
    calls.length=0;
    await handleCallback({id:'query2',from:{id:999},data:nested,message:{chat:{id:-1001234567890},ephemeral_message_id:77}});
    assert.deepEqual(calls.map(c=>c.method),['answerCallbackQuery']);
    calls.length=0;
    await handleCallback({id:'query3',from:{id:123},data:nested,message:{chat:{id:-1001234567890},ephemeral_message_id:77}});
    assert.equal(calls[1].method,'editEphemeralMessageText');
    assert.equal(calls[1].body.ephemeral_message_id,77);
    assert.equal(calls[1].body.receiver_user_id,123);
    const screen=await (await request('/projects','POST',{name:'Второй экран'})).json() as any;
    const screenButton={id:randomUUID(),type:'button',label:'Экран',action:'screen',target:screen.id};
    reopened.main.blocks.push(screenButton);
    assert.equal((await request('/projects/'+created.id,'PUT',reopened)).status,200);
    const screenData=(db.prepare('SELECT data FROM CallbackMappings WHERE buttonId=?').get(screenButton.id) as any).data;
    calls.length=0;
    await handleCallback({...query,id:'screen-query',data:screenData});
    assert.equal(calls[1].body.ephemeral_message_parameters.replace_callback_query_message,true);
    assert.equal((db.prepare('SELECT projectId FROM ViewOrigins WHERE ephemeralId=77 AND userId=123').get() as any).projectId,screen.id);
    calls.length=0;failSend=true;
    await processUpdate({update_id:101,callback_query:{...query,id:'query4'}});
    assert.equal((db.prepare('SELECT state FROM Updates WHERE id=101').get() as any).state,'failed');
    assert.equal(calls.filter(c=>c.method==='sendRichMessage').length,1);
    assert.equal(calls[1].body.chat_id,undefined);
    assert.equal((await request('/publish','POST',{projectId:created.id,chatId:'@test_channel'})).status,502);
    const invalid=structuredClone(reopened);
    invalid.main.blocks[2].target=randomUUID();
    assert.equal((await request('/projects/'+created.id,'PUT',invalid)).status,400);
    const bad=await realFetch(base+'/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    assert.equal(bad.status,403);
    process.env.TELEGRAM_MODE='webhook';process.env.TELEGRAM_WEBHOOK_SECRET='test-secret';
    const webhook=await realFetch(base+'/telegram/webhook',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"update_id":200}'});
    assert.equal(webhook.status,403);
    const accepted=await realFetch(base+'/telegram/webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':'test-secret'},body:'{"update_id":200}'});
    assert.equal(accepted.status,200);
    const state=await (await request('/state')).json() as any;
    assert.equal(state.history.length,1);
    assert.equal(state.projects.find((p:any)=>p.id===created.id).status,'published');
  } finally {
    globalThis.fetch=realFetch;
    server.closeAllConnections();
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));
    db.close();
    // Remove only the uniquely created directory under the OS temporary directory.
    if(dirname(resolve(temp))===resolve(tmpdir()) && resolve(temp).startsWith(resolve(tmpdir(),'rich-studio-test-')))
      await rm(temp,{recursive:true,force:true});
  }
});
