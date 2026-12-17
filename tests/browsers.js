const {chromium, firefox, webkit} = require('playwright');
const {mkdtempSync, mkdirSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');

async function runBrowsers(check) {
  for (const engine of [chromium, firefox, webkit]) {
    if (engine !== chromium && !process.argv.includes('--' + engine.name())) continue;
    const options = {};
    let home;
    try {
      // A Mac without an initialized Firefox profile can fail before Playwright
      // connects. Give Firefox a disposable home, independent of the user's.
      if (engine === firefox && process.platform === 'darwin') {
        home = mkdtempSync(join(tmpdir(), 'sta-firefox-'));
        for (const dir of ['Library/Application Support', 'Library/Caches', 'Downloads']) {
          mkdirSync(join(home, dir), {recursive: true});
        }
        options.env = {...process.env, CFFIXED_USER_HOME: home};
      }
      const browser = await engine.launch(options);
      try {
        await check(browser, engine.name());
      } finally {
        await browser.close();
      }
    } finally {
      if (home) rmSync(home, {recursive: true, force: true, maxRetries: 3});
    }
  }
}

module.exports = {runBrowsers};
