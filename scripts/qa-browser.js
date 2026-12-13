#!/usr/bin/env node
/**
 * First-session browser QA for the editorial folio.
 * Usage: node scripts/qa-browser.js [baseUrl]
 * Requires a running server and system Chrome.
 */
const puppeteer = require('puppeteer-core');

const BASE = process.argv[2] || 'http://127.0.0.1:3000';
const CHROME = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const fails = [];
  const ok = (name) => console.log('✓', name);
  const check = async (name, fn) => {
    try {
      await fn();
      ok(name);
    } catch (e) {
      fails.push(name + ': ' + e.message);
      console.error('✗', name, e.message);
    }
  };

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  await check('welcome landing', async () => {
    const res = await page.goto(BASE + '/welcome', { waitUntil: 'domcontentloaded' });
    assert(res && res.ok(), 'welcome HTTP ' + (res && res.status()));
    const copy = await page.evaluate(() => document.body.innerText);
    assert(/Red Letter/i.test(copy), 'missing brand');
    assert(/988/.test(copy), 'missing 988');
    const href = await page.$eval('a.btn', (a) => a.getAttribute('href'));
    assert(href === '/' || href.endsWith('/'), 'CTA should open the folio');
  });

  await check('fresh start wipes the last reader', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await page.evaluate(() => {
      localStorage.setItem('rla-onboarded', '1');
      localStorage.setItem('rla-letters-' + new Date().toISOString().slice(0, 10), '{"messages":[]}');
    });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'networkidle0' });
    const wiped = await page.evaluate(() => ({
      onboarded: localStorage.getItem('rla-onboarded'),
      title: !document.getElementById('onboarding').classList.contains('hidden'),
    }));
    assert(!wiped.onboarded, 'fresh=1 left the last reader');
    assert(wiped.title, 'fresh=1 should open the title page');
  });

  await check('title page, then lectio', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'networkidle0' });

    const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert(theme === 'light', 'default theme is ' + theme);
    const season = await page.evaluate(() => document.documentElement.getAttribute('data-season'));
    assert(season, 'church year missing');

    const onboarding = await page.$eval('#onboarding', (el) => ({
      hidden: el.classList.contains('hidden'),
      text: el.innerText,
    }));
    assert(!onboarding.hidden, 'title page should show');
    assert(/Turn the page/i.test(onboarding.text), 'missing Turn the page');
    assert(/988/.test(onboarding.text), 'title page missing crisis');
    assert(/Ask Him/i.test(onboarding.text) === false, 'must not say Ask Him');

    await page.click('#ob-ack');
    await page.click('#ob-open');
    await page.waitForSelector('#ob-need.on', { timeout: 4000 });
    await page.click('.tp-skip');
    await page.waitForFunction(() => document.getElementById('onboarding').classList.contains('hidden'), { timeout: 4000 });
    await page.waitForFunction(() => document.getElementById('sit-sheet').classList.contains('on'), { timeout: 8000 });
    const quote = await page.$eval('#sit-quote', (el) => el.textContent);
    assert(quote && quote.length > 8, 'lectio opened without a sentence');
    const marks = await page.$$eval('.sit-office span', (els) => els.map((e) => e.textContent.trim()));
    assert(marks.join(' ').includes('Reflect'), 'lectio missing Reflect leaf');
  });

  await check('respond writes Amen and a catchword', async () => {
    await page.evaluate(() => { if (typeof goSitReflect === 'function') goSitReflect(); });
    await page.waitForSelector('#sit-step-2.on');
    await page.evaluate(() => { if (typeof startSitRest === 'function') startSitRest(); });
    await page.waitForSelector('#sit-step-3.on');
    await page.evaluate(() => { if (typeof finishSitRest === 'function') finishSitRest(); });
    await page.waitForSelector('#sit-step-4.on');
    await page.evaluate(() => {
      const reply = document.getElementById('sit-reply');
      reply.value = 'Peace.';
      if (typeof keepSitReply === 'function') keepSitReply();
    });
    await page.waitForFunction(() => document.getElementById('amen').classList.contains('on'), { timeout: 4000 });
    const amenCite = await page.$eval('#amen-cite', (el) => el.textContent);
    assert(/KJV$/.test(amenCite), 'Amen cite has no translation: ' + amenCite);
  });

  await check('Today is a folio, not a dashboard', async () => {
    await page.waitForFunction(() => !document.getElementById('amen').classList.contains('on'), { timeout: 6000 });
    const today = await page.evaluate(() => ({
      season: document.documentElement.getAttribute('data-season'),
      seven: document.querySelectorAll('.seven-day').length,
      path: !!document.querySelector('#week-ribbon .forty-open'),
      silk: !!document.querySelector('.silk'),
      askHim: document.body.innerText.includes('Ask Him'),
      sitting: document.documentElement.classList.contains('sitting'),
    }));
    assert(today.season, 'season lost after sit');
    // In Advent and Lent the season's path takes the ribbon's place.
    assert(today.seven === 7 || today.path, 'expected 7 named days or the season\'s path, got ' + today.seven);
    assert(today.silk, 'silk ribbon missing');
    assert(!today.askHim, 'must not pretend the model is Jesus');
    assert(!today.sitting, 'chrome should return after sit');
    const flyleaf = await page.evaluate(() => {
      if (typeof paintEpigraph === 'function') paintEpigraph();
      const el = document.getElementById('epigraph-cite');
      return { hidden: document.getElementById('epigraph').hidden, cite: el ? el.textContent : '' };
    });
    assert(!flyleaf.hidden, 'flyleaf should show the earlier sitting');
    assert(/^(Matthew|Mark|Luke|John) \d+:\d+(?:[–-]\d+)?  ·  KJV$/.test(flyleaf.cite), 'flyleaf cite is not reference · KJV: ' + flyleaf.cite);
  });

  await check('a crisis line on every screen', async () => {
    for (const tab of ['today', 'seek', 'advisor', 'journal']) {
      const shown = await page.evaluate((t) => {
        switchTab(t);
        const pg = document.getElementById(t + '-page');
        const a = pg && pg.querySelector('a[href="tel:988"]');
        if (!a) return false;
        a.scrollIntoView({ block: 'center' });
        const r = a.getBoundingClientRect();
        return pg.classList.contains('active') && r.width > 0 && r.height > 0;
      }, tab);
      assert(shown, tab + ' has no visible 988 line');
    }
    const gate = await page.$eval('#chat-gate', (el) => el.textContent);
    assert(!/plus|coming soon|unlimited/i.test(gate), 'the gate is selling something');
    await page.evaluate(() => switchTab('today'));
  });

  await check('Advent peek opens the waiting path', async () => {
    await page.evaluate(() => localStorage.setItem('rla-onboarded', '1'));
    await page.goto(BASE + '/?advent=2026-11-29', { waitUntil: 'networkidle0' });
    const seen = await page.evaluate(() => ({
      season: document.documentElement.getAttribute('data-season'),
      label: document.getElementById('week-ribbon') && document.getElementById('week-ribbon').innerText,
      cite: null,
    }));
    assert(seen.season === 'advent', 'peek should turn the paper Advent, got ' + seen.season);
    assert(/Advent/i.test(seen.label || ''), 'ribbon missing Advent: ' + (seen.label || ''));
    assert(/Look Up|Sunday/i.test(seen.label || ''), 'First Sunday missing: ' + (seen.label || ''));
    assert(!/Ask Him/i.test(seen.label || ''), 'must not say Ask Him');
    await page.click('.forty-open');
    await page.waitForSelector('#sit-sheet.on', { timeout: 4000 });
    const sit = await page.evaluate(() => ({
      quote: document.getElementById('sit-quote').textContent,
      cite: document.getElementById('sit-cite').textContent,
    }));
    assert(/redemption draweth nigh/i.test(sit.quote), 'wrong First Sunday saying: ' + sit.quote);
    assert(/Luke 21:28/.test(sit.cite) && /KJV/.test(sit.cite), 'cite must name Luke 21:28 KJV: ' + sit.cite);
  });

  await check('Advent is one reading and one lit candle', async () => {
    await page.evaluate(() => localStorage.setItem('rla-onboarded', '1'));
    await page.goto(BASE + '/?advent=2026-11-29', { waitUntil: 'networkidle0' });
    const leaf = await page.evaluate(() => ({
      affHidden: document.getElementById('aff-card').hidden,
      eyebrow: document.querySelector('#word-card .eyebrow').textContent,
      title: document.getElementById('word-title').textContent,
      verse: document.getElementById('word-verse').textContent,
      passage: document.getElementById('word-passage').textContent,
      lit: [...document.querySelectorAll('.wreath span')].map((s) => s.className + ' ' + s.textContent.trim()),
    }));
    assert(leaf.affHidden, 'affirmation still a second reading');
    assert(leaf.eyebrow === 'The waiting', 'eyebrow ' + leaf.eyebrow);
    assert(leaf.title === 'Look Up', 'title ' + leaf.title);
    assert(/Luke 21:28/.test(leaf.verse) && /KJV/.test(leaf.verse), leaf.verse);
    assert(/redemption draweth nigh/i.test(leaf.passage), leaf.passage);
    assert(leaf.lit[0].includes('lit') && /Hope/.test(leaf.lit[0]), 'Hope candle: ' + leaf.lit.join('|'));
    assert(!leaf.lit.slice(1).some((s) => s.includes('lit')), 'too many candles lit: ' + leaf.lit.join('|'));
    const night = await page.evaluate(() => {
      // Before five o'clock the whole evening card is hidden and never painted;
      // only a visible card can show a second saying.
      const card = document.getElementById('vespers-card');
      const q = document.getElementById('vespers-quote');
      return { hidden: !card || card.hidden || !q || q.hidden, text: q ? q.textContent : '' };
    });
    if (!night.hidden) {
      assert(/redemption draweth nigh/i.test(night.text), 'compline showed another saying: ' + night.text);
    }
  });

  await check('a page left open overnight turns to Advent Sunday', async () => {
    // Saturday night before First Sunday; the phone sleeps with the room open.
    const sat = new Date(2026, 10, 28, 22, 0, 0).getTime();
    const sun = new Date(2026, 10, 29, 6, 30, 0).getTime();
    await page.evaluateOnNewDocument((t) => {
      const Real = Date;
      const shift = () => (window.__rlaNow || t) - Real.now();
      // eslint-disable-next-line no-global-assign
      Date = class extends Real {
        constructor(...a) { super(...(a.length ? a : [Real.now() + shift()])); }
        static now() { return Real.now() + shift(); }
      };
    }, sat);
    await page.evaluate(() => localStorage.setItem('rla-onboarded', '1'));
    await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
    const before = await page.evaluate(() => document.documentElement.getAttribute('data-season'));
    assert(before === 'ordinary', 'Saturday night should still be Ordinary Time, got ' + before);
    await page.evaluate((t) => {
      window.__rlaNow = t;
      document.dispatchEvent(new Event('visibilitychange'));
    }, sun);
    await page.waitForFunction(() => document.documentElement.getAttribute('data-season') === 'advent', { timeout: 4000 });
    // The paper turns at once; the leaf arrives after api/daily answers.
    await page.waitForFunction(() => /Luke 21:28/.test(document.getElementById('word-verse').textContent), { timeout: 4000 });
    const after = await page.evaluate(() => ({
      date: document.getElementById('today-date').textContent,
      verse: document.getElementById('word-verse').textContent,
    }));
    assert(/November 29/.test(after.date), 'date did not turn: ' + after.date);
    assert(/Luke 21:28/.test(after.verse), 'First Sunday saying missing: ' + after.verse);
  });

  await check('no page errors', async () => {
    assert(consoleErrors.length === 0, consoleErrors.join(' | '));
  });

  await browser.close();
  if (fails.length) {
    console.error('\n' + fails.length + ' failed');
    process.exit(1);
  }
  console.log('\nBrowser QA passed against', BASE);
}

main().catch((e) => { console.error(e); process.exit(1); });
