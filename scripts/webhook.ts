import 'dotenv/config';
import { telegram } from '../server/telegram.js';
const action=process.argv[2];
try {
  if(action==='set'){
    const url=new URL(process.env.PUBLIC_WEBHOOK_URL||'');
    const secret=process.env.TELEGRAM_WEBHOOK_SECRET||'';
    if(url.protocol!=='https:' || !/^[A-Za-z0-9_-]{1,256}$/.test(secret))
      throw new Error('Нужны HTTPS PUBLIC_WEBHOOK_URL и корректный TELEGRAM_WEBHOOK_SECRET');
    await telegram('setWebhook',{url:url.toString(),secret_token:secret,allowed_updates:['callback_query','message']});
    console.log('Webhook установлен.');
  } else if(action==='remove'){
    await telegram('deleteWebhook');
    console.log('Webhook отключён.');
  } else throw new Error('Укажите set или remove');
} catch(e) {
  console.error(e instanceof Error?e.message:'Ошибка настройки webhook');
  process.exitCode=1;
}
