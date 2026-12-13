const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The house rules in AGENTS.md, checked against the page as shipped.
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function pageMarkup(id) {
  const open = new RegExp(`<div class="page( active)?" id="${id}">`);
  const m = open.exec(html);
  assert.ok(m, `${id} missing`);
  const start = m.index;
  const next = html.indexOf('<div class="page', start + 1);
  const end = next === -1 ? html.indexOf('<nav class="dock"', start) : next;
  return html.slice(start, end);
}

test('a crisis line on every screen', () => {
  for (const id of ['today-page', 'seek-page', 'advisor-page', 'journal-page']) {
    const markup = pageMarkup(id);
    assert.match(markup, /href="tel:988"/, `${id} has no 988`);
    assert.match(markup, /findahelpline\.com/, `${id} has no helpline`);
  }
  const title = html.slice(html.indexOf('id="onboarding"'), html.indexOf('</section>'));
  assert.match(title, /tel:988/, 'title page has no 988');
});

test('the room never sells and never pretends', () => {
  assert.doesNotMatch(html, /Ask Him/, 'never "Ask Him"');
  assert.doesNotMatch(html, /AI Jesus/, 'never "AI Jesus"');
  assert.doesNotMatch(html, /coming soon/i, 'no teaser for a tier that does not exist');
  assert.doesNotMatch(html, /\bPlus\b/, 'no "Plus" tier');
  assert.doesNotMatch(html, /\/week\b|weekly/i, 'never a weekly price');
});

test('a page left open turns to the new day when the reader returns', () => {
  // The browser check is `npm run qa` ("a page left open overnight turns to
  // Advent Sunday"); this keeps the wiring from being dropped in CI.
  assert.match(html, /function turnToNewDay\(\)/);
  assert.match(html, /addEventListener\('visibilitychange', turnToNewDay\)/);
  assert.match(html, /addEventListener\('pageshow', turnToNewDay\)/);
});

test('the service worker parses and carries no merge scars', () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
  assert.doesNotMatch(sw, /^(<<<<<<<|=======|>>>>>>>)/m, 'conflict markers in sw.js');
  assert.doesNotThrow(() => new Function(sw), 'sw.js does not parse');
  assert.match(sw, /^const CACHE = 'rla-v\d+';$/m);
  assert.doesNotMatch(html, /^(<<<<<<<|=======|>>>>>>>)/m, 'conflict markers in index.html');
});

test('a crisis line on every sheet that covers the screen, and onboarding keeps it', () => {
  for (const id of ['sit-sheet', 'blessing-sheet', 'share-sheet']) {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start > 0, `${id} missing`);
    const markup = html.slice(start, html.indexOf('</aside>', start));
    assert.match(markup, /href="tel:988"/, `${id} has no 988`);
    assert.match(markup, /findahelpline\.com/, `${id} has no helpline`);
  }
  const need = html.slice(html.indexOf('function showNeedStep'), html.indexOf('function chooseNeed'));
  assert.doesNotMatch(need, /tp-trust/, 'the need step must not hide the crisis line');
});
