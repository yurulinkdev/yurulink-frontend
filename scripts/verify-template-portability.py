"""Build isolated fixtures with no YuruLink configuration or production data.
YuruLinkの設定・本番データを持たない隔離フィクスチャをビルドする。
"""
from pathlib import Path
import json
import re
import shutil
import subprocess
import tempfile
import tomllib

ROOT = Path(__file__).resolve().parents[1]
COMMENT = re.compile(r"\{\{-?\s*/\*.*?\*/\s*-?\}\}", re.S)
JAPANESE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]")
ja = tomllib.loads((ROOT / "i18n/ja.toml").read_text())
en = tomllib.loads((ROOT / "i18n/en.toml").read_text())
assert ja.keys() == en.keys(), "Translation key sets differ"
for path in (ROOT / "layouts").rglob("*.html"):
    source = path.read_text()
    for comment in COMMENT.findall(source):
        assert "EN:" in comment and "JA:" in comment, f"Non-bilingual comment: {path}"
    assert not JAPANESE.search(COMMENT.sub("", source)), f"Japanese literal outside comment: {path}"
    for key in re.findall(r'\bi18n\s+"([a-zA-Z0-9_]+)"', source):
        assert key in ja, f"Missing translation key {key}: {path}"

def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)

def build(site, destination):
    result = subprocess.run(
        ["hugo", "--source", str(site), "--destination", str(destination), "--printI18nWarnings"],
        check=True, capture_output=True, text=True,
    )
    assert "MISSING_TRANSLATION" not in result.stdout + result.stderr, result.stdout + result.stderr

with tempfile.TemporaryDirectory(prefix="template-portability-") as tmp:
    site = Path(tmp) / "site"
    for name in ("layouts", "assets", "i18n", "static"):
        shutil.copytree(ROOT / name, site / name)
    write(site / "hugo.toml", 'baseURL = "https://example.invalid/demo/"\ntitle = "Example Archive"\ndefaultContentLanguage = "en"\ndisableKinds = ["taxonomy", "term", "RSS"]\n')
    for section in ("catalog", "catalog-data", "about", "submit"):
        write(site / "content" / section / "_index.md", f'---\ntitle: "{section}"\n---\nFixture page.\n')
    write(site / "content/_index.md", "---\ntitle: Home\n---\nIndependent welcome content.\n")
    write(site / "content/about/test.md", "---\ntitle: Example article\ndate: 2020-01-01\n---\nExample article text.\n")
    no_data = Path(tmp) / "no-data"
    build(site, no_data)
    html = (no_data / "index.html").read_text()
    assert "Example Archive" in html and "Independent welcome content." in html
    assert "YuruLink" not in html
    assert 'id="category-buttons"' not in html and 'id="analytics-consent"' not in html
    assert 'property="og:image"' not in html and 'rel="icon"' not in html
    assert 'href="/demo/help/"' not in html
    assert "The public catalog is not available yet." in (no_data / "catalog/index.html").read_text()
    assert "Example article text." in (no_data / "about/test/index.html").read_text()

    # Schema v2 with a different site name, channel, title, IDs and optional arrays omitted.
    # 別サイト名・チャンネル・タイトル・IDを持つschema v2。任意配列は省略する。
    catalog = {
        "schema_version": 2,
        "items": [
            {"id": "example:1", "status": "published", "kind": "website", "platform": "web",
             "title": "Fixture website", "url": "https://example.org/",
             "category_id": "fixture_leaf", "description": "New fixture description"},
            {"id": "example:2", "status": "published", "kind": "video", "platform": "youtube",
             "title": "Fixture video", "url": "https://www.youtube.com/watch?v=abcdefghijk",
             "published_at": "2026-01-01T00:00:00Z"},
            {"id": "example:3", "status": "draft", "kind": "website", "platform": "web",
             "title": "DO NOT PUBLISH", "url": "https://example.org/draft"},
        ],
        "programs": [{"id": "youtube-channel:UCfixture", "name": "Fixture channel", "order": 1}],
        "collections": [{"id": "youtube-playlist:PLfixture", "kind": "playlist", "title": "Fixture playlist"}],
    }
    write(site / "data/public/catalog.json", json.dumps(catalog))
    write(site / "data/taxonomy.json", json.dumps({"categories": [
        {"id": "fixture_category", "label": "Fixture category", "children": [
            {"id": "fixture_leaf", "label": "Fixture label"}]}]}))
    out = Path(tmp) / "alternate"
    build(site, out)
    html = (out / "catalog/index.html").read_text()
    fallback = (out / "catalog-data/index.html").read_text()
    assert "Fixture channel" in html
    assert "Items per page" in html and "20 items" in html
    assert 'href="/demo/catalog-data/"' in html
    assert 'data-index-url="/demo/' in html
    assert "Fixture website" in fallback and "Fixture label" in fallback and "Fixture playlist" in fallback
    assert "Fixture video" in fallback and "Unavailable" in fallback
    assert "DO NOT PUBLISH" not in fallback
    assert 'data-catalog-item' not in html and 'data-catalog-item' in fallback
    # A missing taxonomy must still permit all-content browsing.
    # 分類データがない場合も全件の閲覧は可能とする。
    (site / "data/taxonomy.json").unlink()
    empty_taxonomy = Path(tmp) / "no-taxonomy"
    build(site, empty_taxonomy)
    assert "Fixture website" in (empty_taxonomy / "catalog-data/index.html").read_text()
    # A catalog containing collections but no programs must not require a programs array.
    # programs配列を省略したカタログもビルドする。
    del catalog["programs"]
    write(site / "data/public/catalog.json", json.dumps(catalog))
    build(site, Path(tmp) / "no-programs")
print("Template portability checks passed (i18n, no data, alternate data, no taxonomy, no programs).")
