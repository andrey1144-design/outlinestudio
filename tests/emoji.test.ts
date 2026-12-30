import test from 'node:test';
import assert from 'node:assert/strict';
import { emojiNodes, applyEmojiAlternatives, emojiDeliveryWarning } from '../shared/emoji.js';

test('Альтернативы берутся из Telegram и проверяются после отправки',()=>{
  const message={blocks:[{text:[{type:'custom_emoji',custom_emoji_id:'123',alternative_text:'🙂'},
    {type:'custom_emoji',custom_emoji_id:'123',alternative_text:'🙂'}]}]};
  applyEmojiAlternatives(message,new Map([['123','😀']]));
  assert.equal(emojiNodes(message)[0].alternative_text,'😀');
  assert.equal(emojiDeliveryWarning(message,message),'');
  assert.match(emojiDeliveryWarning(message,{blocks:[{text:emojiNodes(message)[0]}]}),/1 из 2/);
  assert.throws(()=>applyEmojiAlternatives(message,new Map()));
});
