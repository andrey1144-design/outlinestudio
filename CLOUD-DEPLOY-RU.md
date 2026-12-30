# GitHub + Cloudflare

Исходники хранятся в GitHub. Cloudflare Workers обслуживает интерфейс и API, D1 хранит проекты и историю, R2 хранит загруженные медиа. Для Telegram используется webhook. Локальный режим Node.js по-прежнему доступен.

## 1. GitHub

Создайте пустой репозиторий на GitHub. Распакуйте проект, откройте PowerShell в его папке и выполните команды. Подставьте адрес своего репозитория вместо OWNER/REPOSITORY.

```powershell
git init
git add .
git status
git commit -m "Add Rich Post Studio"
git branch -M main
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
```

Перед коммитом убедитесь, что в списке нет .env, .dev.vars, data и node_modules. Они исключены через .gitignore. Если origin уже существует, проверьте его командой `git remote -v`.

## 2. Cloudflare

Установите Node.js 22.13+ и выполните

```powershell
npm.cmd ci
npx.cmd wrangler login
npx.cmd wrangler d1 create rich-post-studio
npx.cmd wrangler r2 bucket create rich-post-studio-media
```

Скопируйте database_id из вывода команды D1 в поле database_id файла wrangler.jsonc вместо REPLACE_WITH_D1_DATABASE_ID. Это идентификатор ресурса, его можно хранить в GitHub. Зафиксируйте изменение в Git и отправьте его на GitHub.

```powershell
npm.cmd run cloud:migrate
npm.cmd run cloud:deploy
```

Cloudflare выдаст адрес вида https://rich-post-studio.<subdomain>.workers.dev. До настройки пароля панель закрыта. D1 и R2 имеют собственные лимиты и условия тарификации. Проверьте их в панели Cloudflare перед включением ресурсов.

## 3. Секреты

Создайте длинные случайные значения для пароля и webhook secret. Например, выполните эту команду дважды и сохраните результаты в безопасном месте.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Введите значения в интерактивных запросах

```powershell
npx.cmd wrangler secret put STUDIO_PASSWORD
npx.cmd wrangler secret put TELEGRAM_BOT_TOKEN
npx.cmd wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

Для входа в браузере используйте имя `studio` и значение STUDIO_PASSWORD. Токен бота выдаёт BotFather. Не добавляйте секреты в GitHub или wrangler.jsonc. Пароль должен содержать не менее 16 ASCII-символов.

## 4. Webhook Telegram

В локальном файле .env укажите TELEGRAM_BOT_TOKEN, тот же TELEGRAM_WEBHOOK_SECRET и PUBLIC_WEBHOOK_URL с полным адресом Worker и путём /telegram/webhook. Затем выполните

```powershell
npm.cmd run webhook:setup
```

Команда меняет webhook бота в Telegram. Остановите локальный polling этого бота. Добавьте бота в администраторы канала с правом публикации. Откройте панель по HTTPS, проверьте канал и опубликуйте тестовый пост.

## 5. Автоматический деплой из GitHub

В Cloudflare Dashboard откройте Workers & Pages, выберите Worker rich-post-studio и подключите GitHub в разделе Builds. Выберите репозиторий и ветку main. Укажите build command `npm run cloud:build` и deploy command `npx wrangler deploy`. Имя Worker должно совпадать с name в wrangler.jsonc. Секреты задаются в Settings → Variables and Secrets для Worker.

При изменении схемы БД сначала примените новые миграции командой `npm.cmd run cloud:migrate`. Деплой кода сам по себе миграции не запускает.

## Ограничения

Облачная база начинается с тестового проекта. Локальная база SQLite и локальные загрузки автоматически не переносятся. Ранее опубликованные локальным сервером кнопки требуют переноса истории и сопоставлений либо повторной публикации через облачную студию.

GitHub хранит код и встроенную обложку. Пользовательские загрузки сохраняются в R2, проекты — в D1. Доступ к панели и медиа защищён паролем. Для публичного многопользовательского сервиса потребуется отдельная система авторизации и ограничения запросов.

Официальные инструкции

- [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Cloudflare D1](https://developers.cloudflare.com/d1/)
- [Cloudflare R2](https://developers.cloudflare.com/r2/)
