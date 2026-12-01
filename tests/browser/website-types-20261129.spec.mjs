import {test, expect} from '@playwright/test';
import {gotoAndWaitForCatalog} from './catalog-test-helpers.mjs';

test('website types are independent of officiality, with browser-only fixture', async ({page}) => {
  const fixture = [
    ['確定・公式','website','web','official','true','web_service'],
    ['確定・非公式','tool','web','community','true','web_service'],
    ['旧サイト','website','web','unknown','false',''],
    ['未確定候補','website','web','unknown','false','submission:website-type:web_service'],
    ['SNS','social_profile','x','unknown','false','web_service'],
    ['他の種類','website','web','unknown','false','personal_site'],
    ['仮想ID誤設定','website','web','unknown','false','', 'browse:web-type:web_service'],
  ].map(([title,kind,platform,provenance,verified,type,category=kind]) =>
    `<li data-catalog-item data-kind="${kind}" data-platform="${platform}" data-category="${category}" data-provenance="${provenance}" data-classification-verified="${verified}" data-website-type-id="${type}" data-title="${title}" data-search="${title}"><article>${title}</article></li>`).join('');
  await page.route('**/catalog-data/', route=>route.fulfill({contentType:'text/html',body:`<ul id="catalog">${fixture}</ul>`}));
  await gotoAndWaitForCatalog(page,'/catalog/?category=browse%3Aweb-type%3Aweb_service');
  const nav=page.locator('#category-buttons [data-nav-group="website-types"]');
  await expect(nav.locator('[data-category^="browse:web-type:"]')).toHaveCount(8);
  await expect(page.locator('#selected-category-title')).toHaveText('検索・便利ツール');
  await expect(page.locator('#catalog [data-catalog-item]')).toHaveCount(2);
  await expect(page.locator('#catalog [data-title="確定・公式"]')).toBeVisible();
  await expect(page.locator('#catalog [data-title="確定・非公式"]')).toBeVisible();
  await nav.locator('[data-category="browse:web-type:personal_site"]').click();
  await expect(page.locator('#catalog [data-catalog-item]')).toHaveCount(1);
  await expect(page.locator('#catalog [data-title="他の種類"]')).toBeVisible();
});
