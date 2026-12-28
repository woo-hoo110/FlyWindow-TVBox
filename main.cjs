const { app, BrowserWindow, dialog, ipcMain, net, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

app.setName('飞窗 TVBox');
if (process.env.TVBOX_USER_DATA) app.setPath('userData', process.env.TVBOX_USER_DATA);
const maxBytes = 12 * 1024 * 1024;
const allowedFiles = new Set();
const configurationFolders = new Set();
let window;

function grantFile() {
  return path.join(app.getPath('userData'), 'local-config-folders.json');
}

function decode(bytes, label) {
  if (/gbk|gb2312|gb18030/i.test(label)) return new TextDecoder('gb18030').decode(bytes);
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

function validSender(event) {
  if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('无效的窗口请求');
  }
}

async function localText(file) {
  if ((await fs.stat(file)).size > maxBytes) throw new Error('配置文件超过 12 MB');
  return decode(await fs.readFile(file), '');
}

async function readResource(address, userAgent) {
  const url = new URL(address);
  if (url.protocol === 'file:') {
    const file = await fs.realpath(fileURLToPath(url));
    const inside = [...configurationFolders].some(folder => {
      const relative = path.relative(folder, file);
      return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    });
    if (!inside && !allowedFiles.has(file)) throw new Error('请通过「打开配置文件」选择这个文件');
    return { text: await localText(file), address: pathToFileURL(file).href };
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('请输入 HTTP 或 HTTPS 地址');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 13000);
  try {
    const headers = typeof userAgent === 'string' && userAgent ? { 'User-Agent': userAgent } : undefined;
    const response = await net.fetch(url.href, { signal: controller.signal, headers, credentials: 'omit' });
    if (!response.ok) throw new Error('来源返回 HTTP ' + response.status);
    if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
      throw new Error('来源为空或超过 12 MB');
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) throw new Error('来源超过 12 MB');
      chunks.push(value);
    }
    return {
      text: decode(Buffer.concat(chunks), response.headers.get('content-type') || ''),
      address: response.url || url.href,
    };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('连接超时，请检查片源地址或网络');
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

ipcMain.handle('tvbox:read', async (event, address, userAgent) => {
  validSender(event);
  return readResource(address, userAgent);
});

ipcMain.handle('tvbox:fullscreen', (event, enabled) => {
  validSender(event);
  window.setFullScreen(enabled === true);
  return window.isFullScreen();
});

ipcMain.handle('tvbox:open', async (event, kind) => {
  validSender(event);
  const configuration = kind === 'config';
  const result = await dialog.showOpenDialog(window, {
    title: configuration ? '打开 TVBox 配置或直播列表' : '打开本地视频',
    properties: ['openFile'],
    filters: configuration
      ? [{ name: '配置和播放列表', extensions: ['json', 'json5', 'txt', 'm3u', 'm3u8'] }]
      : [{ name: '视频', extensions: ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv'] }, { name: '所有文件', extensions: ['*'] }],
  });
  if (result.canceled) return null;
  const file = await fs.realpath(result.filePaths[0]);
  const address = pathToFileURL(file).href;
  if (!configuration) return { address, name: path.basename(file) };
  const content = await localText(file);
  allowedFiles.add(file);
  configurationFolders.add(path.dirname(file));
  await fs.writeFile(grantFile(), JSON.stringify([...configurationFolders]), 'utf8');
  return { address, text: content };
});

app.whenReady().then(async () => {
  try {
    const folders = JSON.parse(await fs.readFile(grantFile(), 'utf8'));
    if (Array.isArray(folders)) {
      for (const folder of folders) {
        if (typeof folder === 'string' && path.isAbsolute(folder)) configurationFolders.add(folder);
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Unable to read local configuration folders:', error.message);
  }
  const playbackSession = session.fromPartition('persist:tvbox');
  playbackSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  playbackSession.setPermissionCheckHandler(() => false);
  playbackSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.webContentsId !== window?.webContents.id || details.resourceType !== 'xhr') return callback({});
    const headers = { ...details.responseHeaders };
    for (const key of Object.keys(headers)) {
      if (/^access-control-allow-origin$/i.test(key)) delete headers[key];
    }
    headers['Access-Control-Allow-Origin'] = ['*'];
    callback({ responseHeaders: headers });
  });
  window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 740,
    minHeight: 550,
    title: '飞窗 TVBox',
    icon: path.join(__dirname, 'app', 'icon.ico'),
    backgroundColor: '#0e1015',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      session: playbackSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.removeMenu();
  for (const event of ['enter-full-screen', 'leave-full-screen']) {
    window.on(event, () => window.webContents.send('tvbox:screen-change', window.isFullScreen()));
  }
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.loadFile('app/index.html');
});

app.on('window-all-closed', () => app.quit());
