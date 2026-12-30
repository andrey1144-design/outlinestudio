import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../cloud/index.js';

test('Личные экраны переключаются без браузерной ссылки в одном сообщении', async () => {
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync('cloud/schema.sql','utf8'));
  const prepare=(sql:string)=>{
    const statement=db.prepare(sql);
    let args:any[]=[];
    return {
      bind(...values:any[]){args=values;return this;},
      async first(){return statement.get(...args)??null;},
      async all(){return {results:statement.all(...args)};},
      async run(){return statement.run(...args);}
    };
  };
  const env={DB:{prepare},STUDIO_PASSWORD:'test-password-123456',TELEGRAM_BOT_TOKEN:'test-token',TELEGRAM_WEBHOOK_SECRET:'test-secret',ASSETS:{fetch:async()=>new Response()}};
  const a=crypto.randomUUID(),b=crypto.randomUUID(),ab=crypto.randomUUID(),ba=crypto.randomUUID();
  const make=(id:string,label:string,button:string,target:string)=>({
    id,name:label,browserLinks:false,main:{id:crypto.randomUUID(),blocks:[
      {id:crypto.randomUUID(),type:'text',html:label},
      {id:button,type:'button',label:'Перейти',action:'screen',target}
    ]}
  });
  for(const p of [make(a,'Первый',ab,b),make(b,'Второй',ba,a)]){
    db.prepare('INSERT INTO projects VALUES(?,?,?)').run(p.id,JSON.stringify(p),'2026-01-01');
  }
  const mapping=(button:string)=>'rp:'+button.replaceAll('-','');
  db.prepare('INSERT INTO callbacks VALUES(?,?,?,?)').run(mapping(ab),a,ab,b);
  db.prepare('INSERT INTO callbacks VALUES(?,?,?,?)').run(mapping(ba),b,ba,a);
  db.prepare('INSERT INTO publications VALUES(?,?,?,?,?)').run(crypto.randomUUID(),a,'-100123',10,'2026-01-01');
  const calls:{method:string,body:any}[]=[];
  const original=globalThis.fetch;
  globalThis.fetch=async (input,init)=>{
    const method=String(input).split('/').pop()!;
    calls.push({method,body:JSON.parse(String(init?.body))});
    return Response.json({ok:true,result:method==='sendRichMessage'?{ephemeral_message_id:55}:true});
  };
  const click=async (id:number,data:string,ephemeral=false)=>{
    const response=await worker.fetch(new Request('https://example.test/telegram/webhook',{
      method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-secret'},
      body:JSON.stringify({update_id:id,callback_query:{id:String(id),from:{id:123},data,
        message:{chat:{id:-100123},message_id:10,...(ephemeral?{ephemeral_message_id:55}:{})}}})
    }),env as any);
    assert.equal(response.status,200);
  };
  try{
    await click(1,mapping(ab));
    const sent=calls.find(c=>c.method==='sendRichMessage')!;
    assert.equal(sent.body.ephemeral_message_parameters.replace_callback_query_message,true);
    const next=sent.body.reply_markup.inline_keyboard[0][0];
    assert.equal(next.url,undefined);
    assert.match(next.callback_data,new RegExp('^'+mapping(ba)+':[0-9a-f]{8}$'));
    assert.match(JSON.stringify(sent.body.rich_message),/Второй/);
    await click(2,next.callback_data,true);
    const edited=calls.find(c=>c.method==='editEphemeralMessageText')!;
    assert.equal(edited.body.ephemeral_message_id,55);
    assert.match(JSON.stringify(edited.body.rich_message),/Первый/);
    const back=edited.body.reply_markup.inline_keyboard[0][0].callback_data;
    await click(3,back,true);
    assert.equal(calls.filter(c=>c.method==='sendRichMessage').length,1);
    assert.equal(calls.filter(c=>c.method==='editEphemeralMessageText').length,2);
    assert.equal(calls.filter(c=>c.method==='answerCallbackQuery').length,3);
    assert.equal((db.prepare('SELECT project_id FROM view_origins').get() as any).project_id,b);
  }finally{globalThis.fetch=original;db.close();}
});
