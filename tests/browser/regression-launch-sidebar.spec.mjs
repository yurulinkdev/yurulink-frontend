import { test, expect } from '@playwright/test';

for (const os of ['light', 'dark']) {
  test('SNSアイコンはOS=' + os + 'でもサイトの実効テーマに連動する', async ({ page }) => {
    await page.setViewportSize({width:1366,height:900});
    await page.emulateMedia({colorScheme:os});
    await page.goto('/about/');
    const check = async (theme) => {
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const icons = page.locator('aside .site-social-icon, footer .site-social-icon');
      expect(await icons.count()).toBeGreaterThanOrEqual(4);
      for (const icon of await icons.all()) {
        await icon.scrollIntoViewIfNeeded();
        await expect(icon).toBeVisible();
        await expect(icon).toHaveCSS('filter',theme==='dark'?'invert(1)':'none');
        await expect.poll(()=>icon.evaluate(node=>node.complete && node.naturalWidth>0)).toBe(true);
      }
    };
    await check(os);
    await expect(page.locator('#theme-auto')).toHaveAttribute('aria-pressed','true');
    await page.locator('#theme-toggle').click();
    const opposite=os==='light'?'dark':'light';
    await check(opposite);
    await page.reload();
    await check(opposite);
    await page.locator('#theme-auto').click();
    await check(os);
  });
}

test('掲載コンテンツ数は実際の全件索引と一致し、共通サイドバーに表示する', async ({page,request}) => {
  await page.goto('/catalog/?category=', {waitUntil:'domcontentloaded'});
  await expect(page.locator('#catalog.catalog-ready')).toBeAttached();
  const indexURL=await page.locator('#catalog').getAttribute('data-index-url');
  const response=await request.get(indexURL);
  expect(response.ok()).toBe(true);
  const { rows }=await response.json();
  const videos=rows.filter(row=>row.kind==='video').length;
  const links=rows.length-videos;
  console.log('YURULINK_SIDEBAR_COUNTS='+JSON.stringify({videos,links,total:rows.length}));
  expect(videos).toBeGreaterThan(1000);
  expect(links).toBeGreaterThan(0);
  const verify=async()=>{
    const stats=page.locator('#sidebar-catalog-stats');
    await expect(stats).toHaveCount(1);
    await expect(stats.locator('[data-video-count]')).toHaveAttribute('data-video-count',String(videos));
    await expect(stats.locator('[data-video-count]')).toHaveText(videos.toLocaleString('ja-JP')+'本');
    await expect(stats.locator('[data-link-count]')).toHaveAttribute('data-link-count',String(links));
    await expect(stats.locator('[data-link-count]')).toHaveText(links.toLocaleString('ja-JP')+'個');
    const order=await stats.evaluate(node=>({prev:node.previousElementSibling?.getAttribute('aria-label'),next:node.nextElementSibling?.getAttribute('aria-label')}));
    expect(order.prev).toContain('SNS');
    expect(order.next).toBe('最近の更新履歴');
  };
  await verify();
  await page.goto('/');
  await verify();
  await page.goto('/about/');
  await verify();
});

test('本公開記録は独立記事として保持し、公開前の履歴を一覧に載せない', async ({page})=>{
  await page.goto('/change-log/');
  const record=page.locator('main').getByRole('link',{name:'本公開しました',exact:true});
  await expect(record).toHaveCount(1);
  await expect(record).toHaveAttribute('href',/\/change-log\/2026-12-01-launch\//);
  const months=page.locator('main section > ul > li h2 a');
  // 以降の自動更新で新しい月別記事が加わった場合は、最新5件表示へ自然に移行する。
  if (await months.count()===1) {
    const recent=page.locator('aside section[aria-label="最近の更新履歴"] li');
    await expect(recent).toHaveCount(1);
    await expect(recent).toContainText('本公開しました');
  }
  // 本公開前の旧URLは一度限りの撤去対象。配信先からのHTTPステータスは
  // 通常のデータ更新の合否に使わず、一覧・サイドバーの非掲載とビルド成果物で確認する。
  await expect(page.locator('main a[href^="/change-log/2026-11/"]')).toHaveCount(0);
  await expect(page.locator('aside section[aria-label="最近の更新履歴"] a[href^="/change-log/2026-11/"]')).toHaveCount(0);
  await record.click();
  await expect(page.locator('main h1')).toHaveText('本公開しました');
});


test('サポートDiscordの招待リンクは共通設定と一致する', async ({page}) => {
  for (const path of ['/about/', '/change-log/']) {
    await page.goto(path);
    for (const region of ['aside', 'footer']) {
      const links=page.locator(region+' a').filter({hasText:'サポートDiscord'});
      expect(await links.count()).toBeGreaterThan(0);
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute('href','https://discord.gg/hzpFRRcYcx');
        await expect(link).toHaveAttribute('target','_blank');
      }
    }
    await expect(page.locator('a[href="https://discord.gg/nBbd2XPW9"]')).toHaveCount(0);
  }
});
