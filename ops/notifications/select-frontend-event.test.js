'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {select,verifyPublic}=require('./select-frontend-event');
const data='data/public/catalog.json', month='content/change-log/2026-11.md';
test('公開差分を確認したProductionのみ30番、重複する50番は送らない',()=>{assert.deepEqual(select('main','success',[data,month],true,true),{code:'catalog.content.published',status:'success'});assert.deepEqual(select('main','success',[data,month],true,false),{code:'deploy.production.completed',status:'warning'});assert.equal(select('staging','success',[data,month],true),null);assert.equal(select('main','success',[data],true),null);});
test('コード変更と失敗は40/50番',()=>{assert.equal(select('staging','success',['layouts/a.html'],true).code,'deploy.staging.completed');assert.equal(select('main','failure',[data],true).status,'failure');assert.equal(select('main','success',[],false).code,'deploy.production.completed');});
test('公開HTMLの一致・不一致を確認',async()=>{const u='https://abc123.yurulink-frontend.pages.dev/';const ok=async()=>({ok:true,text:async()=>'<html>same</html>'});assert.equal(await verifyPublic([month],u,ok),true);assert.equal(await verifyPublic([month],u,async url=>({ok:true,text:async()=>String(url)})),false);assert.equal(await verifyPublic([month],'https://evil.test/',ok),false);});
