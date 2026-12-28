const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

// Run on an interactive Windows desktop with FFmpeg on PATH.
async function run() {
  const profile = mkdtempSync(path.join(tmpdir(), 'flywindow-test-'));
  const file = path.join(profile, 'fullscreen.mp4');
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24',
    '-t', '30', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', file,
  ], { windowsHide: true });
  const executable = process.argv[2];
  const app = await _electron.launch({
    executablePath: executable || require('electron'),
    args: executable ? [] : [path.resolve(__dirname, '..')],
    env: { ...process.env, TVBOX_USER_DATA: profile },
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, file);
    await page.click('#open-local');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);

    async function checkScreen(fullscreen) {
      await page.waitForFunction(active => {
        const rect = document.querySelector('video').getBoundingClientRect();
        const fillsWindow = rect.x === 0 && rect.y === 0 && rect.width === innerWidth && rect.height === innerHeight;
        const fillsDisplay = Math.abs(innerHeight - screen.height) <= 1 && Math.abs(innerWidth - screen.width) <= 1;
        return active === fillsWindow && (!active || fillsDisplay);
      }, fullscreen);
      const native = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
      assert.equal(native, fullscreen);
    }

    await page.click('#fullscreen');
    await checkScreen(true);
    await page.keyboard.press('Escape');
    await checkScreen(false);
    await page.dblclick('#video');
    await checkScreen(true);
    await page.dblclick('#video');
    await checkScreen(false);
    await page.keyboard.press('f');
    await checkScreen(true);
    await page.keyboard.press('F11');
    await checkScreen(false);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('video').paused);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime >= 10);
    await page.click('#play-toggle');
    await page.waitForFunction(() => !document.querySelector('video').paused);
    await page.click('#back');
    assert.equal(await page.locator('video').evaluate(video => video.paused), true);
    assert.deepEqual(errors, []);
    console.log('Fullscreen, playback shortcuts and return navigation passed.');
  } finally {
    await app.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
