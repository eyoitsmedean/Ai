const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A tab or installed app left open overnight must not keep yesterday's page.
// The behaviour itself is checked in a browser with a faked clock; this keeps
// the wiring from being dropped.
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('a page left open overnight repaints the season and the ribbon', () => {
  const body = /function turnDay\(\) \{([\s\S]*?)\n\}/.exec(html);
  assert.ok(body, 'turnDay is missing');
  assert.match(body[1], /applySeason\(\)/);
  assert.match(body[1], /paintSeven\(\)/);
  assert.match(body[1], /updateDateUI\(\)/);
  assert.match(html, /addEventListener\('visibilitychange', turnDay\)/);
  assert.match(html, /addEventListener\('pageshow', turnDay\)/);
  assert.match(html, /setInterval\(turnDay, /);
  assert.match(html, /function startApp\(\) \{[\s\S]*?paintedDay = todayStr\(\)/);
});
