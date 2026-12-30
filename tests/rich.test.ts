import test from 'node:test';
import assert from 'node:assert/strict';
import { richText } from '../shared/rich.js';
import { extraBlock, extraFields, listItems } from '../shared/blocks.js';
import type { Block } from '../shared/model.js';

test('Премиум-эмодзи и форматирование преобразуются в RichText',()=>{
  assert.deepEqual(richText('<b>Текст</b><span data-emoji-id="123456">🙂</span>'),[
    {type:'bold',text:'Текст'},{type:'custom_emoji',custom_emoji_id:'123456',alternative_text:'🙂'}
  ]);
  assert.deepEqual(richText('<span data-spoiler>Секрет</span>'),{type:'spoiler',text:'Секрет'});
  assert.deepEqual(richText('<span data-rich-type="date_time" data-rich-value="1700000000">Дата</span>'),
    {type:'date_time',text:'Дата',unix_time:1700000000,date_time_format:'wDt'});
  assert.deepEqual(richText('<a href="javascript:alert(1)">текст</a>'),'текст');
});
test('Дополнительные блоки и ограничения',()=>{
  const b:Block={id:'x',type:'table'};
  extraFields({type:'table',rows:[['A','B'],['1','2']],striped:true},b);
  assert.deepEqual(extraBlock(b),{type:'table',is_bordered:true,is_striped:true,cells:[[{text:'A',is_header:true},{text:'B',is_header:true}],[{text:'1'},{text:'2'}]]});
  assert.throws(()=>extraFields({type:'map',latitude:91},{id:'x',type:'map'}));
  assert.deepEqual(listItems(['[x] Да'],{id:'x',type:'list',checklist:true})[0],{has_checkbox:true,is_checked:true,blocks:[{type:'paragraph',text:'Да'}]});
});
