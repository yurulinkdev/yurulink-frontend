'use strict';
const {execFileSync}=require('node:child_process');
const {appendFileSync}=require('node:fs');
const CATALOG='data/public/catalog.json';
const isMonth=path=>/^content\/change-log\/\d{4}-\d{2}\.md$/.test(path);
function select(branch,status,paths,push,verifiedPublic=false) {
  if (!['main','staging'].includes(branch)) return null;
  const code=branch==='main'?'deploy.production.completed':'deploy.staging.completed';
  if (status!=='success') return {code,status:'failure'};
  if (!push || !paths.length || !paths.every(p=>p===CATALOG||isMonth(p))) return {code,status:'success'};
  if (branch==='main' && paths.includes(CATALOG) && paths.some(isMonth)) {
    return verifiedPublic?{code:'catalog.content.published',status:'success'}:{code,status:'warning'};
  }
  return null; // データのみの正常更新は60番に集約。5分ごとの大量通知を避ける。
}
async function verifyPublic(paths,deployment,request=fetch) {
  // Pagesの対象SHAに紐づくURLと公開ホストで同じ月別ページを確認する。
  let u;
  try { u=new URL(deployment); } catch { return false; }
  if (u.protocol!=='https:' || !/^[a-z0-9-]+\.yurulink-frontend\.pages\.dev$/.test(u.hostname) || u.port || u.username || u.password || u.pathname!=='/' || u.search || u.hash) return false;
  try {
    for(const p of paths.filter(isMonth)) {
      const month=p.slice('content/change-log/'.length,-3);
      const options={redirect:'error',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(15000)};
      const [a,b]=await Promise.all([request(new URL('/change-log/'+month+'/',u),options),request('https://www.yurulink.com/change-log/'+month+'/',options)]);
      if (!a.ok || !b.ok) return false;
      const [left,right]=await Promise.all([a.text(),b.text()]);
      if (!left || left!==right) return false;
    }
    return true;
  } catch {return false;}
}
async function main(env=process.env) {
  const push=env.GITHUB_EVENT_NAME==='push';
  let paths=[];
  if (push && env.VERIFY_STATUS==='success' && /^[a-f0-9]{40}$/.test(env.BEFORE_SHA||'') && !/^0+$/.test(env.BEFORE_SHA)) {
    try { paths=execFileSync('git',['diff','--name-only','-z',env.BEFORE_SHA,'HEAD','--'],{encoding:'utf8'}).split('\0').filter(Boolean); }
    catch { console.log('差分未確認: デプロイ検証通知のみ'); }
  }
  const wantsPublic=env.GITHUB_REF_NAME==='main' && paths.includes(CATALOG) && paths.some(isMonth) && paths.every(p=>p===CATALOG||isMonth(p));
  const verified=wantsPublic && await verifyPublic(paths,env.PRODUCTION_DEPLOYMENT_URL);
  const result=select(env.GITHUB_REF_NAME,env.VERIFY_STATUS,paths,push,verified);
  if (result) appendFileSync(env.GITHUB_OUTPUT,'code='+result.code+'\nstatus='+result.status+'\n');
  else console.log('データのみの正常更新: Frontend通知なし');
}
module.exports={select,verifyPublic};
if(require.main===module) main().catch(()=>{console.error('通知イベント選択失敗');process.exitCode=1;});
