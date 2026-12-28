export function urlOf(value, base, allowFile = false) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim(), base);
    if (url.username || url.password) return '';
    if (url.protocol === 'http:' || url.protocol === 'https:' ||
        (allowFile && url.protocol === 'file:')) return url.href;
  } catch {
    return '';
  }
  return '';
}

export function parsePlaylist(text, base, fallbackGroup = '全部频道') {
  const channels = new Map();
  let group = fallbackGroup;
  let pending;
  function add(name, category, address) {
    if (!name) return;
    const key = JSON.stringify([category, name]);
    const urls = address.split(/#(?=https?:\/\/)/i)
      .map(item => urlOf(item.trim().split(/\$(?=[^/?&=]+$)/)[0], base))
      .filter(Boolean);
    if (!urls.length) return;
    const channel = channels.get(key) || { name, group: category, urls: [] };
    for (const url of urls) if (!channel.urls.includes(url)) channel.urls.push(url);
    channels.set(key, channel);
  }
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/).map(value => value.trim())) {
    if (!line) continue;
    if (/^#EXTINF:/i.test(line)) {
      const match = /^#EXTINF:((?:[^",]|"[^"]*")*),(.*)$/i.exec(line);
      pending = match && {
        name: match[2].trim(),
        group: /\bgroup-title="([^"]+)"/i.exec(match[1])?.[1] || group,
      };
      continue;
    }
    if (/^#EXTGRP:/i.test(line) && pending) {
      pending.group = line.slice(8).trim() || group;
      continue;
    }
    if (line.startsWith('#')) continue;
    if (pending) {
      add(pending.name, pending.group, line);
      pending = null;
      continue;
    }
    const delimiter = line.indexOf(',');
    if (delimiter < 0) continue;
    const name = line.slice(0, delimiter).trim();
    const value = line.slice(delimiter + 1).trim();
    if (/^#genre#$/i.test(value)) group = name || fallbackGroup;
    else add(name, group, value);
  }
  return [...channels.values()];
}

export function parseConfig(text, address, parseJson) {
  const input = text.replace(/^\uFEFF/, '').trim();
  if (!/^(?:\{|\[|\/\*|\/\/)/.test(input)) {
    const channels = parsePlaylist(input, address);
    if (!channels.length) throw new Error('未找到可导入的配置或直播频道');
    return { address, sites: [], lives: [{ name: '导入的频道', channels }], skipped: [] };
  }
  if (typeof parseJson !== 'function') throw new Error('配置格式无法读取');
  const data = parseJson(input);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('请选择 TVBox 配置对象');
  if (Array.isArray(data.urls)) {
    const options = data.urls.map(item => ({
      name: String(item?.name || item?.url || '订阅'),
      address: urlOf(item?.url, address, address.startsWith('file:')),
    })).filter(item => item.address);
    if (options.length) return { address, options, sites: [], lives: [], skipped: [] };
  }
  const sites = [];
  const skipped = [];
  for (const item of Array.isArray(data.sites) ? data.sites : []) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || item.key || '未命名片源');
    const api = urlOf(item.api);
    if ([0, 1].includes(Number(item.type)) && item.type != null && api) {
      sites.push({ name, api, type: Number(item.type), searchable: Number(item.searchable ?? 1) !== 0 });
    } else {
      skipped.push(name);
    }
  }
  const lives = (Array.isArray(data.lives) ? data.lives : []).flatMap(item => {
    const link = urlOf(item?.url, address, address.startsWith('file:'));
    return link ? [{ name: String(item.name || '直播列表'), address: link, ua: item.ua }] : [];
  });
  if (!sites.length && !lives.length && !skipped.length) throw new Error('配置中没有点播接口或直播列表');
  return { address, sites, lives, skipped };
}

export function cmsUrl(site, action, params) {
  const url = new URL(site.api);
  url.searchParams.set('ac', action);
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value != null) url.searchParams.set(key, value);
  }
  return url.href;
}

export function episodeGroups(item, base) {
  const names = String(item.vod_play_from || '').split('$$$');
  return String(item.vod_play_url || '').split('$$$').flatMap((group, index) => {
    const episodes = group.split(/#(?=[^#$]*\$https?:\/\/|https?:\/\/)/i).flatMap((entry, position) => {
      const delimiter = entry.indexOf('$');
      const raw = (delimiter < 0 ? entry : entry.slice(delimiter + 1)).trim();
      const address = urlOf(raw, /^(?:\/|\.\.?\/)/.test(raw) ? base : undefined);
      if (!address || /\/share\/|\.html?$/i.test(new URL(address).pathname)) return [];
      return [{ name: delimiter < 0 ? '第 ' + (position + 1) + ' 集' : entry.slice(0, delimiter), address }];
    });
    return episodes.length ? [{ name: names[index] || '线路 ' + (index + 1), episodes }] : [];
  }).sort((a, b) => Number(isDirect(b)) - Number(isDirect(a)));
}

function isDirect(group) {
  return /\.(m3u8|mp4|webm)(?:[?#]|$)/i.test(group.episodes[0].address);
}
