'use strict';
const config=require('./routes.json');
const {resolve}=require('./notify-discord.js');
const expected=['catalog.content.published','deploy.staging.completed','deploy.production.completed','ops.cloudflare.inventory.completed'];
if (JSON.stringify(Object.keys(config.events))!==JSON.stringify(expected)) throw Error('直接通知対象が不正');
let order=0;
for (const code of expected) {
  const route=resolve(code);
  if (!route || route.order<=order) throw Error('イベント順または設定不正');
  order=route.order;
}
console.log('直接通知ルート検査成功: '+expected.length);
