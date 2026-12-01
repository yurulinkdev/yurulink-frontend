'use strict';
const fs = require('node:fs');
const path = require('node:path');
const config = JSON.parse(fs.readFileSync(path.join(__dirname,'routes.json'),'utf8'));
const statuses = {success:'成功',failure:'失敗',warning:'要確認',info:'情報'};
const id = v => typeof v === 'string' && /^[1-9][0-9]{14,19}$/.test(v);

function resolve(code) {
  if (config.schema_version !== 1 || !Object.hasOwn(config.events,code || '')) throw Error('未知の通知イベント');
  const route = config.events[code];
  const forum = config.forums[route.forum];
  if (!route.enabled) return null;
  if (!id(route.thread_id) || !id(forum?.forum_id) || !/^DISCORD_WEBHOOK_(DEVELOPMENT|ANALYTICS)_URL$/.test(forum.webhook_secret)) throw Error('通知先設定不正');
  return {...route,...forum};
}
function webhookURL(secret) {
  let u;
  try { u = new URL(secret); } catch { throw Error('Webhook URL不正'); }
  if (u.protocol !== 'https:' || u.host !== 'discord.com' || u.username || u.password || u.search || u.hash ||
      !/^\/api\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/.test(u.pathname)) throw Error('Webhook URL不正');
  return u;
}
function payload(route,code,status,env) {
  if (!Object.hasOwn(statuses,status)) throw Error('未知の通知状態');
  if (!['staging','main'].includes(env.GITHUB_REF_NAME) ||
      env.GITHUB_REPOSITORY !== 'yurulinkdev/yurulink-frontend' ||
      !/^[0-9]+$/.test(env.GITHUB_RUN_ID || '') || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '')) throw Error('実行識別子不正');
  const label = env.GITHUB_REF_NAME === 'main' ? 'Production/main' : 'Staging';
  const lines = ['YuruLink｜'+route.description+'：'+statuses[status], '環境: '+label, 'イベント: '+code,
    'SHA: '+env.GITHUB_SHA.slice(0,12),
    'https://github.com/yurulinkdev/yurulink-frontend/actions/runs/'+env.GITHUB_RUN_ID];
  if (code === 'deploy.production.completed' && status === 'warning') lines.push('公開ホストと対象デプロイの月別更新履歴の一致を確認できませんでした。');
  if (code === 'catalog.content.published') lines.push('https://www.yurulink.com/change-log/');
  return {content:lines.join('\n'),allowed_mentions:{parse:[]}};
}
async function deliver(route,secret,body,request=fetch) {
  const u = webhookURL(secret);
  async function send(url,opts) {
    try { return await request(url,{...opts,redirect:'error',signal:AbortSignal.timeout(15000)}); }
    catch { throw Error('Discord通信失敗（配送状態不明の場合は自動再送しない）'); }
  }
  const metadata = await send(u,{method:'GET'});
  if (metadata.status !== 200) throw Error('Webhook所属確認失敗 HTTP '+metadata.status);
  let meta;
  try { meta = await metadata.json(); } catch { throw Error('Webhook応答形式不正'); }
  if (meta.channel_id !== route.forum_id) throw Error('Webhook所属フォーラム不一致');
  const destination = new URL(u);
  destination.searchParams.set('thread_id',route.thread_id);
  destination.searchParams.set('wait','true');
  const response = await send(destination,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if (response.status !== 200) throw Error('Discord配送失敗 HTTP '+response.status);
  let message;
  try { message = await response.json(); } catch { throw Error('Discord配送応答形式不正'); }
  if (message.channel_id !== route.thread_id || !id(message.id)) throw Error('Discord配送先またはメッセージID不一致');
  return message.id;
}
async function main(env=process.env,request=fetch) {
  const code=env.YURULINK_EVENT_CODE, route=resolve(code);
  if (!route || env.DISCORD_DIRECT_ENABLED === 'false') { console.log('Discord直接通知停止'); return 'disabled'; }
  const secret=env[route.webhook_secret];
  if (!secret) { console.log('Discord直接通知未設定: '+route.webhook_secret); return 'unconfigured'; }
  const body=payload(route,code,env.YURULINK_EVENT_STATUS,env);
  const messageId=await deliver(route,secret,body,request);
  console.log('Discord配送成功: '+code+' message_id='+messageId);
  return 'delivered';
}
module.exports={resolve,webhookURL,payload,deliver,main};
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode=1; });
