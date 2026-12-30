import test from 'node:test';
import assert from 'node:assert/strict';
import { richButtonRow } from '../shared/button-layout.js';

test('Кнопки остаются в тексте и сохраняют действия и порядок',()=>{
  const first={text:'Далее',callback_data:'rp:123'};
  const second={text:'Сайт',url:'https://example.com'};
  assert.deepEqual(richButtonRow([first,second]),{
    type:'paragraph',
    text:[{type:'button',button:first},' ',{type:'button',button:second}]
  });
});
