import { test, expect } from '@playwright/test';
import { gotoAndWaitForCatalog } from './catalog-test-helpers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const evidence = 'test-results/evidence';
const slug = (value) => value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
async function saveEvidence(page, label) {
  await mkdir(evidence, { recursive: true });
  await writeFile(join(evidence, label + '.html'), await page.content());
  await page.screenshot({ path: join(evidence, label + '.png'), fullPage: true });
}
async function openCatalog(page, url = '/catalog/') {
  const response = await gotoAndWaitForCatalog(page,url, { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  await expect(page.locator('#catalog')).toBeVisible();
  await expect(page.locator('[data-catalog-item]:visible').first()).toBeVisible();
}
async function assertNoOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('desktop: list density, page size and JavaScript errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openCatalog(page);
  await saveEvidence(page, 'desktop-card');
  await page.locator('[data-catalog-view="list"]').click();
  await expect(page.locator('#catalog')).toHaveClass(/catalog-list-view/);
  const first = page.locator('[data-catalog-item]:visible').first();
  const image = first.locator('img');
  if (await image.count()) {
    const rect = await image.boundingBox();
    // No.4確定仕様: PCリストのサムネイル幅は168px（旧125px上限から変更）。
    expect(rect?.width).toBeLessThanOrEqual(168);
  }
  await saveEvidence(page, 'desktop-list');
  await page.locator('#page-size').selectOption('50');
  await expect(page).toHaveURL(/size=50/);
  await expect(page.locator('#page-size')).toHaveValue('50');
  await saveEvidence(page, 'desktop-list-50');
  expect(errors).toEqual([]);
  await assertNoOverflow(page);
});

test('mobile: list layout and horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCatalog(page);
  await page.locator('[data-catalog-view="list"]').click();
  await expect(page.locator('#catalog')).toHaveClass(/catalog-list-view/);
  await saveEvidence(page, 'mobile-list');
  await assertNoOverflow(page);
});

test('category URLs: direct access, filtering, pagination and screenshots', async ({ page }) => {
  test.setTimeout(90000); // 実データ5カテゴリ×各ページの画像保存にはCI負荷で45秒を超えることがある。
  await openCatalog(page);
  const categoryCounts = await page.evaluate(() => {
    const items = window.YuruLinkCatalogItems;
    const counts = {};
    for (const item of items) {
      const id = item.dataset.category;
      if (id) counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  });
  const categories = Object.keys(categoryCounts);
  expect(categories.length).toBeGreaterThan(0);
  // Prefer distinct category families, then fill remaining slots by size.
  const sorted = categories.sort((a,b) => categoryCounts[b] - categoryCounts[a]);
  const youtube = sorted.find(id => id.startsWith('youtube-channel:'));
  const other = sorted.find(id => !id.startsWith('youtube-channel:'));
  const selected = [...new Set([youtube, other, ...sorted].filter(Boolean))].slice(0, 5);
  for (const [index, category] of selected.entries()) {
    const params = new URLSearchParams({ category, size: '20' });
    await openCatalog(page, '/catalog/?' + params.toString());
    await expect(page.locator('#page-size')).toHaveValue('20');
    const visible = page.locator('[data-catalog-item]:visible');
    const expectedCount = Math.min(categoryCounts[category], 20);
    await expect(visible).toHaveCount(expectedCount);
    const ids = await visible.evaluateAll(items => items.map(item => item.dataset.category));
    expect(ids.every(id => id === category)).toBe(true);
    const label = 'category-' + (index + 1) + '-' + slug(category);
    await saveEvidence(page, label);
    await assertNoOverflow(page);
    if (categoryCounts[category] > 20) {
      await page.locator('#pagination button', { hasText: '2' }).first().click();
      await expect(page).toHaveURL(/page=2/);
      await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(Math.min(categoryCounts[category] - 20, 20));
      await saveEvidence(page, label + '-page2');
    }
  }
});


test('catalog metadata: category order and playlist channel labels', async ({ page }) => {
  await openCatalog(page);
  const metadata = await page.evaluate(() => {
    const items = window.YuruLinkCatalogItems;
    const categories = new Map();
    for (const item of items) {
      if (!item.dataset.category || categories.has(item.dataset.category)) continue;
      categories.set(item.dataset.category, {
        label: item.dataset.categoryLabel,
        order: Number(item.dataset.categoryOrder)
      });
    }
    return [...categories].map(([id, meta]) => ({ id, ...meta }));
  });
  expect(metadata.length).toBeGreaterThan(0);
  expect(metadata.every(x => Number.isFinite(x.order))).toBe(true);
  await page.locator('#category-buttons').evaluate(element => {
    const buttons = [...element.querySelectorAll('button[data-category]')].filter(x => x.dataset.category);
    // 多対多のカテゴリでは「itemのprimary category」から全カテゴリは復元できない。
    // Frontendと同じカテゴリ定義を正本として並び順を検証する。
    const metadata = new Map([...document.querySelectorAll('[data-category-definition]')]
      .map(node => [node.dataset.categoryDefinition, {
        label: node.dataset.label || node.dataset.categoryDefinition,
        order: Number(node.dataset.order)
      }]));
    const primary = window.YuruLinkCatalogItems.reduce((map, item) => {
      if (item.dataset.category && !map.has(item.dataset.category)) map.set(item.dataset.category, {
        label: item.dataset.categoryLabel,
        order: Number(item.dataset.categoryOrder)
      });
      return map;
    }, new Map());
    const getMeta = id => metadata.get(id) || primary.get(id) || {order: Number.MAX_SAFE_INTEGER, label: id};
    // Navigation groups channels by editorial group (official/related/other).
    // Ordering is guaranteed inside each group, not across the entire tree.
    for (const section of element.querySelectorAll('details[data-nav-group^="channel-group:"]')) {
      const channelLinks = [...section.querySelectorAll('button[data-category^="youtube-channel:"]')];
      const actual = channelLinks.map(x => x.dataset.category);
      const expected = [...actual].sort((a,b) => getMeta(a).order - getMeta(b).order ||
        getMeta(a).label.localeCompare(getMeta(b).label,'ja'));
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error('Channel order differs within editorial group: '+section.dataset.navGroup);
      }
    }
  });
});


test('top pagination changes page without forcing scroll to catalog', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openCatalog(page, '/catalog/?size=50');
  await expect(page.locator('#pagination-top button', { hasText: '2' }).first()).toBeVisible();
  await page.locator('#pagination-top').scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await page.locator('#pagination-top button', { hasText: '2' }).first().click();
  await expect(page).toHaveURL(/page=2/);
  const after = await page.evaluate(() => window.scrollY);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(5);
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(50);
});


test('catalog interactions: sorting, search, and bottom pagination', async ({ page }) => {
  await openCatalog(page, '/catalog/?size=20');
  const visible = page.locator('[data-catalog-item]:visible');
  await page.locator('#sort-order').selectOption('title-asc');
  await expect(page).toHaveURL(/sort=title-asc/);
  const titlesAscending = await visible.evaluateAll(elements => elements.map(x => x.dataset.title || ''));
  expect(titlesAscending).toEqual([...titlesAscending].sort((a,b) => a.localeCompare(b,'ja')));
  await page.locator('#sort-order').selectOption('title-desc');
  await expect(page).toHaveURL(/sort=title-desc/);
  const titlesDescending = await visible.evaluateAll(elements => elements.map(x => x.dataset.title || ''));
  expect(titlesDescending).toEqual([...titlesDescending].sort((a,b) => b.localeCompare(a,'ja')));

  const firstTitle = titlesDescending[0];
  expect(firstTitle.length).toBeGreaterThan(0);
  await page.locator('#query').fill(firstTitle);
  await expect(page.locator('[data-catalog-item]:visible').first()).toHaveAttribute('data-title', firstTitle);
  await expect(page).toHaveURL(/q=/);
  await page.locator('#query').fill('');
  await expect(page.locator('#pagination').getByRole('button', { name: '2', exact: true })).toBeVisible();
  await page.locator('#pagination').getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('#pagination-top button[aria-current="page"]')).toHaveText('2');
  await expect(page.locator('#pagination button[aria-current="page"]')).toHaveText('2');
});


test('multiple category memberships: playlist and channel both filter the same item', async ({ page }) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  await page.setContent(`
    <input id="query"><span id="selected-category"></span><span id="count"></span>
    <div id="category-definitions" hidden>
      <span data-category-definition="youtube-channel:one" data-label="番組A" data-order="10"></span>
      <span data-category-definition="youtube-playlist:pl1" data-label="特集[番組A]" data-order="20"></span>
    </div>
    <div id="category-buttons"></div><div id="catalog">
      <div data-catalog-item data-kind="video" data-platform="youtube" data-duration-seconds="300" data-category="youtube-channel:one" data-category-ids="youtube-channel:one youtube-playlist:pl1" data-category-label="番組A" data-category-order="10" data-title="動画A" data-search="動画A">動画A</div>
      <div data-catalog-item data-kind="video" data-platform="youtube" data-duration-seconds="300" data-category="youtube-channel:one" data-category-ids="youtube-channel:one" data-category-label="番組A" data-category-order="10" data-title="動画B" data-search="動画B">動画B</div>
    </div><nav id="pagination-top"></nav><nav id="pagination"></nav><p id="no-results" hidden></p>
  `);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addScriptTag({ url: '/js/site.js' });
  expect(errors).toEqual([]);
  await expect(page.locator('#category-buttons button[data-category="youtube-playlist:pl1"]')).toHaveText('特集[番組A]');
  // 独立プレイリストは折りたたみグループの内側にある。
  await page.locator('#category-buttons summary', { hasText: 'その他のプレイリスト' }).click();
  await page.locator('#category-buttons button[data-category="youtube-playlist:pl1"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(1);
  await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title', '動画A');
  await expect(page).toHaveURL(/category=youtube-playlist/);
  // 共通ナビと同じく、チャンネル配下の「動画」を選択して2件へ戻す。
  await page.locator('#category-buttons summary', { hasText: '番組A', exact: true }).click();
  await page.locator('#category-buttons button[data-category="browse:video:youtube-channel:one"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(2);
});


test('category pagination: category-scoped pages remain consistent', async ({ page }) => {
  await openCatalog(page, '/catalog/?size=20');
  const groups = await page.evaluate(() => {
    const items = window.YuruLinkCatalogItems;
    const counts = new Map();
    for (const item of items) for (const id of (item.dataset.categoryIds || item.dataset.category || '').split(/\s+/).filter(Boolean)) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    return [...counts].filter(([, count]) => count > 20).sort((a,b) => b[1] - a[1]);
  });
  expect(groups.length).toBeGreaterThan(0);
  const [category, count] = groups[0];
  await gotoAndWaitForCatalog(page,'/catalog/?' + new URLSearchParams({ category, size: '20' }));
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(20);
  await page.locator('#pagination').getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(Math.min(count - 20, 20));
  const valid = await page.locator('[data-catalog-item]:visible').evaluateAll((items, id) =>
    items.every(item => (item.dataset.categoryIds || item.dataset.category || '').split(/\s+/).includes(id)), category);
  expect(valid).toBe(true);
  await expect(page.locator('#pagination-top button[aria-current="page"]')).toHaveText('2');
  await expect(page.locator('#pagination button[aria-current="page"]')).toHaveText('2');
});


test('hierarchical sidebar: channel playlists and virtual top-level categories', async ({ page }) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  await page.setContent(`
    <input id="query"><span id="selected-category"></span><span id="count"></span>
    <div id="category-definitions" hidden>
      <span data-category-definition="youtube-channel:one" data-category-type="program" data-label="ゆる言語学ラジオ" data-order="10"></span>
      <span data-category-definition="youtube-playlist:nested" data-category-type="collection" data-collection-kind="playlist" data-channel-name="ゆる言語学ラジオ" data-label="プレイリスト1[ゆる言語学ラジオ]" data-order="20"></span>
      <span data-category-definition="youtube-playlist:other" data-category-type="collection" data-collection-kind="playlist" data-label="ゆるっとアップデータ" data-order="30"></span>
    </div>
    <div id="category-buttons"></div><ul id="catalog">
      <li data-catalog-item data-kind="video" data-platform="youtube" data-category="youtube-channel:one" data-category-ids="youtube-channel:one youtube-playlist:nested" data-title="番組動画" data-search="番組動画">番組動画</li>
      <li data-catalog-item data-kind="video" data-platform="youtube" data-category="youtube-playlist:other" data-category-ids="youtube-playlist:other" data-title="独立プレイリスト" data-search="独立プレイリスト">独立プレイリスト</li>
      <li data-catalog-item data-kind="video" data-platform="youtube" data-category="video" data-title="単発動画" data-search="単発動画">単発動画</li>
      <li data-catalog-item data-kind="social_profile" data-platform="x" data-category="social_profile" data-title="SNSプロフィール" data-search="SNSプロフィール">SNSプロフィール</li>
      <li data-catalog-item data-kind="website" data-provenance="official" data-classification-verified="true" data-category="website" data-title="公式サイト" data-search="公式サイト">公式サイト</li>
      <li data-catalog-item data-kind="website" data-provenance="community" data-classification-verified="true" data-category="website" data-title="非公式サイト" data-search="非公式サイト">非公式サイト</li>
      <li data-catalog-item data-kind="website" data-provenance="unknown" data-category="website" data-title="その他サイト" data-search="その他サイト">その他サイト</li>
    </ul><nav id="pagination-top"></nav><nav id="pagination"></nav><p id="no-results" hidden></p>
  `);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addScriptTag({ url: '/js/site.js' });
  const labels = await page.locator('#category-buttons summary').allTextContents();
  expect(labels).toContain('YouTubeチャンネル');
  expect(labels).toContain('ゆる言語学ラジオ');
  expect(labels).toContain('その他のプレイリスト');

  await page.locator('#category-buttons summary', {hasText:'ゆる言語学ラジオ'}).click();
  // プレイリストはチャンネル内に一段追加したdetails配下にある。
  await page.locator('#category-buttons summary', {hasText:'プレイリスト',exact:true}).first().click();
  await page.locator('button[data-category="youtube-playlist:nested"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(1);
  await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title', '番組動画');

  // SNSプロフィールは「サイト・SNS → 公式性未確認」に収め、以前の重複を戻さない。
  await expect(page.locator('#category-buttons button[data-category="browse:social"]')).toHaveCount(0);
  await expect(page.locator('#category-buttons button[data-category="social_profile"]')).toHaveCount(0);
  await expect(page.locator('#category-buttons summary', {hasText:'サイト・SNS'})).toHaveCount(1);
  await page.locator('#category-buttons summary', {hasText:'サイト・SNS'}).click();
  await page.locator('#category-buttons summary', {hasText:'公式関連'}).click();
  await page.locator('#category-buttons button[data-category="browse:web-official"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title','公式サイト');
  await page.locator('#category-buttons summary', {hasText:'有志・非公式'}).click();
  await page.locator('#category-buttons button[data-category="browse:web-community"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title','非公式サイト');
  await page.locator('#category-buttons summary', {hasText:'公式性未確認'}).click();
  for (const [id,title] of [
    ['browse:web-other','その他サイト'],['browse:social-other','SNSプロフィール']
  ]) {
    await page.locator('#category-buttons button[data-category="' + id + '"]').click();
    await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title',title);
  }
  await page.locator('#category-buttons summary', {hasText:'動画の位置づけ'}).click();
  await page.locator('#category-buttons button[data-category="browse:single"]').click();
  await expect(page.locator('[data-catalog-item]:visible')).toHaveAttribute('data-title','単発動画');
  expect(errors).toEqual([]);
});

test('live catalog: view-count sort matches actual YouTube video statistics', async ({ page }) => {
  await openCatalog(page, '/catalog/?sort=views-desc');
  const counts = await page.evaluate(() =>
    window.YuruLinkCatalogItems
      .filter(item => item.dataset.kind === 'video' &&
                      item.dataset.platform === 'youtube' &&
                      /^\d+$/.test(item.dataset.viewCount || ''))
      .map(item => Number(item.dataset.viewCount))
      .filter(value => Number.isSafeInteger(value))
  );
  expect(counts.length).toBeGreaterThan(100);
  const visibleCounts = async () => page.locator('[data-catalog-item]:visible')
    .evaluateAll(items => items.map(item => Number(item.dataset.viewCount)));
  const descending = [...counts].sort((a, b) => b - a);
  expect(await visibleCounts()).toEqual(descending.slice(0, 20));

  await page.locator('#sort-order').selectOption('views-asc');
  await expect(page).toHaveURL(/sort=views-asc/);
  const ascending = [...counts].sort((a, b) => a - b);
  expect(await visibleCounts()).toEqual(ascending.slice(0, 20));
});

test('view-count sorting: descending, ascending, missing-last and URL state', async ({ page }) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  await page.setContent(`
    <input id="query"><span id="selected-category"></span><span id="count"></span>
    <select id="sort-order"><option value="newest">新しい順</option><option value="views-desc">再生数：多い順</option><option value="views-asc">再生数：少ない順</option></select>
    <div id="category-buttons"></div><div id="catalog">
      <div data-catalog-item data-kind="video" data-platform="youtube" data-category="youtube-channel:x" data-title="B" data-search="B" data-view-count="30">B</div>
      <div data-catalog-item data-kind="video" data-platform="youtube" data-category="youtube-channel:x" data-title="A" data-search="A" data-view-count="2">A</div>
      <div data-catalog-item data-kind="video" data-platform="youtube" data-category="youtube-channel:x" data-title="C" data-search="C" data-view-count="">C</div>
      <div data-catalog-item data-kind="website" data-platform="web" data-category="website" data-title="D" data-search="D">D</div>
    </div><nav id="pagination-top"></nav><nav id="pagination"></nav><p id="no-results" hidden></p>
  `);
  await page.addScriptTag({ url: '/js/site.js' });
  const order = () => page.locator('[data-catalog-item]:visible').evaluateAll(nodes => nodes.map(n => n.dataset.title));
  await page.locator('#sort-order').selectOption('views-desc');
  expect(await order()).toEqual(['B','A','C','D']);
  await expect(page).toHaveURL(/sort=views-desc/);
  await page.locator('#sort-order').selectOption('views-asc');
  expect(await order()).toEqual(['A','B','C','D']);
  await expect(page).toHaveURL(/sort=views-asc/);
});



test('high view count: numeric rendering and sorting preserve the elephant video', async ({page}) => {
  await openCatalog(page, '/catalog/?sort=views-desc');
  const elephant=page.locator('[data-catalog-item][data-title*="象は鼻が長い"][data-view-count]').filter({
    has: page.locator('a[href*="yzTqAU_kiKM"]')
  }).first();
  await expect(elephant).toHaveAttribute('data-view-count', /^\d+$/);
  const count = Number(await elephant.getAttribute('data-view-count'));
  expect(count).toBeGreaterThan(1000000);
  await expect(elephant.locator('.catalog-item-views')).toContainText(new Intl.NumberFormat('ja-JP').format(count));
  // YouTube counters naturally change between catalog refreshes: enforce numeric
  // integrity and correct formatting without hardcoding a historical count.
  const counts=await page.evaluate(() => window.YuruLinkCatalogItems
    .filter(node=>node.dataset.kind==='video' && node.dataset.platform==='youtube')
    .map(node=>node.dataset.viewCount).filter(Boolean));
  expect(counts.every(value=>/^\d+$/.test(value))).toBe(true);
  expect(Math.max(...counts.map(Number))).toBeGreaterThanOrEqual(count);
});

test('search help article and combined publication-date range', async ({page}) => {
  await openCatalog(page);
  await expect(page.getByRole('link',{name:'検索の使い方を開く'}))
    .toHaveAttribute('href',/\/help\/search-guide\/$/);
  await page.locator('#search-advanced > summary').click();
  await page.locator('#date-from').fill('2021-03-23');
  await page.locator('#date-to').fill('2021-03-23');
  await page.locator('#query').fill('象は鼻が長い');
  await expect(page).toHaveURL(/from=2021-03-23/);
  await expect(page).toHaveURL(/to=2021-03-23/);
  await expect(page.locator('[data-catalog-item]:visible').filter({has:page.locator('a[href*="yzTqAU_kiKM"]')})).toHaveCount(1);
  const dates=await page.locator('[data-catalog-item]:visible').evaluateAll(nodes=>
    nodes.map(node=>node.dataset.publishedAt));
  expect(dates.every(value=>value.startsWith('2021-03-23'))).toBe(true);
  await page.locator('#date-field').selectOption('updated');
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(0);
  await page.locator('#reset-advanced-search').click();
  await expect(page).not.toHaveURL(/from=|to=|date_field=/);
});

test('invalid calendar dates in shared URL are ignored, valid leap day is retained', async ({page}) => {
  await openCatalog(page, '/catalog/?from=2026-02-30&to=2026-13-01&date_field=updated');
  await expect(page.locator('#date-from')).toHaveValue('');
  await expect(page.locator('#date-to')).toHaveValue('');
  await expect(page).not.toHaveURL(/(?:from|to)=2026/);
  await gotoAndWaitForCatalog(page,'/catalog/?from=2024-02-29&to=2024-02-29');
  await expect(page.locator('#date-from')).toHaveValue('2024-02-29');
  await expect(page.locator('#date-to')).toHaveValue('2024-02-29');
  await expect(page).toHaveURL(/from=2024-02-29/);
});

test('search guide explains filters and notes missing participant data in user-facing terms', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/help/search-guide/');
  await expect(page.getByRole('heading', {name:'検索・絞り込みガイド', exact:true})).toBeVisible();
  const text=await page.locator('article').innerText();
  for (const phrase of ['公開日', '更新日', '出演者タグ', 'AND', 'OR', '出演者の確定データは現在準備中です']) {
    expect(text).toContain(phrase);
  }
});

test('person tags require explicit item relations and combine with dates', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  await page.setContent(
    '<input id="query"><span id="selected-category"></span><span id="count"></span>' +
    '<input id="date-from" type="date"><input id="date-to" type="date">' +
    '<select id="date-field"><option value="published">公開日</option><option value="updated">更新日</option></select>' +
    '<div id="person-filter-options"></div><button id="reset-advanced-search"></button>' +
    '<div id="people-definitions" hidden><span data-person-id="person-a" data-label="出演者A" data-person-affiliation="official" data-person-marker="🟢" data-person-directory="true"></span><span data-person-id="person-b" data-label="出演者B" data-person-affiliation="related" data-person-marker="🟨" data-person-directory="true"></span></div>' +
    '<div id="category-buttons"></div><div id="catalog">' +
    '<div data-catalog-item data-title="動画A" data-search="動画A" data-kind="video" data-platform="youtube" data-person-ids="person-a" data-published-at="2020-01-01T00:00:00Z" data-view-count="1.84323e+06">動画A</div>' +
    '<div data-catalog-item data-title="動画B" data-search="動画B" data-kind="video" data-platform="youtube" data-person-ids="person-b" data-published-at="2020-01-02T00:00:00Z" data-view-count="10">動画B</div>' +
    '<div data-catalog-item data-title="動画C" data-search="動画C" data-kind="video" data-platform="youtube" data-published-at="2020-01-03T00:00:00Z" data-view-count="20">動画C</div>' +
    '</div><nav id="pagination-top"></nav><nav id="pagination"></nav><p id="no-results" hidden></p>'
  );
  await page.addScriptTag({url:'/js/site.js'});
  const order=()=>page.locator('[data-catalog-item]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.title));
  const dropdown = page.locator('#person-filter-dropdown');
  await expect(dropdown.locator('summary')).toContainText('指定なし');
  await expect(page.locator('input[name="person"][value="person-a"]')).toBeHidden();
  await dropdown.locator('summary').click();
  await expect(dropdown.locator('label').first()).toHaveText('🟢出演者A');
  await expect(dropdown.locator('label').nth(1)).toHaveText('🟨出演者B');
  await expect(dropdown).toContainText('監修者・言語学者・専門家');
  await page.locator('#person-filter-query').fill('出演者A');
  await expect(page.locator('input[name="person"][value="person-b"]')).toBeHidden();
  await page.locator('input[name="person"][value="person-a"]').check();
  await page.locator('#person-filter-query').clear();
  expect(await order()).toEqual(['動画A']);
  await expect(page).toHaveURL(/people=person-a/);
  await page.locator('input[name="person"][value="person-b"]').check();
  expect((await order()).sort()).toEqual(['動画A','動画B']);
  await dropdown.locator('summary').click();
  await expect(page.locator('#person-filter-status')).toContainText('2名選択中');
  await expect(page.locator('input[name="person"][value="person-a"]')).toBeHidden();
  await dropdown.locator('summary').click();
  await expect(page.locator('input[name="person"][value="person-a"]')).toBeChecked();
  await page.locator('#date-from').fill('2020-01-02');
  expect(await order()).toEqual(['動画B']);
  await page.locator('#date-to').fill('2020-01-01');
  expect(await order()).toEqual([]);
  await page.locator('#reset-advanced-search').click();
  expect((await order()).sort()).toEqual(['動画A','動画B','動画C']);
  await expect(page.locator('#person-filter-status')).toContainText('指定なし');
  await expect(page).not.toHaveURL(/people=/);
});

test('mobile people dropdown uses plain names, keeps selections and fits the panel', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await openCatalog(page, '/catalog/');
  await page.locator('#search-advanced > summary').first().click();
  const dropdown = page.locator('#person-filter-dropdown');
  await expect(dropdown.locator('summary')).toBeVisible();
  await dropdown.locator('summary').click();
  const inputs = dropdown.locator('input[name="person"]');
  expect(await inputs.count()).toBeGreaterThanOrEqual(2);
  const labels = await dropdown.locator('label').allTextContents();
  expect(labels.every(l=>!/公式[｜|]|関連[｜|]/.test(l))).toBe(true);
  await inputs.nth(0).check();
  await inputs.nth(1).check();
  await expect(page.locator('#person-filter-status')).toContainText('2名選択中');
  await expect(page.locator('#person-filter-dropdown')).toHaveAttribute('open','');
  expect(await page.locator('#search-advanced > div').evaluate(el=>el.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
  const selected = await page.evaluate(()=>new URL(location.href).searchParams.get('people'));
  expect(selected.split(',')).toHaveLength(2);
  await page.reload();
  await expect(page.locator('#person-filter-status')).toContainText('2名選択中');
  await page.locator('#person-filter-dropdown summary').click();
  await expect(page.locator('#person-filter-dropdown input:checked')).toHaveCount(2);
  await page.locator('#reset-person-filter').click();
  await expect(page).not.toHaveURL(/people=/);
});

test('playlist directory: links, hierarchy and source channel suppression', async ({ page }) => {
  await openCatalog(page, '/catalog/?category=browse%3Aplaylists');
  const cards = page.locator('[data-playlist-card]:visible');
  await expect(cards).toHaveCount(20);
  await expect(cards.first().locator('a[href^="https://www.youtube.com/playlist?list="]').first()).toBeVisible();

  const playlist = await cards.first().getAttribute('data-playlist-id');
  await gotoAndWaitForCatalog(page,'/catalog/?' + new URLSearchParams({category: 'youtube-playlist:' + playlist}));
  await expect(page.locator('#playlist-title-link')).toBeVisible();
  await expect(page.locator('#playlist-title-link')).toHaveAttribute('href',
    'https://www.youtube.com/playlist?list=' + playlist);
  await expect(page.locator('[data-playlist-card]:visible')).toHaveCount(0);

  // 参照プレイリスト由来の他チャンネルが「番組」として表示されていないこと。
  await expect(page.locator('#category-buttons button[data-category="youtube-channel:UCJy_hfwQw2_OGTESC3OBckg"]')).toHaveCount(0);
  const channel = page.locator('#category-buttons details').filter({
    has: page.locator('button[data-category^="browse:playlists:"]')
  }).first();
  await expect(channel).toBeAttached();
});

test('type filter: multi-select and URL restoration', async ({ page }) => {
  await openCatalog(page);
  // 初期状態は折りたたまれるため、チェックボックス操作の前に明示的に展開する。
  await page.locator('#content-type-filter summary').click();
  await page.locator('#content-type-filter input[value="playlist"]').check();
  await expect(page).toHaveURL(/types=playlist/);
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(20);
  expect(await page.locator('[data-catalog-item]:visible').evaluateAll(nodes =>
    nodes.every(node => node.dataset.kind === 'playlist'))).toBe(true);

  await page.locator('#content-type-filter input[value="video"]').check();
  await expect(page).toHaveURL(/types=video%2Cplaylist|types=playlist%2Cvideo/);
  const kinds = await page.locator('[data-catalog-item]:visible').evaluateAll(nodes =>
    [...new Set(nodes.map(n => n.dataset.kind))]);
  expect(kinds.length).toBeGreaterThan(0);
  expect(kinds.every(kind => ['playlist','video'].includes(kind))).toBe(true);

  await page.reload();
  await expect(page.locator('#content-type-filter input[value="playlist"]')).toBeChecked();
  await expect(page.locator('#content-type-filter input[value="video"]')).toBeChecked();
  await page.locator('#reset-content-type-filter').click();
  await expect(page).not.toHaveURL(/types=/);
});

test('mobile header and swipe: inset touchmove opens navigation and escape closes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCatalog(page);
  await expect(page.locator('header').getByRole('link', { name: 'YuruLink トップページ' })).toBeVisible();
  await expect(page.locator('#category-drawer')).toHaveClass(/-translate-x-full/);
  // Touch events are only available on a touch-enabled context, but a native Event
  // can exercise the gesture code without relying on mobile emulation internals.
  await page.evaluate(() => {
    const dispatch = (name, x, y) => {
      const event = new Event(name, {bubbles:true});
      Object.defineProperty(event, name === 'touchend' ? 'changedTouches' : 'touches', {
        value: [{clientX:x,clientY:y}]
      });
      Object.defineProperty(event, name === 'touchend' ? 'touches' : 'changedTouches', { value: [] });
      document.getElementById('main-content').dispatchEvent(event);
    };
    dispatch('touchstart', 48, 240);
    dispatch('touchmove', 124, 246);
  });
  await expect(page.locator('#open-categories')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#category-drawer')).not.toHaveClass(/-translate-x-full/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#open-categories')).toHaveAttribute('aria-expanded', 'false');
});


test('real metadata: 5分未満を含むショートとライブの表示分類', async ({ page }) => {
  const check = async category => {
    await openCatalog(page, '/catalog/?' + new URLSearchParams({ category }));
    await expect(page.locator('[data-catalog-item]:visible').first()).toBeVisible();
    return page.locator('[data-catalog-item]:visible').evaluateAll(elements => elements.map(el => {
      const duration = el.dataset.durationSeconds;
      const underFive = duration !== '' && duration !== undefined && Number(duration) < 300;
      return { underFive, backendFormat:el.dataset.videoFormat };
    }));
  };
  const lives = await check('browse:live');
  expect(lives.every(item => !item.underFive && item.backendFormat === 'live')).toBe(true);
  const shorts = await check('browse:short');
  expect(shorts.every(item => item.underFive || item.backendFormat === 'short')).toBe(true);
  await openCatalog(page, '/catalog/?types=short%2Clive');
  const types = await page.locator('[data-catalog-item]:visible').evaluateAll(elements => elements.map(el => {
    const duration = el.dataset.durationSeconds;
    return (duration !== '' && duration !== undefined && Number(duration) < 300) || ['short','live'].includes(el.dataset.videoFormat);
  }));
  expect(types.every(Boolean)).toBe(true);
  await expect(page.locator('#category-buttons')).not.toContainText('YouTube channel UCJy_hfwQw2_OGTESC3OBckg');
  await expect(page.locator('#category-drawer')).not.toContainText('公開承認されたリンクのみを掲載します');
});

test('channel playlist directory link opens the playlist listing', async ({ page }) => {
  await openCatalog(page);
  const nav = page.locator('#category-buttons');
  const channel = nav.locator('details[data-nav-group^="channel:"]').first();
  const group = channel.locator('xpath=ancestor::details[starts-with(@data-nav-group,"channel-group:")]').first();
  await group.locator(':scope > summary').click();
  await channel.locator(':scope > summary').click();
  const playlists = channel.locator('details[data-nav-group^="playlists:"]');
  await playlists.locator(':scope > summary').click();
  // 新しいHugoナビでは親見出しは開閉のみ、実際の絞り込みはリスト入口。
  await playlists.locator('button[data-category^="browse:playlists:"]').click();
  await expect(page).toHaveURL(/category=browse%3Aplaylists%3A/);
  const cards = page.locator('[data-playlist-card]:visible');
  expect(await cards.count()).toBeGreaterThan(0);
  expect(await cards.count()).toBeLessThanOrEqual(20);
});


test('type filter is a native collapsible panel with visible chevron and persistent selection', async ({page}) => {
  await openCatalog(page);
  const filter = page.locator('#content-type-filter');
  const heading = filter.locator('summary');
  await expect(heading).toBeVisible();
  await expect(filter.locator('.content-type-chevron')).toHaveCount(1);
  await expect(filter).not.toHaveAttribute('open', '');
  await expect(filter.getByRole('checkbox', {name:'プレイリスト'})).toBeHidden();

  await heading.click();
  await expect(filter).toHaveAttribute('open', '');
  await filter.getByRole('checkbox', {name:'プレイリスト'}).check();
  await expect(page).toHaveURL(/types=playlist/);
  await expect(page.locator('#content-type-filter-status')).toHaveText('選択中：プレイリスト');
  await heading.click();
  await expect(filter).not.toHaveAttribute('open', '');
  await expect(page.locator('#content-type-filter-status')).toContainText('プレイリスト');

  await page.reload();
  await expect(filter).toHaveAttribute('open', '');
  await expect(filter.getByRole('checkbox', {name:'プレイリスト'})).toBeChecked();
  await page.locator('#reset-content-type-filter').click();
  await expect(page).not.toHaveURL(/types=/);
  await expect(page.locator('#content-type-filter-status')).toHaveText('すべて表示');
});

test('sidebar keeps program categories without global type duplicates or virtual SNS', async ({page}) => {
  await openCatalog(page);
  const sidebar = page.locator('#category-buttons');
  for (const id of ['browse:video','browse:playlists','browse:short','browse:live','browse:social']) {
    await expect(sidebar.locator('button[data-category="' + id + '"]')).toHaveCount(0);
  }
  await expect(sidebar.getByRole('button', {name:'すべてのコンテンツ'})).toHaveCount(1);
  await expect(sidebar.locator('button[data-category="social_profile"]')).toHaveCount(0);
  await expect(sidebar.locator('button[data-category="video"]')).toHaveCount(0);
  await expect(sidebar.locator('summary', {hasText:'サイト・SNS'})).toHaveCount(1);
  await expect(sidebar.locator('summary', {hasText:'Webサイト'})).toHaveCount(1);
  await expect(sidebar.locator('button[data-category="browse:web-official"]')).toHaveCount(1);
  await expect(sidebar.locator('button[data-category="browse:web-community"]')).toHaveCount(1);
  await expect(sidebar.locator('summary', {hasText:'公式性未確認'})).toHaveCount(0);

  // 旧URLの直リンクはメニュー項目を削除しても動作させる。
  await gotoAndWaitForCatalog(page,'/catalog/?category=browse%3Alive');
  const formats = await page.locator('[data-catalog-item]:visible').evaluateAll(items =>
    items.map(x => x.dataset.videoFormat));
  expect(formats.length).toBeGreaterThan(0);
  expect(formats.every(format => format === 'live')).toBe(true);
});


test('site/SNS provenance is reviewer-verified: test imports stay in unverified group', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  const sidebar=page.locator('#category-buttons');
  await expect(sidebar.locator('summary', {hasText:'サイト・SNS'})).toBeVisible();
  // 旧Book4の全communityは検証用のため、明示的な確定印なしに非公式へ分類しない。
  const community = await page.evaluate(() => {
    const entries = window.YuruLinkCatalogItems.filter(x => x.dataset.kind === 'website' && x.dataset.provenance === 'community');
    return { count: entries.length, unreviewed: entries.every(x => x.dataset.classificationVerified === 'false') };
  });
  expect(community.count).toBeGreaterThan(0);
  expect(community.unreviewed).toBe(true);
  // 旧URLは引き続き解釈するが、メニューは最新の公式・公認/非公式2択のみ。
  await gotoAndWaitForCatalog(page,'/catalog/?category=browse%3Aweb-other');
  expect(await page.locator('[data-catalog-item]:visible').count()).toBeGreaterThan(0);
  await expect(page.locator('#category-buttons button[data-category="browse:web-other"]')).toHaveCount(0);
  await expect(page.locator('#category-buttons button[data-category="browse:web-community"]')).toHaveCount(1);
});

test('video cards show the actual related program and preserve channel/playlist identity', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  const stats = await page.evaluate(() => {
    const videos = window.YuruLinkCatalogItems.filter(x => x.dataset.kind === 'video');
    return {
      total: videos.length,
      labeled: videos.filter(x => /ゆる/.test(x.dataset.programLabels || '')).length,
      matched: videos.filter(x => x.dataset.programLabels).length
    };
  });
  expect(stats.total).toBeGreaterThan(3000);
  // チャンネル投稿とプレイリスト所属から取得した番組名のない項目を誤って公式表示しない。
  expect(stats.labeled).toBeGreaterThan(100);
  expect(stats.matched).toBeGreaterThan(100);
});


test('branding: approved logo, favicon and OGP candidate are served from staging', async ({page, request}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  await expect(page.locator('#category-drawer img[src*="yurulink-symbol-master.svg"]')).toHaveCount(1);
  await expect(page.locator('#category-drawer svg[aria-hidden="true"] path[d^="M12 5.5"]')).toHaveCount(0);
  const svgIcon=page.locator('head link[rel="icon"][type="image/svg+xml"]');
  await expect(svgIcon).toHaveAttribute('href', /yurulink-symbol-master\.svg/);
  await expect(page.locator('head link[rel="apple-touch-icon"]')).toHaveAttribute('href', /apple-touch-icon\.png/);
  const og=page.locator('head meta[property="og:image"]');
  const host = new URL(page.url()).hostname;
  const production = ['yurulink-frontend.pages.dev','www.yurulink.com'].includes(host);
  await expect(og).toHaveAttribute('content', production
    ? /\/ogp\/yurulink-light\.png$/
    : /\/ogp\/yurulink-staging\.png$/);
  await expect(page.locator('head meta[name="twitter:card"]')).toHaveAttribute('content','summary_large_image');
  const source = await request.get('/brand/yurulink-symbol-master.svg');
  const svg = await source.text();
  expect((svg.match(/<path /g) || []).length).toBe(7);
  expect(svg).toContain('id="inner-fill" fill="#F4EFE7"');
  const originalGroup = svg.match(/<g fill="#A35B46">([\s\S]*?)<\/g>/)?.[1];
  expect((originalGroup?.match(/<path /g) || []).length).toBe(6);
  expect(svg).toContain('fill="#A35B46"');
  expect(svg).not.toMatch(/<linearGradient|<radialGradient/);
  for(const asset of ['/brand/yurulink-symbol-master.svg','/brand/yurulink-symbol-flat-1024.png','/favicon-32.png','/apple-touch-icon.png','/ogp/yurulink-light.png','/ogp/yurulink-dark.png','/brand/hero-light-1600x900.png','/brand/form-header-1600x400.png']){
    const response=await request.get(asset);
    expect(response.ok(),asset).toBe(true);
    expect((await response.body()).length).toBeGreaterThan(500);
  }
});

test('mobile: approved logo and arrow-left drawer control keep typography consistent', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await gotoAndWaitForCatalog(page,'/catalog/');
  const headerLogo=page.locator('header img[src*="yurulink-symbol-master.svg"]');
  await expect(headerLogo).toBeVisible();
  const natural=await headerLogo.evaluate(async img => {
    await img.decode();
    return {width:img.naturalWidth,height:img.naturalHeight};
  });
  expect(natural.width).toBeGreaterThan(0);
  expect(natural.height).toBeGreaterThan(0);
  await page.locator('#open-categories').click();
  await expect(page.locator('#category-drawer img[src*="yurulink-symbol-master.svg"]')).toBeVisible();
  const close=page.getByRole('button',{name:'カテゴリメニューを閉じる'});
  await expect(close).toBeVisible();
  await expect(close.locator('svg path[d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18"]')).toHaveCount(1);
  const typography=await page.locator('.brand-wordmark').first().evaluate(el=>{
    const style=getComputedStyle(el);
    return {fontFamily:style.fontFamily,fontWeight:style.fontWeight,fontSize:style.fontSize};
  });
  expect(typography.fontWeight).toBe('700');
  expect(typography.fontSize).toBe('20px');
  expect(typography.fontFamily).toMatch(/system-ui/);
  await close.click();
  await expect(page.locator('#category-drawer')).toHaveClass(/-translate-x-full/);
});

test('official/community classification is not inferred from unreviewed legacy provenance', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  const recorded = await page.evaluate(() => {
    const nodes = window.YuruLinkCatalogItems.filter(x => x.dataset.kind === 'website' && x.dataset.provenance === 'community');
    return {count:nodes.length, allUnverified:nodes.every(x=>x.dataset.classificationVerified==='false')};
  });
  expect(recorded.count).toBeGreaterThan(0);
  expect(recorded.allUnverified).toBe(true);
  await gotoAndWaitForCatalog(page,'/catalog/?category=browse%3Aweb-community');
  await expect(page.locator('[data-catalog-item]:visible')).toHaveCount(0);
  await gotoAndWaitForCatalog(page,'/catalog/?category=browse%3Aweb-other');
  expect(await page.locator('[data-catalog-item]:visible').count()).toBeGreaterThan(0);
});

test('taxonomy labels and parent IDs are shared with Google Forms categories', async ({page}) => {
  await gotoAndWaitForCatalog(page,'/catalog/');
  const web=page.locator('[data-taxonomy-id="official_site"]');
  const social=page.locator('[data-taxonomy-id="official_social_profile"]');
  await expect(web).toHaveAttribute('data-parent-id','web');
  await expect(social).toHaveAttribute('data-parent-id','social');
  // Taxonomyの内部IDは保持しつつ、表示文言は新しい簡潔なナビ文言を使う。
  await expect(web).toHaveAttribute('data-label', /.+/);
  await expect(social).toHaveAttribute('data-label', /.+/);
  await expect(page.locator('#category-buttons button[data-category="browse:web-official"]')).toHaveText('公式・公認');
  await expect(page.locator('#category-buttons button[data-category="browse:social-official"]')).toHaveText('公式/関係者');
  // 0件の分類もForm候補として存在する以上、ナビの分類階層には掲載する。
  await expect(page.locator('#category-buttons button[data-category="browse:social-official"]')).toHaveCount(1);
});
