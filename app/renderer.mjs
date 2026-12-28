import Hls from 'hls.js';
import JSON5 from 'json5';
import { icon, setupControls } from './controls.mjs';
import { cmsUrl, episodeGroups, parseConfig, parsePlaylist, urlOf } from './formats.mjs';

const $ = id => document.getElementById(id);
const video = $('video');
setupControls(video);
const titles = { home: '直链播放', vod: '影视点播', live: '直播', history: '播放记录', sources: '片源管理', player: '播放器' };
const state = {
  page: 'home',
  back: 'home',
  config: load('config', null),
  history: load('history', []),
  vod: { id: 0, site: '', query: '', category: '', page: 1, pages: 1, categories: [], loaded: false },
  live: { id: 0, channels: [], loaded: false, limit: 120 },
  configRequest: 0,
  options: [],
  playback: null,
};
let hls;
let noticeTimer;

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { showNotice('本机存储已满，部分设置无法保存。'); }
}

function showNotice(message) {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').hidden = !message;
  if (message) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 7000);
}

function errorText(error) {
  return String(error?.message || error).replace(/^Error invoking remote method '[^']+': Error: /, '');
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, onClick, className) {
  const button = element('button', label, className);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function fillSelect(select, options) {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  select.disabled = !options.length;
}

function setPage(page) {
  if (page === 'player' && !state.playback) return;
  if (state.page === 'player' && page !== 'player') {
    rememberPosition();
    video.pause();
  }
  state.page = page;
  showNotice('');
  for (const key of Object.keys(titles)) $(key).hidden = key !== page;
  for (const button of document.querySelectorAll('.sidebar [data-page]')) {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('page-label').textContent = titles[page];
  $('vod-form').hidden = page !== 'vod' || !state.sites.length;
  $('now-playing').hidden = page === 'player' || !state.playback;
  window.scrollTo(0, 0);
  if (page === 'vod' && !state.vod.loaded) void loadVod(2);
  if (page === 'live' && !state.live.loaded) void loadLive();
  if (page === 'home' || page === 'history') renderHistory();
}

function applyConfig(config) {
  state.config = config;
  state.vod.id++;
  state.live.id++;
  Object.assign(state.vod, { site: '', category: '', query: '', page: 1, categories: [], loaded: false });
  Object.assign(state.live, { channels: [], loaded: false, limit: 120 });
  const sites = config?.sites || [];
  state.sites = sites;
  $('welcome').hidden = sites.length > 0;
  $('catalog-view').hidden = !sites.length;
  $('welcome-title').textContent = config ? '当前订阅没有兼容的点播接口' : '欢迎使用飞窗';
  $('welcome-note').textContent = config
    ? '你可以更换订阅，或直接播放本地文件与网络视频。'
    : '导入自己的 TVBox 配置或直播列表，也可以直接打开视频。';
  const lives = config?.lives || [];
  $('browse-live').hidden = !lives.length;
  $('live-import').hidden = !!lives.length;
  $('live-toolbar').hidden = !lives.length;
  fillSelect($('vod-source'), sites.map(({ name }, index) => [index, name]));
  const preferred = sites.findIndex(site => site.api === load('preferredSite', ''));
  $('vod-source').selectedIndex = Math.max(preferred, 0);
  fillSelect($('live-source'), lives.map(({ name }, index) => [index, name]));
  $('vod-query').value = '';
  $('live-query').value = '';
  const summary = $('config-summary');
  summary.hidden = !config;
  summary.replaceChildren();
  if (!config) return;
  summary.append(element('h2', '当前订阅'));
  summary.append(element('p', config.address, 'muted address'));
  summary.append(element('p', '订阅内点播接口 ' + config.sites.length + ' 个 · 直播列表 ' + lives.length + ' 个'));
  if (sites.length) summary.append(action('浏览影视', () => setPage('vod'), 'primary'));
  if (lives.length) summary.append(action('浏览直播', () => setPage('live'), 'primary'));
  if (config.skipped.length) {
    const details = element('details');
    details.append(element('summary', '暂不兼容的点播源 ' + config.skipped.length + ' 个'));
    const list = element('ul');
    for (const name of config.skipped) list.append(element('li', name));
    details.append(list);
    summary.append(details);
  }
}

async function importConfig(getData) {
  const id = ++state.configRequest;
  $('config-status').textContent = '正在读取订阅…';
  try {
    const result = await getData();
    if (id !== state.configRequest) return;
    if (!result) {
      $('config-status').textContent = '已取消选择。';
      return;
    }
    const config = parseConfig(result.text, result.address, JSON5.parse);
    if (config.options) {
      state.options = config.options;
      fillSelect($('config-choice'), config.options.map(({ name }, index) => [index, name]));
      $('config-options').hidden = false;
      $('config-status').textContent = '选择一个子订阅。';
      return;
    }
    $('config-options').hidden = true;
    applyConfig(config);
    save('config', config);
    $('config-status').textContent = config.sites.length || config.lives.length
      ? '已导入订阅。' : '配置中只有暂不兼容的插件，请更换订阅。';
  } catch (error) {
    if (id === state.configRequest) $('config-status').textContent = '导入失败。' + errorText(error);
  }
}

function xmlRecord(node) {
  return Object.fromEntries(Array.from(node.children, child => [
    child.localName === 'dl' ? 'vod_play_url' : child.localName,
    child.localName === 'dl' ? Array.from(child.children, episode => episode.textContent).join('$$$') : child.textContent,
  ]).concat(node.querySelector('dl dd')
    ? [['vod_play_from', Array.from(node.querySelectorAll('dl dd'), dd => dd.getAttribute('flag')).join('$$$')]]
    : []));
}

function readCatalog(text) {
  if (!text.trimStart().startsWith('<')) {
    const data = JSON.parse(text);
    if (!Array.isArray(data?.list)) throw new Error('点播接口未返回影片列表');
    return { list: data.list, categories: data.class || [], pages: Number(data.pagecount) || 1 };
  }
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const list = xml.querySelector('list');
  if (!list || xml.querySelector('parsererror')) throw new Error('点播接口未返回有效的 XML 列表');
  return {
    list: Array.from(list.querySelectorAll('video'), xmlRecord),
    categories: Array.from(xml.querySelectorAll('class ty'), node => ({ type_id: node.id, type_name: node.textContent })),
    pages: Number(list.getAttribute('pagecount')) || 1,
  };
}

function movieInfo(item, base) {
  return {
    id: item.vod_id ?? item.id,
    name: String(item.vod_name || item.name || '未命名影片'),
    image: urlOf(item.vod_pic || item.pic, base),
    tag: String(item.vod_remarks || item.note || item.type_name || item.type || ''),
  };
}

function synopsis(item) {
  return String(item.vod_blurb || item.vod_content || item.des || item.vod_actor || '')
    .replace(/<[^>]*>|&nbsp;|\s+/g, ' ').trim().slice(0, 600);
}

function metadata(item) {
  return [item.vod_year, item.vod_area, item.type_name || item.type, item.vod_remarks].filter(Boolean).join('  ·  ');
}

function cover(movie) {
  const image = element('img');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => image.remove());
  image.src = movie.image;
  return image;
}

function renderFeature(site, items, base) {
  const feature = $('feature');
  const picks = items.filter(item => item && movieInfo(item, base).image).slice(0, 5);
  if (!picks.length) return;
  let index = 0;
  const slides = element('div', null, 'slides');
  const controls = element('div', null, 'feature-controls');
  function show(next) {
    index = (next + picks.length) % picks.length;
    const item = picks[index];
    const movie = movieInfo(item, base);
    const copy = element('div', null, 'feature-copy');
    const open = () => openMovie(site, item, movie);
    const details = action('查看详情', open, 'primary');
    details.append(icon('ChevronRight'));
    copy.append(element('small', metadata(item)), element('h1', movie.name),
      element('p', synopsis(item)), details);
    const backdrop = cover(movie);
    backdrop.className = 'backdrop';
    const poster = action(null, open, 'feature-poster');
    poster.setAttribute('aria-label', '查看' + movie.name);
    poster.append(cover(movie));
    slides.replaceChildren(backdrop, copy, poster);
    for (const [i, dot] of controls.querySelectorAll('.dot').entries()) {
      dot.setAttribute('aria-pressed', String(i === index));
    }
  }
  function arrow(delta, name) {
    const button = action(null, () => show(index + delta), 'quiet');
    button.setAttribute('aria-label', name);
    button.append(icon(delta > 0 ? 'ChevronRight' : 'ChevronLeft'));
    return button;
  }
  controls.append(arrow(-1, '上一部'));
  picks.forEach((item, i) => {
    const dot = action(null, () => show(i), 'dot');
    dot.setAttribute('aria-label', '预览' + movieInfo(item, base).name);
    controls.append(dot);
  });
  controls.append(arrow(1, '下一部'));
  controls.hidden = picks.length < 2;
  feature.replaceChildren(slides, controls);
  show(0);
  feature.hidden = false;
}

$('refresh').onclick = () => loadVod();
function renderCategories() {
  const pane = $('categories');
  const entries = [{ type_id: '', type_name: '全部' }, ...state.vod.categories];
  pane.replaceChildren(...(entries.length > 1 ? entries.map(item => {
    const category = String(item.type_id);
    const button = action(item.type_name, () => {
      $('vod-query').value = '';
      Object.assign(state.vod, { category, page: 1, query: '' });
      void loadVod();
    });
    button.setAttribute('aria-pressed', String(category === state.vod.category && !state.vod.query));
    return button;
  }) : []));
}

async function loadVod(retries = 0) {
  const vod = state.vod;
  const id = ++vod.id;
  const site = state.sites[$('vod-source').value];
  $('feature').hidden = true;
  $('vod-title').textContent = vod.query ? '搜索结果 · ' + vod.query : '最近更新';
  const status = $('vod-status');
  const movies = $('movies');
  movies.replaceChildren();
  $('pagination').hidden = true;
  $('vod-query').disabled = $('vod-search').disabled = !site?.searchable;
  vod.loaded = true;
  if (!site) {
    renderCategories();
    status.textContent = '当前订阅没有兼容的点播源。可在「片源管理」导入支持的配置。';
    return;
  }
  if (vod.site !== String($('vod-source').value)) {
    vod.site = String($('vod-source').value);
    vod.categories = [];
  }
  renderCategories();
  status.textContent = '正在加载 ' + site.name + '…';
  movies.setAttribute('aria-busy', 'true');
  try {
    const actionName = site.type === 0 || vod.query ? 'list' : 'detail';
    const address = cmsUrl(site, actionName, { wd: vod.query, t: vod.query ? '' : vod.category, pg: vod.page });
    const resource = await window.tvbox.read(address);
    if (id !== vod.id) return;
    const catalog = readCatalog(resource.text);
    if (!catalog.list.length && !vod.query && !vod.category && vod.page === 1) throw new Error('片源没有返回影片');
    const { categories, pages } = catalog;
    let list = catalog.list;
    if (Array.isArray(categories) && categories.length) vod.categories = categories;
    if (!vod.categories.length && actionName !== 'list') {
      window.tvbox.read(cmsUrl(site, 'list', { pg: 1 })).then(result => {
        if (id !== vod.id) return;
        const extra = readCatalog(result.text).categories;
        if (Array.isArray(extra)) vod.categories = extra;
        renderCategories();
      }).catch(() => {});
    }
    if (list.length && !list.some(item => item.vod_pic || item.pic)) {
      const ids = list.map(item => item.vod_id ?? item.id).filter(Boolean).join(',');
      if (ids) {
        try {
          const detail = await window.tvbox.read(cmsUrl(site, site.type === 0 ? 'videolist' : 'detail', { ids }));
          const byId = new Map(readCatalog(detail.text).list.map(item => [String(item.vod_id ?? item.id), item]));
          list = list.map(item => byId.get(String(item.vod_id ?? item.id)) || item);
        } catch { /* Keep the original list when bulk detail is unavailable. */ }
        if (id !== vod.id) return;
      }
    }
    if (list.length) save('preferredSite', site.api);
    vod.pages = pages;
    renderCategories();
    if (!vod.query && vod.page === 1) renderFeature(site, list, resource.address);
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const movie = movieInfo(item, resource.address);
      const button = action(null, () => void openMovie(site, item, movie), 'movie');
      button.setAttribute('aria-label', movie.name);
      const poster = element('span', null, 'poster');
      poster.setAttribute('aria-hidden', 'true');
      poster.append(icon('Clapperboard'));
      if (movie.image) {
        const image = element('img');
        image.alt = '';
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.src = movie.image;
        image.addEventListener('error', () => image.remove());
        poster.append(image);
      }
      if (movie.tag) poster.append(element('small', movie.tag));
      const hover = element('span', null, 'watch');
      hover.append(icon('Play'));
      poster.append(hover);
      button.append(poster, element('strong', movie.name));
      movies.append(button);
    }
    status.textContent = list.length ? '' : '没有找到影片。';
    const category = vod.categories.find(item => String(item.type_id) === vod.category);
    if (category && !vod.query) $('vod-title').textContent = category.type_name;
    $('pagination').hidden = vod.page === 1 && pages <= 1;
    $('page-number').textContent = vod.page + ' / ' + pages;
    $('prev').disabled = vod.page <= 1;
    $('next').disabled = vod.page >= pages;
  } catch (error) {
    if (id === vod.id) {
      if (retries > 0 && state.sites.length > 1 && !vod.query && !vod.category && vod.page === 1) {
        $('vod-source').selectedIndex = ($('vod-source').selectedIndex + 1) % state.sites.length;
        return loadVod(Math.min(retries, state.sites.length - 1) - 1);
      }
      vod.loaded = false;
      status.textContent = '点播加载失败。' + errorText(error);
    }
  } finally {
    if (id === vod.id) movies.removeAttribute('aria-busy');
  }
}

async function openMovie(site, item, movie) {
  const id = ++state.vod.id;
  const dialog = $('details');
  const body = $('detail-body');
  const heading = element('h2', movie.name);
  heading.id = 'detail-title';
  const info = element('div');
  const message = element('p', '正在读取线路…', 'muted');
  info.append(heading, message);
  body.replaceChildren(info);
  if (movie.image) body.prepend(cover(movie));
  $('detail-lines').replaceChildren();
  $('detail-episodes').replaceChildren();
  dialog.showModal();
  try {
    let groups = episodeGroups(item, site.api);
    if (!groups.length && movie.id != null && movie.id !== '') {
      const address = cmsUrl(site, site.type === 0 ? 'videolist' : 'detail', { ids: movie.id });
      const data = await window.tvbox.read(address);
      item = readCatalog(data.text).list[0] || item;
      groups = episodeGroups(item, data.address);
    }
    if (id !== state.vod.id) return;
    message.textContent = metadata(item);
    info.append(element('p', synopsis(item), 'description'));
    if (!groups.length) {
      info.append(element('p', '没有视频直链，请切换片源搜索这部影片。'));
      return;
    }
    function start(line, episode) {
      dialog.close();
      openPlayer(movie.name, groups, 'vod', false, 0, line, episode);
    }
    function select(line) {
      $('detail-lines').replaceChildren(...groups.map((group, index) => {
        const button = action(group.name, () => select(index));
        button.setAttribute('aria-pressed', String(index === line));
        return button;
      }));
      $('detail-episodes').replaceChildren(...groups[line].episodes.map((episode, index) =>
        action(episode.name, () => start(line, index))));
      play.onclick = () => start(line, 0);
    }
    const play = element('button', '立即播放', 'primary');
    play.prepend(icon('Play'));
    info.append(play);
    select(0);
  } catch (error) {
    if (id === state.vod.id) message.textContent = '获取线路失败。' + errorText(error);
  }
}

async function loadLive() {
  const id = ++state.live.id;
  const source = state.config?.lives[$('live-source').value];
  state.live.loaded = true;
  state.live.channels = [];
  state.live.limit = 120;
  fillSelect($('live-group'), []);
  $('channels').replaceChildren();
  $('more-channels').hidden = true;
  if (!source) {
    $('live-status').textContent = '还没有直播列表。请在「片源管理」导入。';
    return;
  }
  $('live-status').textContent = '正在加载 ' + source.name + '…';
  try {
    let channels = source.channels;
    if (!channels) {
      const resource = await window.tvbox.read(source.address, source.ua);
      channels = parsePlaylist(resource.text, resource.address);
    }
    if (id !== state.live.id) return;
    state.live.channels = channels;
    const groups = [...new Set(channels.map(channel => channel.group))];
    fillSelect($('live-group'), [['', '全部分组'], ...groups.map(group => [group, group])]);
    renderChannels();
  } catch (error) {
    if (id === state.live.id) {
      state.live.loaded = false;
      $('live-status').textContent = '直播列表加载失败。' + errorText(error);
    }
  }
}

function renderChannels() {
  const group = $('live-group').value;
  const query = $('live-query').value.trim().toLowerCase();
  const channels = state.live.channels.filter(channel =>
    (!group || channel.group === group) && channel.name.toLowerCase().includes(query));
  $('live-status').textContent = channels.length ? channels.length + ' 个频道' : '没有找到可播放的频道。';
  $('channels').replaceChildren(...channels.slice(0, state.live.limit).map(channel => {
    const row = action(null, () => openPlayer(channel.name, channel.urls.map((address, index) => ({
      name: '线路 ' + (index + 1),
      episodes: [{ name: channel.name, address }],
    })), 'live', true), 'list-item');
    row.append(element('span', channel.name), element('span', channel.group + ' · ' + channel.urls.length + ' 条线路'));
    return row;
  }));
  $('more-channels').hidden = channels.length <= state.live.limit;
}

function openPlayer(name, groups, from, live = false, position = 0, line = 0, episode = 0) {
  rememberPosition();
  state.returnScroll = window.scrollY;
  state.back = from;
  state.playback = { name, groups, line, episode, live, position };
  $('player-title').textContent = name;
  setPage('player');
  playEpisode();
}

function openSingle(name, address, back, position = 0, live = false) {
  openPlayer(name, [{ name: '默认线路', episodes: [{ name, address }] }], back, live, position);
}

function activeEpisode() {
  const playback = state.playback;
  return playback?.groups[playback.line]?.episodes[playback.episode];
}

function playEpisode() {
  const playback = state.playback;
  const episode = activeEpisode();
  const line = playback.groups[playback.line];
  const extra = episode.name === playback.name ? '' : episode.name;
  $('episode-name').textContent = extra;
  $('screen-title').textContent = [playback.name, extra].filter(Boolean).join(' · ');
  $('next-episode').hidden = playback.episode >= line.episodes.length - 1;
  $('next-episode').onclick = () => $('player-episodes').children[playback.episode + 1]?.click();
  $('retry').hidden = true;
  $('lines').replaceChildren(...(playback.groups.length > 1 ? playback.groups.map((group, index) => {
    const button = action(group.name, () => {
      if (playback.line === index) return;
      rememberPosition();
      playback.line = index;
      playback.episode = Math.min(playback.episode, group.episodes.length - 1);
      playback.position = 0;
      playEpisode();
    });
    button.setAttribute('aria-pressed', String(index === playback.line));
    return button;
  }) : []));
  $('player-episodes').replaceChildren(...(line.episodes.length > 1 ? line.episodes.map((item, index) => {
    const button = action(item.name, () => {
      if (playback.episode === index) return;
      rememberPosition();
      playback.episode = index;
      playback.position = 0;
      playEpisode();
    });
    button.setAttribute('aria-pressed', String(index === playback.episode));
    return button;
  }) : []));
  startMedia(episode.address, /\.m3u8?(?:$|[?#])/i.test(episode.address));
}

$('retry').onclick = playEpisode;
function failed(message) {
  $('player-status').textContent = message;
  $('retry').hidden = false;
}

function startMedia(address, useHls) {
  if (hls) hls.destroy();
  hls = null;
  video.pause();
  video.removeAttribute('src');
  video.load();
  const playback = state.playback;
  $('player-status').textContent = '正在连接…';
  playback.tryHls = !useHls && /^https?:/.test(address) && !/\.(mp4|webm|m4v|ogv|mov)(?:$|[?#])/i.test(address);
  playback.started = false;
  const start = () => {
    if (state.page !== 'player' || playback !== state.playback) return;
    void video.play().catch(error => {
      if (error.name === 'NotAllowedError' && state.playback === playback) $('player-status').textContent = '点击播放器中的播放按钮开始。';
    });
  };
  if (useHls && Hls.isSupported()) {
    const player = new Hls({ enableWorker: false, xhrSetup: xhr => { xhr.withCredentials = false; } });
    hls = player;
    player.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal && hls === player) {
        player.destroy();
        hls = null;
        failed('HLS 播放失败。请检查网络或切换线路。');
      }
    });
    player.on(Hls.Events.MANIFEST_PARSED, start);
    player.loadSource(address);
    player.attachMedia(video);
  } else {
    video.src = address;
    start();
  }
}

function rememberPosition() {
  if (!state.playback?.started) return;
  const { name, live } = state.playback;
  const episode = activeEpisode();
  const time = video.currentTime;
  const position = live || video.ended || !Number.isFinite(time) ? 0 : time;
  const entry = { name, address: episode.address, episode: episode.name, position, live };
  state.history = [entry, ...state.history.filter(item => item.address !== entry.address)].slice(0, 40);
  save('history', state.history);
  if (state.page === 'home' || state.page === 'history') renderHistory();
}

function renderHistory() {
  for (const [id, count, page] of [['recent', 4, 'home'], ['history-list', 40, 'history']]) {
    const target = $(id);
    target.replaceChildren(...state.history.slice(0, count).map(entry => {
      const row = action(null, () => openSingle(entry.name, entry.address, page, entry.position, entry.live), 'list-item');
      const label = entry.episode && entry.episode !== entry.name ? entry.name + ' · ' + entry.episode : entry.name;
      const seconds = Math.floor(entry.position || 0);
      const position = seconds ? '继续播放 ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '播放';
      row.append(element('span', label), element('span', position));
      return row;
    }));
    if (!state.history.length) target.append(element('p', '还没有播放记录。', 'empty'));
  }
}

document.querySelectorAll('[data-page]').forEach(button =>
  button.addEventListener('click', () => setPage(button.dataset.page)));
$('now-playing').addEventListener('click', () => setPage('player'));
$('back').addEventListener('click', () => {
  setPage(state.back);
  window.scrollTo(0, state.returnScroll);
});
$('welcome-local').onclick = () => $('open-local').click();
$('config-form').addEventListener('submit', event => {
  event.preventDefault();
  const address = urlOf($('config-url').value);
  if (!address) $('config-status').textContent = '请输入有效的 HTTP 或 HTTPS 地址。';
  else void importConfig(() => window.tvbox.read(address));
});
$('local-config').addEventListener('click', () => void importConfig(() => window.tvbox.open('config')));
$('config-select').addEventListener('click', () => {
  const choice = state.options[$('config-choice').value];
  if (choice) void importConfig(() => window.tvbox.read(choice.address));
});
$('vod-form').addEventListener('submit', event => {
  event.preventDefault();
  Object.assign(state.vod, { query: $('vod-query').value.trim(), category: '', page: 1 });
  void loadVod();
});
$('vod-source').addEventListener('change', () => {
  const query = state.sites[$('vod-source').value].searchable ? state.vod.query : '';
  Object.assign(state.vod, { page: 1, query, category: '' });
  $('vod-query').value = query;
  void loadVod();
});
$('prev').addEventListener('click', () => { state.vod.page--; window.scrollTo(0, 0); void loadVod(); });
$('next').addEventListener('click', () => { state.vod.page++; window.scrollTo(0, 0); void loadVod(); });
$('live-source').addEventListener('change', () => void loadLive());
for (const [id, event] of [['live-query', 'input'], ['live-group', 'change']]) {
  $(id).addEventListener(event, () => {
    state.live.limit = 120;
    if (state.live.channels.length) renderChannels();
  });
}
$('more-channels').addEventListener('click', () => { state.live.limit += 120; renderChannels(); });
$('open-local').addEventListener('click', async () => {
  try {
    const file = await window.tvbox.open('video');
    if (file) openSingle(file.name, file.address, state.page === 'player' ? state.back : state.page);
  } catch (error) {
    showNotice(errorText(error));
  }
});
$('direct-form').addEventListener('submit', event => {
  event.preventDefault();
  const address = urlOf($('direct').value);
  if (!address) return showNotice('请输入有效的 HTTP 或 HTTPS 视频地址。');
  const url = new URL(address);
  const name = url.pathname.split('/').filter(Boolean).at(-1) || url.hostname;
  let label = name;
  try { label = decodeURIComponent(name); } catch { /* Keep malformed escapes visible. */ }
  openSingle(label, address, 'home');
});
video.addEventListener('loadedmetadata', () => {
  if ($('retry').hidden) $('player-status').textContent = '';
  const playback = state.playback;
  if (playback?.position && Number.isFinite(video.duration) && playback.position < video.duration) {
    video.currentTime = playback.position;
  }
  if (playback) playback.position = 0;
});
video.addEventListener('waiting', () => {
  if (!video.paused && $('retry').hidden) $('player-status').textContent = '缓冲中…';
});
video.addEventListener('canplay', () => {
  if ($('retry').hidden && $('player-status').textContent === '缓冲中…') $('player-status').textContent = '';
});
video.addEventListener('playing', () => {
  if (!state.playback) return;
  if (state.page !== 'player') return video.pause();
  $('retry').hidden = true;
  state.playback.started = true;
  $('player-status').textContent = '';
  rememberPosition();
});
video.addEventListener('pause', rememberPosition);
video.addEventListener('ended', rememberPosition);
video.addEventListener('error', () => {
  if (!state.playback || !video.error) return;
  if (state.playback.tryHls) return startMedia(activeEpisode().address, true);
  failed('无法播放此视频。请检查文件或地址，或切换线路。');
});
window.addEventListener('beforeunload', rememberPosition);
setInterval(() => { if (!video.paused) rememberPosition(); }, 15000);
applyConfig(state.config);
setPage('vod');
