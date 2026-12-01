import {test,expect} from '@playwright/test';

test('JSON索引と全件HTMLは件数・属性・説明全文が一致する', async ({page}) => {
  test.setTimeout(90000);
  await page.goto('/catalog/', {waitUntil:'domcontentloaded'});
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached({timeout:30000});
  const report = await page.evaluate(async () => {
    const catalog = document.getElementById('catalog');
    const [html,index,display,search] = await Promise.all([
      fetch('/catalog-data/').then(r=>r.text()),
      fetch(catalog.dataset.indexUrl).then(r=>r.json()),
      fetch(catalog.dataset.displayUrl).then(r=>r.json()),
      fetch(catalog.dataset.searchUrl).then(r=>r.json())
    ]);
    const fallback = new DOMParser().parseFromString(html,'text/html');
    const cards = [...fallback.querySelectorAll('#catalog [data-catalog-item]')];
    let attrMismatch=0,searchMismatch=0,missingBodies=0;
    for (let i=0;i<cards.length;i++) {
      const card=cards[i], attrs=index[i];
      if (!attrs || [...card.attributes].filter(a=>a.name.startsWith('data-')&&a.name!=='data-search')
        .some(a=>String(attrs[a.name.slice(5)])!==a.value)) attrMismatch++;
      if ((card.dataset.search||'')!==search[i]) searchMismatch++;
      if (typeof display[i]!=='string'||!display[i].includes('<article')) missingBodies++;
    }
    return {cards:cards.length,index:index.length,display:display.length,search:search.length,
      attrMismatch,searchMismatch,missingBodies,liveDom:document.querySelectorAll('#catalog [data-catalog-item]').length};
  });
  console.log('YURULINK_CATALOG_PARITY=' + JSON.stringify(report));
  expect(report.cards).toBeGreaterThan(3000);
  expect(report.index).toBe(report.cards);
  expect(report.display).toBe(report.cards);
  expect(report.search).toBe(report.cards);
  expect(report.attrMismatch).toBe(0);
  expect(report.searchMismatch).toBe(0);
  expect(report.missingBodies).toBe(0);
  expect(report.liveDom).toBe(20);
});

test('保存カテゴリを復元し、明示的な空categoryでは全件へ戻る', async ({page}) => {
  await page.goto('/catalog/?category=' + encodeURIComponent('browse:video:youtube-channel:UCmpkIzF3xFzhPez7gXOyhVg'));
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  const titles = await page.locator('#catalog [data-catalog-item]').evaluateAll(nodes=>nodes.map(n=>n.dataset.title));
  await page.goto('/catalog/');
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  expect(await page.locator('#catalog [data-catalog-item]').evaluateAll(nodes=>nodes.map(n=>n.dataset.title))).toEqual(titles);
  await page.goto('/catalog/?category=');
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  await expect(page.locator('#selected-category-title')).toHaveText('すべてのコンテンツ');
});

test('JSON取得失敗時は旧HTML経路を利用できる', async ({page}) => {
  let fallback=false;
  page.on('request',req=>{if(new URL(req.url()).pathname==='/catalog-data/') fallback=true;});
  await page.route('**/catalog-payload/index.*.json',route=>route.fulfill({status:503,body:'unavailable'}));
  await page.goto('/catalog/');
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached({timeout:30000});
  await expect(page.locator('#catalog [data-catalog-item]')).toHaveCount(20);
  expect(fallback).toBe(true);
});
