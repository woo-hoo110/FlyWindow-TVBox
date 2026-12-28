import {
  createElement, ArrowLeft, ChevronLeft, ChevronRight, Clapperboard, FolderOpen,
  History, Link, Maximize, Minimize, Pause, Play, Radio, RefreshCw, Search,
  Settings, SkipForward, Volume2, VolumeX,
} from 'lucide';

const icons = { ArrowLeft, ChevronLeft, ChevronRight, Clapperboard, FolderOpen, History,
  Link, Maximize, Minimize, Pause, Play, Radio, RefreshCw, Search, Settings, SkipForward, Volume2, VolumeX };
const $ = id => document.getElementById(id);

export function icon(name) {
  const image = createElement(icons[name]);
  image.setAttribute('aria-hidden', 'true');
  return image;
}

function clock(seconds) {
  const value = Math.floor(seconds || 0);
  const hours = Math.floor(value / 3600);
  const minutes = String(Math.floor(value / 60) % 60).padStart(2, '0');
  return (hours ? hours + ':' : '') + minutes + ':' + String(value % 60).padStart(2, '0');
}

function label(button, name, title) {
  button.replaceChildren(icon(name));
  button.title = title;
  button.setAttribute('aria-label', title.split('（')[0]);
}

export function setupControls(video) {
  document.querySelectorAll('[data-icon]').forEach(node => node.append(icon(node.dataset.icon)));
  const stage = $('stage');
  const timeline = $('timeline');
  const volume = $('volume');
  const speed = $('speed');
  let hideTimer;
  let clickTimer;
  let changingScreen = false;

  function reveal() {
    stage.classList.remove('idle');
    clearTimeout(hideTimer);
    if (!video.paused) {
      hideTimer = setTimeout(() => {
        if (!video.paused && !$('controls').matches(':hover') && document.activeElement !== speed) {
          stage.classList.add('idle');
        }
      }, 2600);
    }
  }

  function updateScreen(active) {
    document.body.classList.toggle('immersive', active);
    for (const panel of document.querySelectorAll('.sidebar, .topbar, .player-head, #lines, #player-episodes')) {
      panel.inert = active;
    }
    label($('fullscreen'), active ? 'Minimize' : 'Maximize', active ? '退出全屏（Esc）' : '全屏（F）');
    reveal();
  }

  async function toggleScreen() {
    if (changingScreen) return;
    changingScreen = true;
    try {
      const active = await window.tvbox.fullscreen(!document.body.classList.contains('immersive'));
      updateScreen(active);
      stage.focus({ preventScroll: true });
    } catch {
      $('player-status').textContent = '窗口切换失败，请重试。';
    } finally {
      changingScreen = false;
    }
  }

  function updateTime() {
    const canSeek = Number.isFinite(video.duration) && video.duration > 0;
    timeline.disabled = !canSeek;
    timeline.value = canSeek ? Math.round(video.currentTime / video.duration * 1000) : 0;
    const current = clock(video.currentTime);
    timeline.setAttribute('aria-valuetext', current);
    $('time').textContent = canSeek ? current + ' / ' + clock(video.duration)
      : video.duration === Infinity ? '直播' : '--:--';
  }

  function updatePlay() {
    label($('play-toggle'), video.paused ? 'Play' : 'Pause', video.paused ? '播放（空格）' : '暂停（空格）');
    reveal();
  }

  function updateVolume() {
    const silent = video.muted || !video.volume;
    label($('mute'), silent ? 'VolumeX' : 'Volume2', silent ? '取消静音（M）' : '静音（M）');
    volume.value = video.muted ? 0 : video.volume;
  }

  function togglePlay() {
    if (!$('retry').hidden) return $('retry').click();
    if (!video.paused) return video.pause();
    video.play().catch(error => {
      if (error.name !== 'AbortError') $('player-status').textContent = '播放失败，请重试。';
    });
  }

  function adjustVolume(level) {
    video.volume = Math.max(0, Math.min(1, level));
    video.muted = !video.volume;
  }

  $('play-toggle').onclick = togglePlay;
  $('fullscreen').onclick = toggleScreen;
  $('mute').onclick = () => {
    if (!video.volume) adjustVolume(0.5);
    else video.muted = !video.muted;
  };
  speed.onchange = () => {
    video.defaultPlaybackRate = video.playbackRate = Number(speed.value);
    stage.focus({ preventScroll: true });
  };
  speed.onblur = reveal;
  volume.oninput = () => adjustVolume(Number(volume.value));
  timeline.oninput = () => {
    if (Number.isFinite(video.duration)) video.currentTime = video.duration * timeline.value / 1000;
  };
  stage.addEventListener('pointermove', reveal);
  stage.addEventListener('pointerleave', reveal);
  stage.addEventListener('focusin', reveal);
  $('controls').addEventListener('pointerleave', reveal);
  video.onclick = event => {
    clearTimeout(clickTimer);
    if (event.detail === 1) clickTimer = setTimeout(togglePlay, 250);
  };
  video.ondblclick = () => {
    clearTimeout(clickTimer);
    void toggleScreen();
  };
  video.addEventListener('emptied', () => clearTimeout(clickTimer));
  video.addEventListener('volumechange', updateVolume);
  for (const event of ['play', 'pause', 'emptied']) video.addEventListener(event, updatePlay);
  for (const event of ['timeupdate', 'durationchange', 'emptied']) video.addEventListener(event, updateTime);

  document.addEventListener('keydown', event => {
    if ($('player').hidden || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Escape' && document.body.classList.contains('immersive')) {
      event.preventDefault();
      if (!event.repeat) void toggleScreen();
      return;
    }
    if ((event.target === speed && !['f', 'F', 'F11'].includes(event.key)) ||
        (event.target.matches('input') && event.key.startsWith('Arrow'))) return;
    const key = event.key.toLowerCase();
    if (key === 'f' || key === 'f11') {
      if (!event.repeat) void toggleScreen();
    } else if (key === ' ') {
      if (!event.repeat) togglePlay();
    } else if (key === 'm') {
      if (!event.repeat) $('mute').click();
    } else if (key === 'arrowleft' || key === 'arrowright') {
      if (!timeline.disabled) {
        const time = video.currentTime + (key === 'arrowright' ? 10 : -10);
        video.currentTime = Math.min(video.duration, Math.max(0, time));
      }
    } else if (key === 'arrowup' || key === 'arrowdown') {
      adjustVolume(video.volume + (key === 'arrowup' ? 0.05 : -0.05));
    } else return;
    event.preventDefault();
    reveal();
  });
  window.tvbox.onScreenChange(updateScreen);
  updateScreen(false);
  updateVolume();
  updatePlay();
  updateTime();
}
