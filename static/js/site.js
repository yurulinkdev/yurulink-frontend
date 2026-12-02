(() => {
/* Hugo i18n supplies localized UI strings. Fallbacks support isolated DOM fixtures. */
const ylUITexts = (() => {
  try { return JSON.parse(document.getElementById('yl-ui-messages')?.textContent || '{}'); }
  catch { return {}; }
})();
const uiLocale = document.documentElement?.lang || "ja";
const ylText = (key, fallback) => typeof ylUITexts[key] === 'string' && ylUITexts[key] ? ylUITexts[key] : fallback;

(async () => {
  const catalog = document.getElementById('catalog');
  if (!catalog) return;
  const loading = document.getElementById('catalog-loading');
  const validCalendarDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
  };
  const categoryIds = item => (item.dataset.categoryIds || item.dataset.category || '').split(/\s+/).filter(Boolean);
  // Go/Hugoが科学的記数法で出力した既存HTMLも整数として比較する。
  const parseViewCount = value => {
    const raw = String(value ?? '').trim();
    if (!/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) return null;
    const numeric = Number(raw);
    return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
  };
  const formatViewCount = new Intl.NumberFormat(uiLocale, { maximumFractionDigits: 0 });
  const parseDuration = value => {
    const raw = String(value ?? '').trim();
    if (!/^\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  const formatDuration = seconds => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    const s = seconds % 60;
    const two = n => String(n).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  };
  // 表示と日付絞り込みをJSTへ統一。入力はUTCのISO 8601を保持する。
  const jstFormatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const jstText = value => {
    const raw = String(value || '').trim();
    // 日付しか持たないリンクに「09:00」などの推定時刻を付加しない。
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return validCalendarDate(raw) ? raw : '';
    // タイムゾーンがない日時は閲覧者端末で異なる日時になるため未取得扱い。
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return '';
    const time = Date.parse(raw);
    if (!Number.isFinite(time)) return '';
    const p = Object.fromEntries(jstFormatter.formatToParts(time).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  };
  const jstDate = value => jstText(value).slice(0,10);
  const toRecord = item => ({
    item,
    ids: new Set(categoryIds(item)),
    query: (item.dataset.search || '').toLocaleLowerCase(uiLocale),
    title: item.dataset.title || '',
    published: Date.parse(item.dataset.publishedAt || ''),
    publishedDate: jstDate(item.dataset.publishedAt),
    updatedDate: jstDate(item.dataset.updatedAt),
    personIds: new Set((item.dataset.personIds || '').split(/\s+/).filter(Boolean)),
    views: parseViewCount(item.dataset.viewCount),
    likes: parseViewCount(item.dataset.likeCount),
    duration: parseDuration(item.dataset.durationSeconds),
    kind: item.dataset.kind || '',
    platform: item.dataset.platform || '',
    websiteTypeId: item.dataset.websiteTypeId || '',
    provenance: item.dataset.provenance || '',
    categoryId: item.dataset.category || '',
    verified: item.dataset.classificationVerified === 'true',
    videoRelation: item.dataset.videoRelation || '',
    programLabels: item.dataset.programLabels || '',
    format: item.dataset.videoFormat || 'video',
    playlistId: item.dataset.playlistId || '',
    playlistChannelId: item.dataset.playlistChannelId || '',
    playlistChannelName: item.dataset.playlistChannelName || ''
  });
  const isVideo = record => record.kind === 'video' && record.platform === 'youtube';
  // 5分未満をサイト内表示上の「ショート」とする（YouTube公式のShorts認定ではない）。
  // 再生時間未取得の場合はBook2のvideo_formatを利用し、300秒ちょうどは通常形式。
  const formatOf = record => {
    if (record.kind === 'playlist') return 'playlist';
    if (record.kind === 'video' && record.platform === 'youtube') {
      // UIラベル、種類フィルタ、サイドバーのカテゴリが必ず同じ判定を使用。
      // 5分未満はサイト内のショート扱い（YouTube公式Shorts認定ではない）。
      if (record.duration !== null && record.duration < 300) return 'short';
      return ['short','live'].includes(record.format) ? record.format : 'video';
    }
    if (['website','tool'].includes(record.kind)) return 'site';
    if (['social_profile','social_post'].includes(record.kind)) return 'social';
    return 'other';
  };
  // 初期描画のため全カードへ同期DOM書込する旧処理を廃止。
  // 表示対象20〜100件だけを初回表示時に整形し、その後は再処理しない。
  const formatVisibleRecord = (record, item = record.item) => {
    if (item.dataset.uiFormatted === '1') return;
    const durationNode = item.querySelector('.catalog-item-duration');
    if (durationNode && isVideo(record)) {
      if (record.duration === null) durationNode.hidden = true;
      else {
        const duration = formatDuration(record.duration);
        durationNode.textContent = duration;
        durationNode.setAttribute('aria-label', ylText('durationLabel', '再生時間') + ' ' + duration);
      }
    }
    if (isVideo(record)) {
      const views = item.querySelector('.catalog-item-views');
      if (views) views.textContent = record.views === null
        ? ylText('viewsPrefix','再生数:') + ' ' + ylText('valueNotFetched','未取得') : ylText('viewsPrefix','再生数:') + ' ' + formatViewCount.format(record.views);
      const likes = item.querySelector('.catalog-item-likes');
      if (likes) likes.textContent = record.likes === null
        ? ylText('likesPrefix','高評価数:') + ' ' + ylText('valueNotFetched','未取得') : ylText('likesPrefix','高評価数:') + ' ' + formatViewCount.format(record.likes);
      const formatLabel = item.querySelector('[data-format-label]');
      if (formatLabel) formatLabel.textContent = ({
        video:ylText('typeVideo','動画'), short:ylText('typeShort','ショート'), live:ylText('typeLiveStream','ライブ配信')
      })[formatOf(record)] || ylText('typeVideo','動画');
    }
    const date = item.querySelector('time.catalog-item-date');
    if (date) {
      const value = jstText(date.getAttribute('datetime'));
      date.textContent = value
        ? ylText('publishedPrefix','公開日:') + ' ' + value + (value.length === 10 ? ylText('catalogTimeNotFetched','（時刻未取得）') : '')
        : ylText('publishedPrefix','公開日:') + ' ' + ylText('valueNotFetched','未取得');
    }
    item.dataset.uiFormatted = '1';
  };
  const viewKey = 'yurulink-catalog-view';
  let currentView = 'grid';
  const applyImageSizes = visibleItems => {
    const sizes = currentView === 'list'
      ? '(max-width: 639px) 128px, 168px'
      : '(max-width: 639px) calc(100vw - 2rem), (max-width: 1279px) 50vw, 33vw';
    // 3,600件すべてではなく、現在描画する最大100件だけに適用する。
    visibleItems.forEach(item => {
      const image = item.querySelector('img[data-thumbnail-image]');
      if (image && image.sizes !== sizes) image.sizes = sizes;
    });
    // 最初の画像はLCP候補。先行パケットをDOMへ挿入する前に優先度を上げる。
    const firstImage = visibleItems[0]?.querySelector('img[data-thumbnail-image]');
    if (firstImage) {
      firstImage.loading = 'eager';
      firstImage.setAttribute('fetchpriority','high');
    }
  };
  let initialView = 'grid';
  try { initialView = localStorage.getItem(viewKey) || 'grid'; } catch { /* storage disabled */ }
  // 静的カードを含むテストfixtureと、JSON配信を同じ絞り込み処理で扱う。
  const cardTemplate = document.createElement('template');
  const readJSON = async (url, options = {}) => {
    const response = await fetch(url, {credentials:'same-origin', ...options});
    if (!response.ok) throw new Error('Catalog HTTP ' + response.status);
    return response.json();
  };
  const skeleton = document.getElementById('catalog-skeleton');
  const loadingText = loading?.firstChild?.textContent;
  const pending = (withSkeleton = true) => {
    catalog.setAttribute('aria-busy','true');
    if (skeleton) skeleton.hidden = !withSkeleton;
    if (loading) {
      loading.hidden = !withSkeleton;
      if (loadingText) loading.firstChild.textContent = loadingText;
    }
  };
  const showFailure = (error) => {
    console.error('YuruLink: catalog payload failed',error);
    catalog.setAttribute('aria-busy','false');
    if (skeleton) skeleton.hidden = true;
    if (loading) {
      loading.hidden = false;
      loading.firstChild.textContent = ylText('catalogLoadingFailed', 'リンク一覧を読み込めませんでした。通信状態を確認して再読み込みするか、');
    }
  };
  const asDataset = attrs => Object.fromEntries(Object.entries(attrs).map(([key,value]) =>
    [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), String(value)]));
  const materialize = (attrs, html) => {
    const item = document.createElement('li');
    // HTML本文は既存Hugoカードテンプレートが公開条件・URL・エスケープを検証済み。
    for (const [key,value] of Object.entries(attrs)) item.setAttribute('data-'+key, String(value));
    item.innerHTML = html;
    return item;
  };
  let items = [...catalog.querySelectorAll('[data-catalog-item]')];
  let remote = false;
  let manifest = null;
  const firstBodies = new Map();
  const chunkCache = new Map();
  let renderedNodes = new Map();
  const bodyAt = ordinal => {
    if (firstBodies.has(ordinal)) return firstBodies.get(ordinal);
    const {chunk,offset} = manifest.locations[ordinal];
    return chunkCache.get(chunk)?.[offset];
  };
  const requiredChunks = records => [...new Set(records.filter(record =>
    bodyAt(record.item.index) === undefined).map(record=>manifest.locations[record.item.index].chunk))];
  const fetchChunk = async (chunk, signal, priority = 'high') => {
    if (chunkCache.has(chunk)) {
      const rows = chunkCache.get(chunk);
      chunkCache.delete(chunk);
      chunkCache.set(chunk,rows);
      return;
    }
    const rows = await readJSON(manifest.chunks[chunk],{signal,priority});
    const expected = Math.min(manifest.chunkSize, manifest.rows.length - chunk * manifest.chunkSize);
    if (!Array.isArray(rows) || rows.length !== expected || !rows.every(body=>typeof body === 'string'))
      throw new Error('Catalog chunk/index mismatch');
    if (!signal.aborted) chunkCache.set(chunk,rows);
  };
  const fetchChunks = async (chunks, signal) => {
    let next = 0;
    await Promise.all(Array.from({length:Math.min(4,chunks.length)},async()=>{
      while (!signal.aborted && next < chunks.length) await fetchChunk(chunks[next++],signal);
    }));
  };
  const trimCache = records => {
    const kept = new Set(records.map(record=>manifest.locations[record.item.index].chunk));
    for (const key of chunkCache.keys()) {
      if (chunkCache.size <= Math.max(24,kept.size)) break;
      if (!kept.has(key)) chunkCache.delete(key);
    }
  };
  let searchRows = null;
  let searchPromise = null;
  let initializing = true;
  const initialParams = new URL(location.href).searchParams;
  const firstCategory = initialParams.has('category') ? (initialParams.get('category') || '') : (window.YuruLinkCategoryState?.get() || '');
  const firstSearch = document.getElementById('query');
  if (firstSearch) firstSearch.value = initialParams.get('q') || '';
  let interacted = false;
  const invalidatePreview = () => {
    interacted = true;
    if (initializing) {
      catalog.replaceChildren();
      catalog.classList.remove('catalog-first-page');
      renderedNodes.clear();
      pending();
    }
  };
  if (!items.length && catalog.dataset.indexUrl) {
    // 最初の20件は指定条件が単純な場合のみ先行表示。全件索引取得後に照合する。
    const simple = !['q','types','from','to','people','date_field'].some(key=>initialParams.get(key))
      && (!initialParams.get('sort') || initialParams.get('sort') === 'newest')
      && (!initialParams.get('page') || initialParams.get('page') === '1')
      && (!initialParams.get('size') || initialParams.get('size') === '20');
    const prebuilt = !firstCategory || /^(?:youtube-(?:channel|playlist):[A-Za-z0-9_-]+|browse:(?:video|short|live|playlists)(?::youtube-channel:[A-Za-z0-9_-]+)?)$/.test(firstCategory);
    const firstUrl = prebuilt && catalog.dataset.firstBase
      ? catalog.dataset.firstBase.replace(/\/?$/, '/') + (firstCategory || 'all').replace(/:/g,'/') + '.json' : '';
    // 検索欄はヘッダーにある。準備中の条件変更で古いプレビューを残さない。
    document.addEventListener('input', invalidatePreview, {capture:true});
    document.addEventListener('change', invalidatePreview, {capture:true});
    currentView = initialView === 'list' ? 'list' : 'grid';
    catalog.classList.toggle('catalog-list-view',currentView === 'list');
    skeleton?.classList.toggle('catalog-list-view',currentView === 'list');
    const firstPromise = simple && firstUrl ? readJSON(firstUrl,{priority:'high'}).then(rows => {
        if (!Array.isArray(rows) || rows.length > 20 || !rows.every(row =>
          Number.isSafeInteger(row.i) && row.i >= 0 && row.attrs && typeof row.html === 'string'))
          throw new Error('Catalog first packet invalid');
        if (!initializing || interacted || !rows.length) return [];
        const visible = rows.map(({attrs,html,i}) => {
          const node = materialize(attrs,html);
          renderedNodes.set(i,node);
          formatVisibleRecord(toRecord(node));
          return node;
        });
        currentView = initialView === 'list' ? 'list' : 'grid';
        catalog.classList.toggle('catalog-list-view', currentView === 'list');
        applyImageSizes(visible);
        const title = document.getElementById('selected-category-title');
        if (title && firstCategory) {
          const definition = [...document.querySelectorAll('[data-category-definition]')].find(node=>node.dataset.categoryDefinition === firstCategory);
          const nav = [...document.querySelectorAll('#category-buttons [data-category]')].find(node=>node.dataset.category === firstCategory);
          title.textContent = definition?.dataset.label || nav?.textContent.trim() || title.textContent;
        }
        catalog.replaceChildren(...visible);
        catalog.classList.add('catalog-first-page');
        pending(false);
        return rows;
      }).catch(error => { console.warn('YuruLink: first page unavailable',error); return []; }) : Promise.resolve([]);
    try {
      const [data, firstRows] = await Promise.all([readJSON(catalog.dataset.indexUrl,{priority:simple && firstUrl ? 'low' : 'high'}), firstPromise]);
      const {rows:indexRows,chunks,locations,chunkSize} = data || {};
      if (!Array.isArray(indexRows) || !indexRows.length ||
          !indexRows.every(row=>row && typeof row === 'object' && !Array.isArray(row)) ||
          !Number.isSafeInteger(chunkSize) || chunkSize < 1 ||
          !Array.isArray(chunks) || chunks.length !== Math.ceil(indexRows.length/chunkSize) ||
          !chunks.every(url=>typeof url === 'string' && /^\/catalog-payload\/chunks\/\d+\.[a-f0-9]{64}\.json$/.test(url)) ||
          !Array.isArray(locations) || locations.length !== indexRows.length ||
          !locations.every(loc=>loc && Number.isSafeInteger(loc.chunk) && Number.isSafeInteger(loc.offset) &&
            loc.chunk>=0 && loc.chunk<chunks.length && loc.offset>=0 && loc.offset<chunkSize &&
            loc.chunk*chunkSize+loc.offset<indexRows.length) ||
          new Set(locations.map(loc=>loc.chunk*chunkSize+loc.offset)).size !== indexRows.length)
        throw new Error('Catalog manifest invalid');
      manifest = data;
      if (!interacted && firstRows.every(({i,attrs})=>indexRows[i] &&
          Object.keys(attrs).length===Object.keys(indexRows[i]).length &&
          Object.entries(attrs).every(([key,value])=>indexRows[i][key]===value))) {
        firstRows.forEach(({i,html})=>firstBodies.set(i,html));
      } else {
        renderedNodes.clear();
        catalog.replaceChildren();
        pending();
      }
      items = indexRows.map((attrs,index)=>({attrs,index,dataset:asDataset(attrs)}));
      remote = true;
    } catch (error) {
      console.warn('YuruLink: JSON payload unavailable; use HTML fallback',error);
      renderedNodes.clear();
      catalog.replaceChildren();
      pending();
      // 取得エラー時のみ従来HTMLへフォールバックする。通常時は全件DOMを生成しない。
    } finally {
      initializing = false;
      document.removeEventListener('input', invalidatePreview, {capture:true});
      document.removeEventListener('change', invalidatePreview, {capture:true});
      catalog.classList.remove('catalog-first-page');
    }
  }
  if (!items.length) try {
    const response = await fetch(loading?.querySelector('a')?.href || new URL('../catalog-data/', document.baseURI), {credentials:'same-origin'});
    if (!response.ok) throw new Error('Catalog HTTP ' + response.status);
    const html = await response.text();
    const opening = /<ul\b[^>]*\bid\s*=\s*(?:"catalog"|'catalog'|catalog)(?=\s|>)[^>]*>/i.exec(html);
    if (!opening) throw new Error('Catalog listing not found');
    const start = opening.index + opening[0].length;
    const end = html.indexOf('</ul>', start);
    if (end < start) throw new Error('Catalog closing tag not found');
    cardTemplate.innerHTML = html.slice(start, end);
    items = [...cardTemplate.content.querySelectorAll('[data-catalog-item]')];
    if (!items.length) throw new Error('Catalog is empty');
  } catch (error) {
    console.error('YuruLink: deferred catalog load failed', error);
    showFailure(error);
    return;
  }
  initializing = false;
  // 診断用の全件索引。JSON経路ではDOMではなくdataset互換のプレーンオブジェクト。
  window.YuruLinkCatalogItems = items;
  const ensureSearch = () => {
    if (!searchPromise) searchPromise = readJSON(catalog.dataset.searchUrl).then(rows => {
      if (!Array.isArray(rows) || rows.length !== items.length || !rows.every(value => typeof value === 'string'))
        throw new Error('Catalog search/index mismatch');
      searchRows = rows.map(value=>value.toLocaleLowerCase(uiLocale));
    }).catch(error => { searchPromise = null; throw error; });
    return searchPromise;
  };
  const search = document.getElementById('query');
  const selected = document.getElementById('selected-category');
  const count = document.getElementById('count');
  const empty = document.getElementById('no-results');
  const paginations = [document.getElementById('pagination-top'), document.getElementById('pagination')].filter(Boolean);
  const sortSelect = document.getElementById('sort-order');
  const validSorts = ['newest','oldest','title-asc','title-desc','views-desc','views-asc','likes-desc','likes-asc','duration-desc','duration-asc'];
  let sort = validSorts.includes(new URL(location.href).searchParams.get('sort')) ? new URL(location.href).searchParams.get('sort') : 'newest';
  const pageSizeSelect = document.getElementById('page-size');
  const buttons = document.getElementById('category-buttons');
  const typeCheckboxes = [...document.querySelectorAll('#content-type-filter input[name="content-type"]')];
  const typeFilterDisclosure = document.getElementById('content-type-filter');
  const typeFilterStatus = document.getElementById('content-type-filter-status');
  const typeLabels = {video:ylText('typeVideo','動画'),playlist:ylText('typePlaylist','プレイリスト'),short:ylText('typeShort','ショート'),live:ylText('typeLive','ライブ'),site:ylText('typeSite','サイト・ツール'),social:ylText('typeSocial','SNS'),other:ylText('typeOther','その他')};
  const validTypes = ['video', 'playlist', 'short', 'live', 'site', 'social', 'other'];
  const parseTypes = query => new Set((query || '').split(',').filter(value => validTypes.includes(value)));
  const playlistTitle = document.getElementById('selected-category-title');
  const playlistTitleLink = document.getElementById('playlist-title-link');
  const viewButtons = [...document.querySelectorAll('[data-catalog-view]')];
  const params = new URL(location.href).searchParams;
  // 明示的なURLを優先。ページ間移動で保存した分類はクエリなしの再訪でも復元する。
  let category = params.has('category') ? (params.get('category') || '')
    : (window.YuruLinkCategoryState?.get() || '');
  let selectedTypes = parseTypes(params.get('types'));
  typeCheckboxes.forEach(input => { input.checked = selectedTypes.has(input.value); });
  if (selectedTypes.size && typeFilterDisclosure) typeFilterDisclosure.open = true;
  let page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  let pageSize = [20,50,100].includes(Number(params.get('size'))) ? Number(params.get('size')) : 20;
  if (search && search !== firstSearch) search.value = params.get('q') || '';
  const dateFieldControl = document.getElementById('date-field');
  const dateFromControl = document.getElementById('date-from');
  const dateToControl = document.getElementById('date-to');
  const personFilterOptions = document.getElementById('person-filter-options');
  const advancedDetails = document.getElementById('search-advanced');
  // URLから渡された存在しない日付（例: 2026-02-30）を検索条件に採用しない。
  // new Date("YYYY-MM-DD")のみでは繰上がりが起きるため、ISOに戻して同値性を確認する。

  const initialDate = value => validCalendarDate(value) ? value : '';
  let dateField = params.get('date_field') === 'updated' ? 'updated' : 'published';
  let dateFrom = initialDate(params.get('from'));
  let dateTo = initialDate(params.get('to'));
  if (dateFieldControl) dateFieldControl.value = dateField;
  if (dateFromControl) dateFromControl.value = dateFrom;
  if (dateToControl) dateToControl.value = dateTo;
  const affiliationMarkers = {official:'🔵', related:'🟢', unofficial:'⚪'};
  const peopleDefinitions = [...document.querySelectorAll('#people-definitions [data-person-id]')].map(node => ({
    id: node.dataset.personId || '', name: node.dataset.label || '',
    affiliation: node.dataset.personAffiliation || '',
    marker: ['🟢','🟨','🟤'].includes(node.dataset.personMarker) ? node.dataset.personMarker : ''
  })).filter(person => person.id && person.name);
  const peopleById = new Map(peopleDefinitions.map(person => [person.id, person.name]));
  const parsePeople = query => new Set((query || '').split(',').filter(id => peopleById.has(id)));
  let selectedPeople = parsePeople(params.get('people'));
  const personCheckboxes = [];
  let personDisclosure, personSummary, personSearch, personClear;
  const renderPersonSelection = () => {
    if (!personSummary) return;
    const names = peopleDefinitions.filter(p => selectedPeople.has(p.id)).map(p => p.name);
    const count = ylText('catalogPeopleSelected','{count}名選択中').replace('{count}', String(names.length));
    personSummary.textContent = names.length
      ? count + '：' + names.slice(0,2).join('・') + (names.length > 2 ? '…' : '')
      : ylText('catalogPeopleChoose','出演者を選択（指定なし）');
    personSummary.title = names.join('・');
  };
  if (personFilterOptions) {
    if (!peopleDefinitions.length) {
      const p = document.createElement('p');
      p.textContent = ylText('catalogParticipantPending', '出演者の確定データは現在準備中です。');
      p.className = 'text-muted-ink';
      personFilterOptions.append(p);
    } else {
      personDisclosure = document.createElement('details');
      personDisclosure.id = 'person-filter-dropdown';
      personDisclosure.className = 'rounded-lg border border-line bg-page';
      const summary = document.createElement('summary');
      summary.className = 'cursor-pointer px-3 py-3 text-sm font-medium text-ink focus-visible:outline';
      personSummary = document.createElement('span');
      personSummary.id = 'person-filter-status';
      personSummary.className = 'break-words';
      personSummary.setAttribute('aria-live','polite');
      summary.append(personSummary);
      const panel = document.createElement('div');
      panel.className = 'space-y-2 border-t border-line p-2';
      personSearch = document.createElement('input');
      personSearch.id = 'person-filter-query';
      personSearch.type = 'search';
      personSearch.placeholder = ylText('catalogPeopleSearch','名前で絞り込む');
      personSearch.setAttribute('aria-label', personSearch.placeholder);
      personSearch.className = 'w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm';
      panel.append(personSearch);
      if (peopleDefinitions.some(p => p.marker || p.affiliation)) {
        const note = document.createElement('p');
        note.className = 'text-xs text-muted-ink';
        note.textContent = peopleDefinitions.some(p => p.marker)
          ? ylText('catalogPeopleRoleLegend','🟢 主要人物 ／ 🟨 監修者・言語学者・専門家 ／ 🟤 その他関連人物')
          : ylText('catalogPeopleLegend','🔵 公式 ／ 🟢 関連 ／ ⚪ 非公式（YuruLink内の分類）');
        panel.append(note);
      }
      const list = document.createElement('fieldset');
      list.className = 'max-h-48 space-y-1 overflow-y-auto';
      list.setAttribute('aria-label',ylText('catalogPeopleOptions','出演者の候補'));
      const labels = new Map();
      for (const person of peopleDefinitions) {
        const label = document.createElement('label');
        label.className = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-panel-muted';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = person.id;
        input.name = 'person';
        input.className = 'accent-accent';
        input.checked = selectedPeople.has(person.id);
        label.append(input);
        if (person.marker || affiliationMarkers[person.affiliation]) {
          const marker = document.createElement('span');
          marker.textContent = person.marker || affiliationMarkers[person.affiliation];
          marker.setAttribute('aria-hidden','true');
          label.append(marker);
        }
        label.append(document.createTextNode(person.name));
        list.append(label);
        labels.set(person.id,label);
        personCheckboxes.push(input);
      }
      const noMatch = document.createElement('p');
      noMatch.className = 'px-2 py-1 text-xs text-muted-ink';
      noMatch.hidden = true;
      noMatch.textContent = ylText('catalogPeopleNoMatch','該当する名前がありません。');
      panel.append(list,noMatch);
      personSearch.addEventListener('input', () => {
        const q = personSearch.value.trim().normalize('NFKC').toLocaleLowerCase(uiLocale);
        let matches = 0;
        for (const p of peopleDefinitions) {
          const visible = p.name.normalize('NFKC').toLocaleLowerCase(uiLocale).includes(q);
          labels.get(p.id).hidden = !visible;
          if (visible) matches++;
        }
        noMatch.hidden = matches > 0;
      });
      personClear = document.createElement('button');
      personClear.type = 'button';
      personClear.id = 'reset-person-filter';
      personClear.className = 'rounded-md border border-line px-3 py-2 text-xs hover:bg-panel-muted';
      personClear.textContent = ylText('catalogClear','選択解除');
      panel.append(personClear);
      personDisclosure.append(summary,panel);
      personFilterOptions.append(personDisclosure);
      personDisclosure.addEventListener('keydown', event => {
        if (event.key === 'Escape' && personDisclosure.open) {
          event.stopPropagation();
          event.preventDefault();
          personDisclosure.open = false;
          summary.focus();
        }
      });
      renderPersonSelection();
    }
  }
  if ((dateFrom || dateTo || selectedPeople.size) && advancedDetails) advancedDetails.open = true;
  if (sortSelect) sortSelect.value = sort;
  if (pageSizeSelect) pageSizeSelect.value = String(pageSize);

  const applyView = value => {
    currentView = value === 'list' ? 'list' : 'grid';
    catalog.classList.toggle('catalog-list-view', currentView === 'list');
    skeleton?.classList.toggle('catalog-list-view',currentView === 'list');
    applyImageSizes([...catalog.querySelectorAll('[data-catalog-item]:not([hidden])')]);
    viewButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.catalogView === currentView)));
  };

  viewButtons.forEach(button => button.addEventListener('click', () => {
    applyView(button.dataset.catalogView);
    try { localStorage.setItem(viewKey, button.dataset.catalogView); } catch { /* storage disabled */ }
  }));
  // 関連付けは多対多。URLを再生成しても同じ分類を再現する。

  const records = items.map(toRecord);
  const categoryMetadata = new Map([...document.querySelectorAll('[data-category-definition]')].map(node => [
    node.dataset.categoryDefinition,
    {
      label: node.dataset.label || node.dataset.categoryDefinition,
      order: Number.isFinite(Number(node.dataset.order)) ? Number(node.dataset.order) : Number.MAX_SAFE_INTEGER,
      type: node.dataset.categoryType || '',
      kind: node.dataset.collectionKind || '',
      channelName: node.dataset.channelName || '',
      channelId: node.dataset.channelId || '',
      official: node.dataset.officialChannel === 'false' ? false : true,
      officiality: ['official','authorized','unofficial'].includes(node.dataset.officiality) ? node.dataset.officiality : 'unknown',
      channelGroup: ['official','related','other'].includes(node.dataset.channelGroup) ? node.dataset.channelGroup : 'other'
    }
  ]));
  const primaryMeta = new Map();
  for (const {item} of records) {
    if (item.dataset.category && !primaryMeta.has(item.dataset.category)) {
      primaryMeta.set(item.dataset.category, {
        label: item.dataset.categoryLabel || item.dataset.category,
        order: Number(item.dataset.categoryOrder) || Number.MAX_SAFE_INTEGER
      });
    }
  }
  const categories = [...new Set(records.flatMap(record => [...record.ids]))]
    .map(id => [id, categoryMetadata.get(id) || primaryMeta.get(id) || {label:id, order:Number.MAX_SAFE_INTEGER}])
    .sort((a,b) => a[1].order - b[1].order || a[1].label.localeCompare(b[1].label,uiLocale));
  const categoryLabels = new Map(categories.map(([id, meta]) => [id, meta.label]));
  // 大・小カテゴリ表示ラベルはBackend taxonomyのFrontend複製から受け取る。
  // 定義未読込のテストfixtureでは従来ラベルへフォールバックする。
  const taxonomyLabels = new Map([...document.querySelectorAll('[data-taxonomy-id]')].map(node => [
    node.dataset.taxonomyId, node.dataset.label
  ]));
  const virtualLabels = new Map([
    ['browse:video', ylText('virtual_browse_video', 'YouTube動画（すべて）')],
    ['browse:youtube-group:official', ylText('virtual_browse_youtube_group_official', '公式チャンネル')],
    ['browse:youtube-group:related', ylText('virtual_browse_youtube_group_related', 'コラボ・公認・関連')],
    ['browse:youtube-group:other', ylText('virtual_browse_youtube_group_other', 'その他')],
    ['browse:playlists', ylText('virtual_browse_playlists', 'プレイリスト（すべて）')],
    ['browse:channel-status:official', ylText('virtual_browse_channel_status_official', '公式チャンネル')],
    ['browse:channel-status:authorized', ylText('virtual_browse_channel_status_authorized', '公認チャンネル')],
    ['browse:channel-status:unofficial', ylText('virtual_browse_channel_status_unofficial', '非公式チャンネル')],
    ['browse:channel-status:unknown', ylText('virtual_browse_channel_status_unknown', '公式性未確認チャンネル')],
    ['browse:short', ylText('virtual_browse_short', 'ショート（すべて）')],
    ['browse:live', ylText('virtual_browse_live', 'ライブ（すべて）')],
    ['browse:single', ylText('virtual_browse_single', 'チャンネル・プレイリスト未所属の動画')],
    ['browse:social', ylText('virtual_browse_social', 'SNSアカウント')],
    ['browse:social-profiles', ylText('virtual_browse_social_profiles', 'SNSプロフィール')],
    ['browse:social-posts', ylText('virtual_browse_social_posts', 'SNSの投稿・リール')],
    ['browse:note-articles', ylText('virtual_browse_note_articles', 'noteの記事')],
    ['browse:note-series', ylText('virtual_browse_note_series', 'noteのシリーズ')],
    ['browse:web-official', ylText('virtual_browse_web_official', '公式関連サイト')],
    ['browse:web-community', ylText('virtual_browse_web_community', '有志・非公式サイト')],
    ['browse:web-other', ylText('virtual_browse_web_other', '公式性未確認サイト')],
    ['browse:social-official', ylText('virtual_browse_social_official', '公式SNSアカウント')],
    ['browse:social-community', ylText('virtual_browse_social_community', '有志・非公式SNS')],
    ['browse:social-other', ylText('virtual_browse_social_other', '公式性未確認SNS')],
    ['browse:video-official', ylText('virtual_browse_video_official', '公式動画（確認済み）')],
    ['browse:video-channel', ylText('virtual_browse_video_channel', '収集対象チャンネルの投稿')],
    ['browse:video-community', ylText('virtual_browse_video_community', '有志制作の動画')],
    ['browse:video-open-mic', ylText('virtual_browse_video_open_mic', 'オープンマイク動画')],
    ['browse:video-guest', ylText('virtual_browse_video_guest', 'ゲスト出演動画')],
    ['browse:video-related', ylText('virtual_browse_video_related', 'その他の関連動画（未確認）')]
  ]);
  for (const [virtualId,taxId] of [
    ['browse:web-official','official_site'],
    ['browse:web-community','community_site'],
    ['browse:web-other','unverified_site'],
    ['browse:social-official','official_social_profile'],
    ['browse:social-community','community_social_profile'],
    ['browse:social-other','unverified_social_profile'],
    ['browse:video-official','official_video'],
    ['browse:video-community','community_video'],
    ['browse:video-open-mic','open_mic_video'],
    ['browse:video-guest','guest_video'],
    ['browse:video-related','related_video_unverified']
  ]) {
    if (taxonomyLabels.has(taxId)) virtualLabels.set(virtualId,taxonomyLabels.get(taxId));
  }
  // 正本taxonomyのnavから出力されたHugoリンクの表示名を、選択時の見出しへ反映する。
  // 従来の葉カテゴリ名称（「公式性未確認サイト」等）が最新メニューに混ざらない。
  for (const node of buttons?.querySelectorAll('[data-category]') || []) {
    const id = node.dataset.category || '';
    const label = node.textContent.trim();
    // Book1のグループ見出しに付随する汎用ボタン「この分類のすべて」は
    // 選択ページの見出しではなく、親groupの確定カテゴリ名を優先する。
    if (id.startsWith('browse:youtube-group:')) continue;
    if (id.startsWith('browse:') && label) virtualLabels.set(id, label);
  }
  // 手動確認済みIDとBook1収集対象の区別を保つ。登録チャンネル＝公式とは断定しない。
  let registeredChannelIds = new Set();
  const webKinds = new Set(['website','tool']);
  const provenanceOf = record => {
    if (['official_site','official_social_profile','official_video'].includes(record.categoryId)) return 'official';
    if (['community_site','community_social_profile','community_video','open_mic_video','guest_video'].includes(record.categoryId)) return 'community';
    return record.verified ? record.provenance : 'unknown';
  };

  const videoRole = record => {
    if (!isVideo(record)) return '';
    const manual = record.videoRelation || '';
    if (['official','community','open_mic','guest'].includes(manual)) return manual;
    if (record.categoryId === 'official_video') return 'official';
    if (record.categoryId === 'community_video') return 'community';
    if (record.categoryId === 'open_mic_video') return 'open_mic';
    if (record.categoryId === 'guest_video') return 'guest';
    if (record.verified && record.provenance === 'official') return 'official';
    return [...record.ids].some(id => registeredChannelIds.has(id)) ? 'channel' : 'related';
  };

  const matchesType = record => !selectedTypes.size || selectedTypes.has(formatOf(record));
  const navType = id => {
    if (/^browse:video(?::|$)/.test(id)) return 'video';
    if (/^browse:short(?::|$)/.test(id)) return 'short';
    if (/^browse:live(?::|$)/.test(id)) return 'live';
    if (/^browse:playlists(?::|$)/.test(id)) return 'playlist';
    if (/^browse:web(?::|-|$)/.test(id)) return 'site';
    if (/^browse:social(?::|-|$)/.test(id)) return 'social';
    if (/^browse:note(?::|-|$)/.test(id)) return 'other';
    return '';
  };
  const syncTypeSelection = nextCategory => {
    const type = navType(nextCategory);
    selectedTypes = type ? new Set([type]) : new Set();
    typeCheckboxes.forEach(input => { input.checked = selectedTypes.has(input.value); });
    if (type && typeFilterDisclosure) typeFilterDisclosure.open = true;
  };
  if (!params.has('types') && navType(category)) syncTypeSelection(category);
  // 種類フィルタを変更した際、左ナビの「動画/ショート」固定カテゴリが
  // 残って他種類を無条件に隠す事態を避ける。チャンネル単位の対象は維持。
  const prepareCategoryForTypeChange = () => {
    const m = /^browse:(?:video|short|live|playlists):(youtube-channel:[A-Za-z0-9_-]+)$/.exec(category);
    if (m) category = m[1];
    else if (/^browse:(?:video|short|live|playlists)(?:$|:)/.test(category)
      || /^browse:(?:web|social|note)(?:-|$)/.test(category)) category = '';
  };
  const matchesCategory = (record, selectedCategory = category) => {
    if (!selectedCategory) return true;
    if (selectedCategory === 'browse:playlists') return record.kind === 'playlist';
    if (selectedCategory === 'browse:video') return formatOf(record) === 'video';
    if (selectedCategory === 'browse:short') return formatOf(record) === 'short';
    if (selectedCategory === 'browse:live') return formatOf(record) === 'live';
    if (selectedCategory.startsWith('browse:playlists:')) {
      return record.kind === 'playlist' && record.playlistChannelId === selectedCategory.slice('browse:playlists:'.length);
    }
    if (selectedCategory.startsWith('browse:video:')) {
      const id = selectedCategory.slice('browse:video:'.length);
      return formatOf(record) === 'video' && record.ids.has(id);
    }
    if (selectedCategory.startsWith('browse:short:')) {
      const id = selectedCategory.slice('browse:short:'.length);
      return formatOf(record) === 'short' && record.ids.has(id);
    }
    if (selectedCategory.startsWith('browse:live:')) {
      const id = selectedCategory.slice('browse:live:'.length);
      return formatOf(record) === 'live' && record.ids.has(id);
    }
    // プレイリストそのものは一覧画面、個別プレイリストは所属動画を表示する。
    if (record.kind === 'playlist' && selectedCategory.startsWith('youtube-playlist:')) return false;
    // コレクション自身は元のItemの所属IDを持たないため、チャンネル親子関係も検索対象に含める。
    if (record.kind === 'playlist' && record.playlistChannelId === selectedCategory) return true;
    if (selectedCategory.startsWith('browse:youtube-group:')) {
      const group = selectedCategory.slice('browse:youtube-group:'.length);
      if (!['official','related','other'].includes(group)) return false;
      if (record.kind !== 'playlist' && !isVideo(record)) return false;
      const ids = [...record.ids].filter(id => id.startsWith('youtube-channel:'));
      if (record.kind === 'playlist' && record.playlistChannelId) ids.push(record.playlistChannelId);
      const groups = ids.map(id => categoryMetadata.get(id)?.channelGroup || 'other');
      // 未登録動画・未分類動画は「その他」。Book1の分類漏れは自動公式判定しない。
      return groups.length ? groups.includes(group) : group === 'other';
    }
    if (selectedCategory.startsWith('browse:channel-status:')) {
      const status = selectedCategory.slice('browse:channel-status:'.length);
      const ids = [...record.ids].filter(id => id.startsWith('youtube-channel:'));
      if (record.kind === 'playlist' && record.playlistChannelId) ids.push(record.playlistChannelId);
      return ids.some(id => (categoryMetadata.get(id)?.officiality || 'unknown') === status);
    }
    if (selectedCategory.startsWith('browse:web-type:')) {
      const id = selectedCategory.slice('browse:web-type:'.length);
      return virtualLabels.has(selectedCategory) && webKinds.has(record.kind) && record.platform === 'web' && record.websiteTypeId === id;
    }
    if (record.ids.has(selectedCategory)) return true;
    if (selectedCategory === 'browse:single') return formatOf(record) === 'video'
      && ![...record.ids].some(id => id.startsWith('youtube-channel:') || id.startsWith('youtube-playlist:'));
    if (selectedCategory === 'browse:social') return record.kind === 'social_profile' || record.kind === 'social_post';
    if (selectedCategory === 'browse:social-profiles') return record.kind === 'social_profile';
    if (selectedCategory === 'browse:social-posts') return record.kind === 'social_post' && ['x','instagram'].includes(record.platform);
    if (selectedCategory === 'browse:note-articles') return record.kind === 'article' && record.platform === 'note' && record.categoryId !== 'note_series';
    if (selectedCategory === 'browse:note-series') return record.kind === 'article' && record.platform === 'note' && record.categoryId === 'note_series';
    if (selectedCategory === 'browse:web-official') return webKinds.has(record.kind) &&
      (record.categoryId === 'official_site' || provenanceOf(record) === 'official');
    if (selectedCategory === 'browse:web-community') return webKinds.has(record.kind) &&
      (record.categoryId === 'community_site' || provenanceOf(record) === 'community');
    if (selectedCategory === 'browse:web-other') return webKinds.has(record.kind) &&
      !matchesCategory(record,'browse:web-official') && !matchesCategory(record,'browse:web-community');
    if (selectedCategory === 'browse:social-official') return record.kind === 'social_profile' &&
      (record.categoryId === 'official_social_profile' || provenanceOf(record) === 'official');
    if (selectedCategory === 'browse:social-community') return record.kind === 'social_profile' &&
      (record.categoryId === 'community_social_profile' || provenanceOf(record) === 'community');
    // 新ナビ「SNS > その他」は公式/関係者以外をまとめる。旧「有志・非公式」
    // サブカテゴリ廃止後も、communityまたは未分類プロフィールが消えないようにする。
    if (selectedCategory === 'browse:social-other') return record.kind === 'social_profile' &&
      !matchesCategory(record,'browse:social-official');
    if (selectedCategory === 'browse:video-official') return formatOf(record) === 'video' && videoRole(record) === 'official';
    if (selectedCategory === 'browse:video-channel') return formatOf(record) === 'video' && videoRole(record) === 'channel';
    if (selectedCategory === 'browse:video-community') return formatOf(record) === 'video' && videoRole(record) === 'community';
    if (selectedCategory === 'browse:video-open-mic') return formatOf(record) === 'video' && videoRole(record) === 'open_mic';
    if (selectedCategory === 'browse:video-guest') return formatOf(record) === 'video' && videoRole(record) === 'guest';
    if (selectedCategory === 'browse:video-related') return formatOf(record) === 'video' && videoRole(record) === 'related';
    return false;
  };
  const makeButton = (label, value) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-panel-muted focus-visible:outline';
    button.textContent = label;
    button.dataset.category = value;
    button.addEventListener('click', () => {
      category = value;
      syncTypeSelection(category);
      page = 1;
      update();
      document.getElementById('close-categories')?.click();
    });
    return button;
  };
  const makeGroup = (label, open = false) => {
    const details = document.createElement('details');
    details.open = open;
    details.className = 'mt-2';
    const summary = document.createElement('summary');
    summary.className = 'cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold hover:bg-panel-muted';
    summary.textContent = label;
    const children = document.createElement('div');
    children.className = 'ml-3 border-l border-line pl-2';
    details.append(summary, children);
    return {details, children};
  };
  const appendVirtual = id => {
    if (records.some(record => matchesCategory(record, id))) buttons?.append(makeButton(virtualLabels.get(id), id));
  };
  // 全コンテンツの種類別横断表示は上部フィルタに集約し、重複したサイドバー項目を設けない。
  // Hugo出力の分類リンクを先に表示し、DOM解析完了時に動的な階層メニューへ置換。
  const hasServerNavigation = Boolean(buttons?.querySelector('[data-server-nav-root]'));
  if (!hasServerNavigation) {
    buttons?.replaceChildren();
    buttons?.append(makeButton(ylText('allContents','すべてのコンテンツ'), ''));
  }

  // Book1の収集対象に存在しない投稿元チャンネルは、リンク所属を維持したままナビから除外する。
  // 例えば関連プレイリストに含まれる他者の演奏動画を独立番組として表示しない。
  const channels = categories.filter(([id, meta]) => id.startsWith('youtube-channel:')
    && meta.official !== false && !/^YouTube channel UC[A-Za-z0-9_-]{22}$/.test(meta.label));
  registeredChannelIds = new Set(channels.map(([id]) => id));
  const playlists = categories.filter(([id]) => id.startsWith('youtube-playlist:'));
  const channelByName = new Map();
  const normalize = label => label.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase(uiLocale);
  for (const [id, meta] of channels) {
    const name = normalize(meta.label);
    channelByName.set(name, [...(channelByName.get(name) || []), id]);
  }
  const nested = new Map(channels.map(([id]) => [id, []]));
  const ungrouped = [];
  const playlistChannels = new Map();
  for (const [id, meta] of playlists) {
    const explicit = meta.channelId ? 'youtube-channel:' + meta.channelId : '';
    const name = normalize(meta.channelName || '');
    const matches = explicit && nested.has(explicit) ? [explicit]
      : name ? channelByName.get(name) || [] : [];
    if (matches.length === 1) {
      nested.get(matches[0]).push([id, meta]);
      playlistChannels.set(id, matches[0]);
    } else {
      ungrouped.push([id, meta]);
    }
  }
  for (const record of records) {
    if (record.kind !== 'playlist') continue;
    const id = record.playlistId ? 'youtube-playlist:' + record.playlistId : '';
    const parent = playlistChannels.get(id);
    if (parent) record.playlistChannelId = parent;
  }

  // 非ホームページもHugoが出力する共通ツリーを使用する。テスト用の空DOMだけは従来生成にフォールバック。
  for (const [id, meta] of channels) {
    categoryLabels.set(`browse:video:${id}`, meta.label + ylText('suffixVideo','の動画'));
    categoryLabels.set(`browse:playlists:${id}`, meta.label + ylText('suffixPlaylist','のプレイリスト'));
    categoryLabels.set(`browse:short:${id}`, meta.label + ylText('suffixShort','のショート'));
    categoryLabels.set(`browse:live:${id}`, meta.label + ylText('suffixLive','のライブ'));
  }
  for (const [id,label] of virtualLabels) categoryLabels.set(id,label);
  if (!hasServerNavigation) {
  if (channels.length) {
    const group = makeGroup(ylText('navYoutubeChannels','YouTubeチャンネル'), true);
    for (const [id, meta] of channels) {
      const children = nested.get(id) || [];
      const channel = makeGroup(meta.label, category === id ||
        [`browse:video:${id}`,`browse:playlists:${id}`,`browse:short:${id}`,`browse:live:${id}`].includes(category) ||
        children.some(([playlistId]) => playlistId === category));
      channel.details.classList.add('ml-1');
      categoryLabels.set(`browse:video:${id}`, meta.label + ylText('suffixVideo','の動画'));
      channel.children.append(makeButton(ylText('typeVideo','動画'), `browse:video:${id}`));
      const playlistCategory = `browse:playlists:${id}`;
      categoryLabels.set(playlistCategory, meta.label + ylText('suffixPlaylist','のプレイリスト'));
      categoryLabels.set(`browse:short:${id}`, meta.label + ylText('suffixShort','のショート'));
      categoryLabels.set(`browse:live:${id}`, meta.label + ylText('suffixLive','のライブ'));
      const playlistGroup = makeGroup(ylText('typePlaylist','プレイリスト'), category === playlistCategory ||
        children.some(([playlistId]) => playlistId === category));
      // プレイリスト見出し自体を選んでも、リンク一覧へ切り替える。
      playlistGroup.details.querySelector('summary')?.addEventListener('click', () => {
        category = playlistCategory;
        syncTypeSelection(category);
        page = 1;
        update();
      });
      playlistGroup.children.append(makeButton(ylText('navPlaylistList','プレイリスト一覧'), playlistCategory));
      children.forEach(([playlistId, playlist]) => playlistGroup.children.append(makeButton(playlist.label, playlistId)));
      channel.children.append(playlistGroup.details);
      channel.children.append(makeButton(ylText('typeShort','ショート'), `browse:short:${id}`));
      channel.children.append(makeButton(ylText('typeLive','ライブ'), `browse:live:${id}`));
      group.children.append(channel.details);
    }
    buttons?.append(group.details);
  }
  if (ungrouped.length) {
    const group = makeGroup(ylText('navOtherPlaylists','その他のプレイリスト'), ungrouped.some(([id]) => id === category));
    ungrouped.forEach(([id, meta]) => group.children.append(makeButton(meta.label, id)));
    buttons?.append(group.details);
  }
  // 公式性の未確認データを自動で公式／有志扱いしない分類メニュー。
  const appendAvailable = (container, id) => {
    // 0件でもカテゴリーを表示して、新設分類の位置を編集者と閲覧者が確認できるようにする。
    categoryLabels.set(id, virtualLabels.get(id));
    container.append(makeButton(virtualLabels.get(id),id));
    return records.some(record => matchesCategory(record,id));
  };
  const relevantVideoIds = [
    'browse:video-official','browse:video-channel','browse:video-community',
    'browse:video-open-mic','browse:video-guest','browse:video-related','browse:single'
  ];
  if (relevantVideoIds.some(id => records.some(record => matchesCategory(record,id)))) {
    const group = makeGroup(ylText('navVideoPosition','動画の位置づけ'), relevantVideoIds.includes(category));
    for (const id of relevantVideoIds) appendAvailable(group.children,id);
    buttons?.append(group.details);
  }
  const siteGroupDefs = [
    [ylText('navOfficialRelated','公式関連'),['browse:web-official','browse:social-official']],
    [ylText('navCommunity','有志・非公式'),['browse:web-community','browse:social-community']],
    [ylText('navUnknown','公式性未確認'),['browse:web-other','browse:social-other']]
  ];
  const site = makeGroup(ylText('navSiteSocial','サイト・SNS'),siteGroupDefs.some(([,ids])=>ids.includes(category)));
  for(const [label, ids] of siteGroupDefs){
    const sub=makeGroup(label,ids.includes(category));
    for(const id of ids)appendAvailable(sub.children,id);
    site.children.append(sub.details);
  }
  const socialContent = makeGroup(ylText('navSocialNote','SNSコンテンツ・note'), ['browse:social-profiles','browse:social-posts','browse:note-articles','browse:note-series'].includes(category));
  for (const id of ['browse:social-profiles','browse:social-posts','browse:note-articles','browse:note-series']) appendAvailable(socialContent.children,id);
  site.children.append(socialContent.details);
  if (site.children.childElementCount) buttons?.append(site.details);

  // 記事・イベント・音声など、サイト/SNS/動画に該当しない既存の分類は残す。
  const known = new Set([...categories.filter(([id])=>id.startsWith('youtube-channel:')), ...playlists].map(([id]) => id));
  const siteLeafIds = new Set(['website','tool','social_profile','official_site','community_site','unverified_site',
    'program_site','personal_site','facility_site','web_service','membership_service',
    'official_social_profile','community_social_profile','unverified_social_profile','community','social_post','x_post','instagram_post','instagram_reel','note_article','note_series',
    'official_video','community_video','open_mic_video','guest_video','related_video_unverified',
    'video_episode','video_playlist']);
  const other = categories.filter(([id]) => !known.has(id) && id !== 'video' &&
    !siteLeafIds.has(id) && !id.startsWith('browse:'));
  if (other.length) {
    const group = makeGroup(ylText('navOtherCategories','その他のカテゴリー'), other.some(([id]) => id === category));
    other.forEach(([id, meta]) => group.children.append(makeButton(meta.label,id)));
    buttons?.append(group.details);
  }
  } // Hugoが共通ナビを提供する場合は二重生成しない。
  if (hasServerNavigation) {
    buttons?.addEventListener('click', event => {
      // Hugo共通ナビでも、プレイリスト見出しは一覧カテゴリの入口。
      // 旧JS生成ナビの操作を継承し、下層の「プレイリスト一覧」ボタンとも同じ結果にする。
      const summary = event.target.closest('summary');
      const disclosure = summary?.parentElement;
      const navGroup = disclosure?.dataset.navGroup || '';
      if (disclosure?.tagName === 'DETAILS' && navGroup.startsWith('playlists:')) {
        // 選択したグループが閉じてナビゲーションを見失わないよう開いたままにする。
        event.preventDefault();
        disclosure.open = true;
        category = 'browse:playlists:' + navGroup.slice('playlists:'.length);
        syncTypeSelection(category);
        page = 1;
        update();
        return;
      }
      const button = event.target.closest('button[data-category]');
      if (!button || !buttons.contains(button)) return;
      category = button.dataset.category || '';
      syncTypeSelection(category);
      page = 1;
      update();
      document.getElementById('close-categories')?.click();
    });
  }
  let prefetchFlight = null;
  const cancelPrefetch = () => {
    prefetchFlight?.controller.abort();
    prefetchFlight = null;
  };
  const prefetch = (matching,target) => {
    if (!remote || navigator.connection?.saveData || /^(slow-)?2g$/.test(navigator.connection?.effectiveType || '')) return;
    const chunks = requiredChunks(matching.slice((target-1)*pageSize,target*pageSize));
    if (chunks.length !== 1 || prefetchFlight?.chunk === chunks[0]) return;
    cancelPrefetch();
    const controller = new AbortController();
    const flight = {chunk:chunks[0],controller,promise:null};
    prefetchFlight = flight;
    flight.promise = fetchChunk(flight.chunk,controller.signal,'low').catch(()=>{}).finally(()=>{
      if (prefetchFlight === flight) prefetchFlight = null;
    });
  };
  const renderPagination = (pages,matching) => {
    for (const pagination of paginations) {
      pagination.replaceChildren();
      if (pages <= 1) continue;
      const add = (label, target, disabled = false, current = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.disabled = disabled;
        button.className = 'rounded-lg border border-line px-3 py-1.5 text-sm disabled:opacity-40';
        if (current) button.setAttribute('aria-current', 'page');
        if (!disabled && target === page + 1) {
          button.addEventListener('pointerenter',()=>prefetch(matching,target),{once:true});
          button.addEventListener('focus',()=>prefetch(matching,target),{once:true});
        }
        button.addEventListener('click', () => {
          page = target;
          update();
          // Keep the top pagination in view; scroll only when navigating from the bottom.
          if (pagination.id === 'pagination') {
            document.getElementById('pagination-top')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          }
        });
        pagination.append(button);
      };
      add(ylText('catalogPrevious','前へ'), page - 1, page === 1);
      const visible = new Set([1,pages,page-2,page-1,page,page+1,page+2].filter(n=>n>=1&&n<=pages));
      let previous = 0;
      for (const n of [...visible].sort((a,b)=>a-b)) {
        if (n > previous + 1) {
          const dots = document.createElement('span');
          dots.textContent = '…';
          dots.setAttribute('aria-hidden','true');
          pagination.append(dots);
        }
        add(String(n),n,false,n===page);
        previous=n;
      }
      add(ylText('catalogNext','次へ'), page + 1, page === pages);
    }
  };
  const compareItems = (a,b) => {
    if (sort === 'duration-asc' || sort === 'duration-desc') {
      // 未取得・非動画は必ず末尾。再生時間が同じ場合はタイトル順。
      const av = a.kind === 'video' && a.platform === 'youtube' && a.duration !== null;
      const bv = b.kind === 'video' && b.platform === 'youtube' && b.duration !== null;
      if (av !== bv) return av ? -1 : 1;
      // 未取得のYouTube動画は、再生時間を持たないサイト等より先に表示。
      if (!av) {
        const aVideo = a.kind === 'video' && a.platform === 'youtube';
        const bVideo = b.kind === 'video' && b.platform === 'youtube';
        if (aVideo !== bVideo) return aVideo ? -1 : 1;
      }
      if (av && a.duration !== b.duration) return sort === 'duration-desc' ? b.duration - a.duration : a.duration - b.duration;
      return a.title.localeCompare(b.title, uiLocale);
    }
    if (sort === 'likes-desc' || sort === 'likes-asc') {
      // 高評価数を取得できた動画だけを順位に含め、未取得を0と扱わない。
      const validA = a.kind === 'video' && a.platform === 'youtube' && Number.isSafeInteger(a.likes);
      const validB = b.kind === 'video' && b.platform === 'youtube' && Number.isSafeInteger(b.likes);
      if (validA !== validB) return validA ? -1 : 1;
      if (validA && a.likes !== b.likes) return sort === 'likes-desc' ? b.likes - a.likes : a.likes - b.likes;
      return a.title.localeCompare(b.title, uiLocale);
    }
    if (sort === 'views-desc' || sort === 'views-asc') {
      // 非動画と未取得の再生数は、どちらの方向でも最後に配置する。
      const aValid = a.kind === 'video' && a.platform === 'youtube' && Number.isSafeInteger(a.views);
      const bValid = b.kind === 'video' && b.platform === 'youtube' && Number.isSafeInteger(b.views);
      if (aValid !== bValid) return aValid ? -1 : 1;
      if (aValid && a.views !== b.views) return sort === 'views-desc' ? b.views - a.views : a.views - b.views;
      return a.title.localeCompare(b.title, uiLocale);
    }
    if (sort.startsWith('title-')) {
      const result = a.title.localeCompare(b.title, uiLocale);
      return sort === 'title-asc' ? result : -result;
    }
    const left = a.published, right = b.published;
    if (!Number.isFinite(left) && !Number.isFinite(right)) return 0;
    if (!Number.isFinite(left)) return 1;
    if (!Number.isFinite(right)) return -1;
    return sort === 'oldest' ? left - right : right - left;
  };
  const matchesAdvanced = record => {
    if (dateFrom || dateTo) {
      const date = dateField === 'updated' ? record.updatedDate : record.publishedDate;
      if (!validCalendarDate(date)) return false;
      if (dateFrom && date < dateFrom) return false;
      if (dateTo && date > dateTo) return false;
    }
    if (selectedPeople.size && ![...selectedPeople].some(id => record.personIds.has(id))) return false;
    return true;
  };
  let updateRevision = 0;
  let updateController = null;
  const showPendingResults = () => {
    catalog.classList.remove('catalog-ready');
    catalog.replaceChildren();
    renderedNodes.clear();
    if (count) count.textContent = '';
    if (empty) empty.hidden = true;
    paginations.forEach(node=>node.replaceChildren());
    pending();
  };
  const update = async () => {
    const revision = ++updateRevision;
    updateController?.abort();
    const controller = new AbortController();
    updateController = controller;
    renderPersonSelection();
    if (typeFilterStatus) {
      const labels = validTypes.filter(type => selectedTypes.has(type)).map(type => typeLabels[type]);
      typeFilterStatus.textContent = labels.length ? ylText('catalogSelectionPrefix','選択中：') + labels.join('・') : ylText('catalogAllShown','すべて表示');
    }
    const q = (search?.value || '').trim().toLocaleLowerCase(uiLocale);
    if (q && remote && !searchRows) {
      // 全文索引が届くまでは結果件数を確定しない。入力変更時は最新条件で再評価。
      cancelPrefetch();
      showPendingResults();
      ensureSearch().then(()=>{ if (revision === updateRevision) update(); }).catch(error=>{
        if (revision !== updateRevision) return;
        showFailure(error);
      });
      return;
    }
    const matching = records.filter(record => matchesCategory(record) && matchesType(record) && matchesAdvanced(record) &&
      (!q || (remote ? searchRows[record.item.index] : record.query).includes(q))).sort(compareItems);
    const pages = Math.max(1, Math.ceil(matching.length/pageSize));
    page = Math.min(Math.max(1,page),pages);
    const visibleRecords = matching.slice((page-1)*pageSize,page*pageSize);
    if (remote) {
      const chunks = requiredChunks(visibleRecords);
      const flight = prefetchFlight;
      if (flight && !chunks.includes(flight.chunk)) cancelPrefetch();
      if (chunks.length) {
        showPendingResults();
        try {
          if (flight && chunks.includes(flight.chunk)) await flight.promise;
          if (revision !== updateRevision || controller.signal.aborted) return;
          await fetchChunks(requiredChunks(visibleRecords),controller.signal);
        } catch (error) {
          if (revision !== updateRevision) return;
          controller.abort();
          showFailure(error);
          return;
        }
        if (revision !== updateRevision || controller.signal.aborted) return;
      }
    }
    const nextNodes = new Map();
    const visible = visibleRecords.map(record => {
      const ordinal = record.item.index;
      const item = remote ? (renderedNodes.get(ordinal) || materialize(record.item.attrs,bodyAt(ordinal))) : record.item;
      if (remote) nextNodes.set(ordinal,item);
      formatVisibleRecord(record,item);
      return item;
    });
    applyImageSizes(visible);
    if (!remote) while (catalog.firstChild) cardTemplate.content.append(catalog.firstChild);
    // 同じ先行カードはDOMを保持。再挿入による画像・フォーカス・描画位置のリセットを防ぐ。
    if (catalog.children.length !== visible.length || visible.some((node,i)=>catalog.children[i]!==node))
      catalog.replaceChildren(...visible);
    renderedNodes = nextNodes;
    if (remote) trimCache(visibleRecords);
    if (loading) loading.hidden = true;
    if (skeleton) skeleton.hidden = true;
    catalog.setAttribute('aria-busy','false');
    catalog.classList.add('catalog-ready');
    const label = categoryLabels.get(category) || virtualLabels.get(category)
      || (category.startsWith('browse:playlists:') ? ylText('navPlaylistList','プレイリスト一覧') : '')
      || (category.startsWith('browse:video:') ? ylText('typeVideo','動画') : '')
      || (category.startsWith('browse:short:') ? ylText('typeShort','ショート') : '')
      || (category.startsWith('browse:live:') ? ylText('typeLive','ライブ') : '')
      || ylText('allContents','すべてのコンテンツ');
    if (playlistTitle) playlistTitle.textContent = label;
    else if (selected) selected.textContent = label;
    const playlistId = category.startsWith('youtube-playlist:') ? category.slice('youtube-playlist:'.length) : '';
    if (playlistTitle && playlistTitleLink) {
      const external = /^[A-Za-z0-9_-]{2,100}$/.test(playlistId);
      playlistTitle.hidden = external;
      playlistTitleLink.hidden = !external;
      if (external) {
        playlistTitleLink.textContent = label + ' ↗';
        playlistTitleLink.href = 'https://www.youtube.com/playlist?list=' + encodeURIComponent(playlistId);
      }
    }
    if (count) count.textContent = ylText('catalogCount', '{matching} 件 / 全 {total} 件').replace('{matching}', String(matching.length)).replace('{total}', String(items.length));
    if (empty) empty.hidden = matching.length > 0 || items.length === 0;
    buttons?.querySelectorAll('button[data-category]').forEach(button => {
      button.setAttribute('aria-current', String(button.dataset.category === category));
      button.classList.toggle('bg-panel-muted', button.dataset.category === category);
    });
    window.YuruLinkCategoryState?.sync(category);
    renderPagination(pages,matching);
    const url = new URL(location.href);
    for (const [key,value] of [['category',category],['q',q],['page',page===1?'':String(page)],['size',pageSize===20?'':String(pageSize)],['sort',sort==='newest'?'':sort],['types',validTypes.filter(value=>selectedTypes.has(value)).join(',')],['date_field',dateField==='updated'?'updated':''],['from',dateFrom],['to',dateTo],['people',peopleDefinitions.filter(person=>selectedPeople.has(person.id)).map(person=>person.id).join(',')]]) {
      if (value) url.searchParams.set(key,value);
      else url.searchParams.delete(key);
    }
    // 過去の再生時間フィルタURLは受け付けず、共有URLからも除去する。
    url.searchParams.delete('duration');
    history.replaceState(null,'',url);
  };
  typeCheckboxes.forEach(input => input.addEventListener('change', () => {
    selectedTypes = new Set(typeCheckboxes.filter(el => el.checked).map(el => el.value));
    prepareCategoryForTypeChange();
    page = 1;
    update();
  }));
  document.getElementById('reset-content-type-filter')?.addEventListener('click', () => {
    selectedTypes.clear();
    typeCheckboxes.forEach(input => { input.checked = false; });
    prepareCategoryForTypeChange();
    page = 1;
    update();
  });
  dateFieldControl?.addEventListener('change',()=>{dateField=dateFieldControl.value==='updated'?'updated':'published';page=1;update();});
  dateFromControl?.addEventListener('change',()=>{dateFrom=initialDate(dateFromControl.value);page=1;update();});
  dateToControl?.addEventListener('change',()=>{dateTo=initialDate(dateToControl.value);page=1;update();});
  personCheckboxes.forEach(input=>input.addEventListener('change',()=>{
    selectedPeople = new Set(personCheckboxes.filter(el=>el.checked).map(el=>el.value));
    page=1;update();
  }));
  personClear?.addEventListener('click',()=>{
    selectedPeople.clear();
    personCheckboxes.forEach(input=>{input.checked=false;});
    page=1;update();
  });
  document.getElementById('reset-advanced-search')?.addEventListener('click',()=>{
    dateField='published';dateFrom='';dateTo='';selectedPeople.clear();
    if(dateFieldControl)dateFieldControl.value=dateField;
    if(dateFromControl)dateFromControl.value='';
    if(dateToControl)dateToControl.value='';
    personCheckboxes.forEach(input=>{input.checked=false;});
    page=1;update();
  });
  sortSelect?.addEventListener('change',()=>{sort=sortSelect.value;page=1;update();});
  search?.addEventListener('input',()=>{page=1;update();});
  pageSizeSelect?.addEventListener('change',()=>{pageSize=Number(pageSizeSelect.value);page=1;update();});
  window.addEventListener('popstate',()=>{
    const p = new URL(location.href).searchParams;
    category=p.get('category')||'';
    selectedTypes = parseTypes(p.get('types'));
    typeCheckboxes.forEach(input => { input.checked = selectedTypes.has(input.value); });
    if (selectedTypes.size && typeFilterDisclosure) typeFilterDisclosure.open = true;
    sort=validSorts.includes(p.get('sort')) ? p.get('sort') : 'newest';
    if (sortSelect) sortSelect.value=sort;
    if (search) search.value=p.get('q')||'';
    dateField=p.get('date_field')==='updated'?'updated':'published';
    dateFrom=initialDate(p.get('from'));dateTo=initialDate(p.get('to'));
    selectedPeople=parsePeople(p.get('people'));
    if(dateFieldControl)dateFieldControl.value=dateField;
    if(dateFromControl)dateFromControl.value=dateFrom;
    if(dateToControl)dateToControl.value=dateTo;
    personCheckboxes.forEach(input=>{input.checked=selectedPeople.has(input.value);});
    if ((dateFrom||dateTo||selectedPeople.size)&&advancedDetails)advancedDetails.open=true;
    page=Math.max(1,Number.parseInt(p.get('page'),10)||1);
    pageSize=[20,50,100].includes(Number(p.get('size'))) ? Number(p.get('size')) : 20;
    if (pageSizeSelect) pageSizeSelect.value=String(pageSize);
    update();
  });
  await update();
  // 初期URLでリスト表示の記憶を復元。既に非表示になった全件画像を走査しない。
  applyView(initialView);
})().catch(error => {
  console.error('YuruLink: catalog initialization failed', error);
  const loading = document.getElementById('catalog-loading');
  if (loading) { loading.hidden = false; loading.firstChild.textContent = ylText('catalogInitFailed', 'リンク一覧の初期化に失敗しました。再読み込みするか、HTML一覧を直接開いてください。'); }
});
})();
