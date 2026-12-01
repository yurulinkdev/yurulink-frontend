import {test,expect} from '@playwright/test';

test('JSON索引と全件HTMLは件数・属性・説明全文が一致する', async ({page}) => {
  test.setTimeout(90000);
  await page.goto('/catalog/', {waitUntil:'domcontentloaded'});
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached({timeout:30000});
  const report = await page.evaluate(async () => {
    const catalog = document.getElementById('catalog');
    const [html,manifest,search] = await Promise.all([
      fetch('/catalog-data/').then(r=>r.text()),
      fetch(catalog.dataset.indexUrl).then(r=>r.json()),
      fetch(catalog.dataset.searchUrl).then(r=>r.json())
    ]);
    const {rows:index,chunks,locations} = manifest;
    const bodies = await Promise.all(chunks.map(url=>fetch(url).then(r=>r.json())));
    const display = locations.map(({chunk,offset})=>bodies[chunk][offset]);
    const fallback = new DOMParser().parseFromString(html,'text/html');
    const cards = [...fallback.querySelectorAll('#catalog [data-catalog-item]')];
    let attrMismatch=0,searchMismatch=0,missingBodies=0;
    const bodyMismatchExamples=[];
    for (let i=0;i<cards.length;i++) {
      const card=cards[i], attrs=index[i];
      if (!attrs || [...card.attributes].filter(a=>a.name.startsWith('data-')&&a.name!=='data-search')
        .some(a=>String(attrs[a.name.slice(5)])!==a.value)) attrMismatch++;
      if ((card.dataset.search||'')!==search[i]) searchMismatch++;
      const clone = document.createElement('li');
      clone.innerHTML = display[i] || '';
      // HugoのHTML minifyは空白とURLの表記を正規化する。見出しとリンク先を意味単位で照合。
      const title = node=>node.querySelector('h2')?.textContent.replace(/\s+/g,' ').trim();
      const links = node=>[...node.querySelectorAll('a[href]')].map(link=>new URL(link.getAttribute('href'),location.href).href);
      const sameTitle=title(clone)===title(card), sameLinks=JSON.stringify(links(clone))===JSON.stringify(links(card));
      if (typeof display[i]!=='string' || !clone.querySelector('article') || !sameTitle || !sameLinks) {
        missingBodies++;
        if (bodyMismatchExamples.length<12) bodyMismatchExamples.push({i,sameTitle,sameLinks,
          title:card.dataset.title,chunkTitle:title(clone),fallbackTitle:title(card),
          ...(sameLinks?{}:{chunkLinks:links(clone),fallbackLinks:links(card)})});
      }
    }
    return {cards:cards.length,index:index.length,display:display.length,search:search.length,
      attrMismatch,searchMismatch,missingBodies,bodyMismatchExamples,liveDom:document.querySelectorAll('#catalog [data-catalog-item]').length};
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

test('通常の初回パケットはDOMを保持し、全件本文を取得せず、必要な本文だけを取得・再利用する', async ({page}) => {
  let release;
  const gate = new Promise(resolve=>release=resolve);
  const requested = [];
  page.on('request',req=>requested.push(new URL(req.url()).pathname));
  await page.route('**/catalog-payload/index.*.json',async route=>{await gate; await route.continue();});
  try {
    await page.goto('/catalog/?category=',{waitUntil:'domcontentloaded'});
    await expect(page.locator('#catalog.catalog-first-page [data-catalog-item]')).toHaveCount(20);
    await page.evaluate(()=>{window.__firstCatalogCard = document.querySelector('#catalog [data-catalog-item]');});
    await expect(page.locator('#catalog-skeleton')).toBeHidden();
    const firstImage = page.locator('#catalog [data-catalog-item]').first().locator('img[data-thumbnail-image]');
    if (await firstImage.count()) {
      await expect(firstImage).toHaveAttribute('loading','eager');
      await expect(firstImage).toHaveAttribute('fetchpriority','high');
    }
  } finally {release();}
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  expect(await page.evaluate(()=>window.__firstCatalogCard===document.querySelector('#catalog [data-catalog-item]'))).toBe(true);
  expect(requested.filter(url=>/\/catalog-payload\/(?:chunks\/|display\.|search\.)/.test(url))).toEqual([]);
  await page.locator('#pagination-top button').filter({hasText:/^2$/}).click();
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  await expect(page.locator('#pagination-top [aria-current="page"]')).toHaveText('2');
  const firstChunkRequests = requested.filter(url=>url.includes('/catalog-payload/chunks/')).length;
  expect(firstChunkRequests).toBeGreaterThan(0);
  expect(firstChunkRequests).toBeLessThanOrEqual(2);
  await page.locator('#pagination-top button').filter({hasText:/^1$/}).click();
  await expect(page.locator('#pagination-top [aria-current="page"]')).toHaveText('1');
  await page.locator('#pagination-top button').filter({hasText:/^2$/}).click();
  await expect(page.locator('#pagination-top [aria-current="page"]')).toHaveText('2');
  expect(requested.filter(url=>url.includes('/catalog-payload/chunks/')).length).toBe(firstChunkRequests);
});

test('複合検索の取得待ちでもフッターは画面外、失敗時にHTML代替へのリンクを出す', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  let release;
  const gate = new Promise(resolve=>release=resolve);
  await page.route('**/catalog-payload/chunks/*.json',async route=>{await gate; await route.fulfill({status:503,body:'unavailable'});});
  try {
    await page.goto('/catalog/?category=&sort=oldest',{waitUntil:'domcontentloaded'});
    await expect(page.locator('#catalog-skeleton')).toBeVisible();
    await expect(page.locator('#catalog')).toHaveAttribute('aria-busy','true');
    expect(await page.locator('footer').first().evaluate(node=>node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(844);
    await expect(page.locator('#catalog [data-catalog-item]')).toHaveCount(0);
  } finally {release();}
  await expect(page.locator('#catalog-loading a')).toBeVisible();
  await expect(page.locator('#catalog-loading')).toContainText('読み込めませんでした');
  await expect(page.locator('#catalog-skeleton')).toBeHidden();
  await expect(page.locator('#catalog')).toHaveAttribute('aria-busy','false');
});

test('遅い本文取得中に条件を変えても古い結果を描画しない', async ({page}) => {
  await page.goto('/catalog/?category=',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  let release;
  const gate = new Promise(resolve=>release=resolve);
  let requested = 0;
  await page.route('**/catalog-payload/chunks/*.json',async route=>{
    requested++; await gate; await route.continue().catch(()=>{});
  });
  try {
    await page.locator('#sort-order').selectOption('oldest');
    await expect.poll(()=>requested).toBeGreaterThan(0);
    await expect(page.locator('#catalog-skeleton')).toBeVisible();
    await page.locator('#sort-order').selectOption('newest');
    await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
    await expect(page.locator('#catalog [data-catalog-item]')).toHaveCount(20);
  } finally {release();}
  await expect(page.locator('#sort-order')).toHaveValue('newest');
  await expect(page).not.toHaveURL(/sort=oldest/);
});

test('一覧HTMLとJS/CSSは内容ハッシュ付き公開URLでキャッシュ世代を分離する', async ({page}) => {
  const requests=[];
  page.on('request',req=>requests.push(new URL(req.url())));
  await page.goto('/catalog/?category=',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  for (const path of ['/js/site.js','/css/site.css']) {
    const found=requests.filter(url=>url.pathname===path);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(url=>/^[a-f0-9]{64}$/.test(url.searchParams.get('v')||''))).toBe(true);
  }
  await expect(page.locator('#catalog')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#catalog-skeleton')).toBeHidden();
  expect(requests.some(url=>url.pathname==='/catalog-data/')).toBe(false);
});
