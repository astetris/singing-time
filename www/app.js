(() => {
  'use strict';

  const CFG = window.SINGING_TIME_CONFIG || {
    appVersion: '1.0.0',
    versionCode: 1,
    githubOwner: 'astetris',
    githubRepo: 'singing-time',
    defaultAdminPasscode: '1234'
  };

  const nativeBridge = (typeof window.AndroidBridge !== 'undefined') ? window.AndroidBridge : null;

  let installedVersion = CFG.appVersion;
  let installedBuildCode = CFG.versionCode;
  if (nativeBridge && nativeBridge.getAppVersionJson) {
    try {
      const info = JSON.parse(nativeBridge.getAppVersionJson());
      if (info.versionName) installedVersion = info.versionName;
      if (info.versionCode) installedBuildCode = info.versionCode;
    } catch {}
  }

  const AUDIO_EXTS = [
    'mp3', 'aac', 'm4a', 'wav', 'ogg', 'oga', 'flac', 'opus',
    'wma', 'amr', 'aif', 'aiff', 'mp2', 'mpga', 'weba', 'm4b', 'caf', 'adts'
  ];
  const VIDEO_EXTS = [
    'mp4', 'm4v', 'webm', 'mov', 'mkv', 'ogv', 'avi', '3gp', '3gpp', 'mpeg', 'mpg', 'ts'
  ];
  const LYRIC_EXTS = ['lrc', 'txt'];

  const MIME_BY_EXT = {
    mp3: 'audio/mpeg', mpga: 'audio/mpeg', mp2: 'audio/mpeg',
    aac: 'audio/aac', adts: 'audio/aac',
    m4a: 'audio/mp4', m4b: 'audio/mp4',
    wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
    flac: 'audio/flac', opus: 'audio/opus', weba: 'audio/webm',
    amr: 'audio/amr', aif: 'audio/aiff', aiff: 'audio/aiff',
    wma: 'audio/x-ms-wma', caf: 'audio/x-caf',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm',
    mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg',
    avi: 'video/x-msvideo', '3gp': 'video/3gpp', '3gpp': 'video/3gpp',
    mpeg: 'video/mpeg', mpg: 'video/mpeg', ts: 'video/mp2t'
  };

  const EXT_BY_MIME = {
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
    'audio/aac': 'aac', 'audio/aacp': 'aac', 'audio/x-aac': 'aac',
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
    'audio/wav': 'wav', 'audio/x-wav': 'wav',
    'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/opus': 'opus',
    'audio/webm': 'weba', 'audio/amr': 'amr',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
    'video/x-matroska': 'mkv', 'video/3gpp': '3gp'
  };

  const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const EQ_PRESETS = {
    flat:      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bass:      [7, 6, 4, 2, 0, 0, 0, 1, 2, 2],
    vocal:     [-2, -1, 0, 2, 4, 5, 4, 2, 0, -1],
    rock:      [5, 3, 1, -1, -1, 1, 3, 4, 5, 4],
    pop:       [-1, 2, 4, 3, 1, 0, 2, 3, 3, 2],
    live:      [3, 2, 0, 1, 2, 3, 4, 4, 3, 2],
    lofi:      [3, 2, 0, -2, -3, -2, -4, -6, -8, -10],
    nightcore: [2, 1, 0, 1, 2, 3, 4, 5, 5, 4]
  };

  const state = {
    tracks: [],
    playlists: [],
    favorites: [],
    later: [],
    history: [],
    lyricsMap: {},
    currentList: 'all',
    currentTrackId: null,
    shuffle: false,
    repeat: 'off',
    visMode: 0,
    keepScreenOn: false,
    vocalCancel: 0,
    bassPreserve: true,
    pitchSemitones: 0,
    speed: 1.0,
    preservesPitch: true,
    eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    masterReverb: 0,
    loopA: null,
    loopB: null,
    autoSaveDb: true,
    autoPlaylistFromFolder: true,
    askPlaylistOnMultiImport: true,
    sleepEndTime: null,
    sleepStopAfterTrack: false,
    sleepTimerInterval: null,
    // 複数選択＆モーダル対象
    selectionMode: false,
    selectedIds: new Set(),
    modalTargetTrackIds: [],
    latestRelease: null,
    forceUpdateRequired: false,
    remoteConfig: {
      announcement: { enabled: false, text: '', type: 'info' },
      maintenance: { enabled: false, message: '現在メンテナンス中です。' },
      minRequiredVersion: '1.0.0'
    },
    adminPasscode: CFG.defaultAdminPasscode,
    adminBypassMaint: false,
    quizBestScore: 0,
    quiz: {
      active: false, revealed: false, mode: 'choice4', startPos: 'intro',
      clipSec: 3, totalQuestions: 10, vocalCut: false, fastSpeed: false,
      pool: [], queue: [], index: 0, currentTrack: null,
      clipStart: 0, clipEnd: null, listenFull: false,
      score: 0, combo: 0, maxCombo: 0, correctCount: 0,
      questionStartMs: 0, elapsedSec: 0, timerInterval: null,
      times: [], records: [], savedVocalCancel: 0, savedSpeed: 1.0
    }
  };

  let audioCtx = null, mediaSource = null;
  let dryGain = null, cancelGain = null, bassGain = null, pitchNode = null;
  let eqFilters = [], masterReverbConvolver = null, masterReverbDry = null, masterReverbWet = null, analyser = null;
  let audioGraphReady = false;

  let micStream = null, micSource = null, micGainNode = null, micReverbSend = null, micAnalyser = null, micActive = false;
  let activeParsedLyrics = [];

  const $ = (id) => document.getElementById(id);
  const mediaEl = $('mediaPlayer');
  const canvas = $('visualizerCanvas');
  const ctx2d = canvas.getContext('2d');

  // ネイティブ連携（通知シークバー＆ウィジェット進捗バー双方向同期）
  let lastWidgetSyncMs = 0;

  function getMediaTimesMs(track) {
    const posMs = isFinite(mediaEl.currentTime) ? Math.max(0, Math.round(mediaEl.currentTime * 1000)) : 0;
    const rawDur = (isFinite(mediaEl.duration) && mediaEl.duration > 0) ? mediaEl.duration : (track ? track.duration : 0);
    const durMs = isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 1000) : 0;
    return { posMs, durMs };
  }

  function syncNativePlaybackState(forceIsPlaying = null) {
    if (!nativeBridge) return;
    if (state.quiz.active && !state.quiz.revealed) {
      try {
        if (nativeBridge.updatePlaybackStateFull) {
          nativeBridge.updatePlaybackStateFull('🎮 イントロドン出題中...', 'この曲は何でしょう？', !mediaEl.paused, 0, 0, 1.0);
        } else if (nativeBridge.updatePlaybackState) {
          nativeBridge.updatePlaybackState('🎮 イントロドン出題中...', 'この曲は何でしょう？', !mediaEl.paused);
        }
      } catch {}
      return;
    }
    const track = state.tracks.find((t) => t.id === state.currentTrackId);
    const title = track ? track.name : 'シンギング タイム';
    const sub = track ? `${track.ext.toUpperCase()} • ${track.sourceZip || 'ライブラリ'}` : 'タップして音楽を再生';
    const playing = forceIsPlaying !== null ? forceIsPlaying : (!mediaEl.paused && Boolean(track));
    const { posMs, durMs } = getMediaTimesMs(track);
    const rate = state.speed || 1.0;

    try {
      if (nativeBridge.updatePlaybackStateFull) {
        nativeBridge.updatePlaybackStateFull(title, sub, playing, posMs, durMs, rate);
      } else if (nativeBridge.updatePlaybackState) {
        nativeBridge.updatePlaybackState(title, sub, playing);
      }
      lastWidgetSyncMs = Date.now();
    } catch {}
  }

  function syncWidgetProgressThrottled(force = false) {
    if (!nativeBridge || !nativeBridge.updateWidgetProgress) return;
    if (state.quiz.active) return;
    const now = Date.now();
    if (!force && now - lastWidgetSyncMs < 1000) return;
    lastWidgetSyncMs = now;
    const track = state.tracks.find((t) => t.id === state.currentTrackId);
    if (!track) return;
    const { posMs, durMs } = getMediaTimesMs(track);
    try {
      nativeBridge.updateWidgetProgress(posMs, durMs, !mediaEl.paused);
    } catch {}
  }

  window.__onNativeMediaCommand = (cmd) => {
    if (state.quiz.active) return;
    if (cmd === 'playPause') togglePlay();
    else if (cmd === 'play') {
      if (!state.currentTrackId) togglePlay();
      else if (mediaEl.paused) togglePlay();
    } else if (cmd === 'pause') {
      if (!mediaEl.paused) {
        mediaEl.pause();
        $('btnPlayPause').textContent = '▶';
        syncNativePlaybackState(false);
      }
    } else if (cmd === 'next') playNext(false);
    else if (cmd === 'prev') playPrev();
  };

  window.__onNativeSeekMs = (posMs) => {
    if (state.quiz.active) return;
    if (!isFinite(mediaEl.duration) || mediaEl.duration <= 0) return;
    const targetSec = Math.max(0, Math.min(mediaEl.duration, Number(posMs) / 1000));
    mediaEl.currentTime = targetSec;
    $('currentTime').textContent = formatTime(targetSec);
    $('seekBar').value = (targetSec / mediaEl.duration) * 100;
    syncWidgetProgressThrottled(true);
  };

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  let isPullingIncoming = false;
  let pullIncomingQueued = false;

  async function pullIncomingNativeFiles() {
    if (!nativeBridge || !nativeBridge.getPendingImportsJson) return;
    if (isPullingIncoming) { pullIncomingQueued = true; return; }
    isPullingIncoming = true;
    try {
      do {
        pullIncomingQueued = false;
        const rawJson = nativeBridge.getPendingImportsJson();
        const items = JSON.parse(rawJson || '[]');
        if (!items.length) break;

        const receivedFiles = [];
        for (const item of items) {
          toast(`📲 外部アプリから受信中: ${item.name}`);
          const chunks = [];
          const chunkSize = 512 * 1024;
          let offset = 0;
          while (offset < item.size) {
            const b64 = nativeBridge.readIncomingChunk(item.id, offset, chunkSize);
            if (!b64) break;
            const bytes = base64ToUint8Array(b64);
            chunks.push(bytes);
            offset += bytes.length;
            await new Promise((r) => setTimeout(r, 0));
          }
          try { nativeBridge.releaseIncomingFile(item.id); } catch {}
          if (chunks.length > 0) receivedFiles.push(new File(chunks, item.name, { type: item.mime || '' }));
        }

        if (receivedFiles.length > 0) await handleUnifiedFiles(receivedFiles, { autoPlayNew: true });
      } while (pullIncomingQueued);
    } catch (err) {
      console.error('pullIncomingNativeFiles error:', err);
      toast('❌ 共有ファイルの取り込みに失敗しました');
    } finally {
      isPullingIncoming = false;
    }
  }

  window.__onNativeIncomingFiles = () => { pullIncomingNativeFiles(); };

  // IndexedDB & LocalStorage
  const DB_NAME = 'SingingTimeAndroidDB';
  const DB_STORE = 'tracks';
  let dbInstance = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => { dbInstance = req.result; resolve(dbInstance); };
      req.onerror = () => reject(req.error);
    });
  }

  async function saveTrackToDB(track) {
    if (!state.autoSaveDb || !dbInstance) return;
    return new Promise((resolve) => {
      try {
        const tx = dbInstance.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put({
          id: track.id, name: track.name, fileName: track.fileName,
          ext: track.ext, isVideo: track.isVideo, blob: track.blob,
          duration: track.duration, addedAt: track.addedAt, sourceZip: track.sourceZip || ''
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch { resolve(); }
    });
  }

  async function deleteTrackFromDB(id) {
    if (!dbInstance) return;
    return new Promise((resolve) => {
      const tx = dbInstance.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function loadTracksFromDB() {
    if (!dbInstance) return [];
    return new Promise((resolve) => {
      const tx = dbInstance.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }

  async function clearAllDB() {
    if (!dbInstance) return;
    return new Promise((resolve) => {
      const tx = dbInstance.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).clear();
      tx.oncomplete = () => resolve();
    });
  }

  function saveMeta() {
    try {
      localStorage.setItem('singing_time_meta_v2', JSON.stringify({
        playlists: state.playlists,
        favorites: state.favorites,
        later: state.later,
        history: state.history,
        lyricsMap: state.lyricsMap,
        autoSaveDb: state.autoSaveDb,
        autoPlaylistFromFolder: state.autoPlaylistFromFolder,
        askPlaylistOnMultiImport: state.askPlaylistOnMultiImport,
        adminPasscode: state.adminPasscode,
        quizBestScore: state.quizBestScore
      }));
    } catch {}
  }

  function loadMeta() {
    try {
      const raw = localStorage.getItem('singing_time_meta_v2');
      if (!raw) return;
      const p = JSON.parse(raw);
      state.playlists = p.playlists || [];
      state.favorites = p.favorites || [];
      state.later = p.later || [];
      state.history = p.history || [];
      state.lyricsMap = p.lyricsMap || {};
      if (typeof p.autoSaveDb === 'boolean') state.autoSaveDb = p.autoSaveDb;
      if (typeof p.autoPlaylistFromFolder === 'boolean') state.autoPlaylistFromFolder = p.autoPlaylistFromFolder;
      if (typeof p.askPlaylistOnMultiImport === 'boolean') state.askPlaylistOnMultiImport = p.askPlaylistOnMultiImport;
      if (p.adminPasscode) state.adminPasscode = p.adminPasscode;
      if (typeof p.quizBestScore === 'number') state.quizBestScore = p.quizBestScore;
      $('autoSaveDbCheck').checked = state.autoSaveDb;
      $('autoPlaylistFromFolderCheck').checked = state.autoPlaylistFromFolder;
      if ($('askPlaylistOnMultiImportCheck')) $('askPlaylistOnMultiImportCheck').checked = state.askPlaylistOnMultiImport;
      $('quizBestScore').textContent = state.quizBestScore;
    } catch {}
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $('toastContainer').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    return `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
  }

  function normalizeZipPath(pathStr) {
    return String(pathStr || '').replace(/\\/g, '/').replace(/^\/+/, '');
  }

  function getParentFolderName(entryPath) {
    const parts = normalizeZipPath(entryPath).split('/').filter((seg) => seg && seg !== '.');
    if (parts.length < 2) return null;
    const parent = parts[parts.length - 2].trim();
    if (!parent || parent === '__MACOSX') return null;
    return parent;
  }

  function stripPathExtLower(entryPath) {
    return normalizeZipPath(entryPath).replace(/\.[^/.]+$/, '').toLowerCase();
  }

  function getExt(filename) {
    const base = normalizeZipPath(filename).split('/').pop();
    const parts = base.split('.');
    return parts.length > 1 ? parts.pop().toLowerCase() : '';
  }

  function stripExt(filename) {
    return normalizeZipPath(filename || '名称未設定').split('/').pop().replace(/\.[^/.]+$/, '');
  }

  function guessMimeType(ext, isVideo, originalType = '') {
    if (originalType && (originalType.startsWith('audio/') || originalType.startsWith('video/'))) return originalType;
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
    return isVideo ? 'video/mp4' : 'audio/mpeg';
  }

  function classifyMediaFile(fileName, mimeType = '') {
    const ext = getExt(fileName);
    const mime = String(mimeType || '').toLowerCase();
    if (ext === 'zip' || mime === 'application/zip' || mime === 'application/x-zip-compressed') return { kind: 'zip', ext: 'zip' };
    if (LYRIC_EXTS.includes(ext) || mime === 'text/plain') return { kind: 'lyric', ext: ext || 'txt' };
    if (VIDEO_EXTS.includes(ext) || mime.startsWith('video/')) {
      const resolvedExt = ext || EXT_BY_MIME[mime] || 'mp4';
      return { kind: 'video', ext: resolvedExt, mime: guessMimeType(resolvedExt, true, mime) };
    }
    if (AUDIO_EXTS.includes(ext) || mime.startsWith('audio/')) {
      const resolvedExt = ext || EXT_BY_MIME[mime] || 'mp3';
      return { kind: 'audio', ext: resolvedExt, mime: guessMimeType(resolvedExt, false, mime) };
    }
    return { kind: 'unknown', ext };
  }

  function genId(prefix = 'trk') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function decodeZipFileName(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch {
      try { return new TextDecoder('shift-jis').decode(bytes); }
      catch { return new TextDecoder().decode(bytes); }
    }
  }

  function compareVersions(a, b) {
    const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(binary);
  }

  async function transferBlobToAndroid(blob, fileName, mimeType, mode) {
    const token = 'f_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const startRes = nativeBridge.beginFileWrite(token, fileName);
    if (!startRes.startsWith('OK')) throw new Error(startRes);
    const chunkSize = 512 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const slice = blob.slice(offset, Math.min(blob.size, offset + chunkSize));
      const b64 = arrayBufferToBase64(await slice.arrayBuffer());
      const r = nativeBridge.appendFileChunk(token, b64);
      if (!r.startsWith('OK')) throw new Error(r);
      await new Promise((res) => setTimeout(res, 0));
    }
    const res = mode === 'share'
      ? nativeBridge.finishShareFile(token, fileName, mimeType)
      : nativeBridge.finishSaveToDownloads(token, fileName, mimeType);
    if (!res.startsWith('OK')) throw new Error(res);
    return res;
  }

  async function saveOrShareFile(blob, fileName, mode = 'download') {
    const mime = blob.type || 'application/octet-stream';
    if (nativeBridge && nativeBridge.beginFileWrite) {
      const res = await transferBlobToAndroid(blob, fileName, mime, mode);
      if (mode === 'download') toast(`💾 保存完了: ${res.replace('OK:', '')}`);
      else toast('📤 共有画面を開きました');
      return;
    }
    if (mode === 'share') {
      const f = new File([blob], fileName, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: fileName });
        return;
      }
    }
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`⬇️ ${fileName} を保存しました`);
  }

  function addTrackToFolderPlaylist(folderName, trackId) {
    if (!folderName) return { created: false, playlist: null };
    let pl = state.playlists.find((p) => p.name === folderName);
    let created = false;
    if (!pl) {
      pl = { id: genId('pl'), name: folderName, trackIds: [] };
      state.playlists.push(pl);
      created = true;
    }
    if (!pl.trackIds.includes(trackId)) pl.trackIds.push(trackId);
    return { created, playlist: pl };
  }

  // ==========================================
  // 複数選択＆一括操作エンジン
  // ==========================================
  function setSelectionMode(enabled, initialTrackId = null) {
    state.selectionMode = Boolean(enabled);
    if (!state.selectionMode) {
      state.selectedIds.clear();
    } else if (initialTrackId) {
      state.selectedIds.add(initialTrackId);
    }
    updateBulkUI();
    renderTrackList();
  }

  function toggleTrackSelection(trackId) {
    if (state.selectedIds.has(trackId)) state.selectedIds.delete(trackId);
    else state.selectedIds.add(trackId);
    updateBulkUI();
    renderTrackList();
  }

  function getSelectedValidIds() {
    const validSet = new Set(state.tracks.map((t) => t.id));
    for (const id of [...state.selectedIds]) {
      if (!validSet.has(id)) state.selectedIds.delete(id);
    }
    return [...state.selectedIds];
  }

  function updateBulkUI() {
    const ids = getSelectedValidIds();
    const visible = getVisibleTracks();
    const allVisibleSelected = visible.length > 0 && visible.every((t) => state.selectedIds.has(t.id));
    const isCustomPlaylist = state.playlists.some((p) => p.id === state.currentList);

    $('btnToggleSelectMode').classList.toggle('active-toggle', state.selectionMode);
    $('btnToggleSelectMode').textContent = state.selectionMode ? '☑️ 選択中' : '☑️ 複数選択';
    $('bulkActionBar').classList.toggle('hidden', !state.selectionMode);
    $('bulkSelectedCount').textContent = `${ids.length}件選択中`;
    $('btnBulkSelectAll').textContent = allVisibleSelected ? '全解除' : '全選択';
    $('btnBulkRemoveFromPl').classList.toggle('hidden', !isCustomPlaylist);
  }

  function bulkSelectAllVisible() {
    const visible = getVisibleTracks();
    if (!visible.length) return;
    const allSelected = visible.every((t) => state.selectedIds.has(t.id));
    if (allSelected) {
      visible.forEach((t) => state.selectedIds.delete(t.id));
    } else {
      visible.forEach((t) => state.selectedIds.add(t.id));
    }
    updateBulkUI();
    renderTrackList();
  }

  function bulkSelectRangeVisible() {
    const visible = getVisibleTracks();
    const indices = [];
    visible.forEach((t, idx) => {
      if (state.selectedIds.has(t.id)) indices.push(idx);
    });
    if (indices.length < 2) {
      return toast('範囲の「先頭」と「末尾」の2曲にチェックを入れてから押してください');
    }
    const start = indices[0];
    const end = indices[indices.length - 1];
    for (let i = start; i <= end; i++) {
      state.selectedIds.add(visible[i].id);
    }
    updateBulkUI();
    renderTrackList();
    toast(`☑️ ${end - start + 1}件を範囲一括選択しました`);
  }

  function bulkInvertVisible() {
    const visible = getVisibleTracks();
    visible.forEach((t) => {
      if (state.selectedIds.has(t.id)) state.selectedIds.delete(t.id);
      else state.selectedIds.add(t.id);
    });
    updateBulkUI();
    renderTrackList();
  }

  function bulkToggleFavorites() {
    const ids = getSelectedValidIds();
    if (!ids.length) return toast('曲を選択してください');
    const allFav = ids.every((id) => state.favorites.includes(id));
    if (allFav) {
      state.favorites = state.favorites.filter((id) => !ids.includes(id));
      toast(`🤍 ${ids.length}件をお気に入りから外しました`);
    } else {
      const set = new Set([...state.favorites, ...ids]);
      state.favorites = [...set];
      toast(`❤️ ${ids.length}件をお気に入りに追加しました`);
    }
    saveMeta(); renderAll(); updateBulkUI();
  }

  function bulkToggleLater() {
    const ids = getSelectedValidIds();
    if (!ids.length) return toast('曲を選択してください');
    const allLater = ids.every((id) => state.later.includes(id));
    if (allLater) {
      state.later = state.later.filter((id) => !ids.includes(id));
      toast(`⏰ ${ids.length}件を「後で聴く」から外しました`);
    } else {
      const set = new Set([...state.later, ...ids]);
      state.later = [...set];
      toast(`⏰ ${ids.length}件を「後で聴く」に追加しました`);
    }
    saveMeta(); renderAll(); updateBulkUI();
  }

  function bulkRemoveFromCurrentPlaylist() {
    const pl = state.playlists.find((p) => p.id === state.currentList);
    if (!pl) return;
    const ids = getSelectedValidIds();
    if (!ids.length) return toast('外す曲を選択してください');
    pl.trackIds = pl.trackIds.filter((id) => !ids.includes(id));
    state.selectedIds.clear();
    saveMeta(); renderAll(); updateBulkUI();
    toast(`➖ 「${pl.name}」から ${ids.length}件を外しました`);
  }

  async function bulkDeleteTracks() {
    const ids = getSelectedValidIds();
    if (!ids.length) return toast('削除する曲を選択してください');
    if (!confirm(`選択中の ${ids.length}件 を端末のライブラリから完全に削除しますか？`)) return;

    const idSet = new Set(ids);
    const removedTracks = state.tracks.filter((t) => idSet.has(t.id));
    state.tracks = state.tracks.filter((t) => !idSet.has(t.id));

    for (const rm of removedTracks) {
      URL.revokeObjectURL(rm.url);
      await deleteTrackFromDB(rm.id);
      delete state.lyricsMap[rm.id];
    }

    state.favorites = state.favorites.filter((id) => !idSet.has(id));
    state.later = state.later.filter((id) => !idSet.has(id));
    state.history = state.history.filter((id) => !idSet.has(id));
    state.playlists.forEach((p) => { p.trackIds = p.trackIds.filter((id) => !idSet.has(id)); });

    if (state.currentTrackId && idSet.has(state.currentTrackId)) {
      mediaEl.pause();
      state.currentTrackId = null;
      $('btnPlayPause').textContent = '▶';
      syncNativePlaybackState(false);
    }

    state.selectedIds.clear();
    saveMeta(); renderAll(); updateBulkUI();
    toast(`🗑️ ${removedTracks.length}件を一括削除しました`);
  }

  async function exportTracksAsZip(tracks, zipName = 'singing-time-list.zip') {
    if (!tracks.length) return toast('書き出す曲がありません');
    toast(`📦 ${tracks.length}曲をZIP化しています...`);
    const zip = new JSZip(), used = new Set();
    for (const t of tracks) {
      let fn = t.fileName, i = 1;
      while (used.has(fn)) fn = `${t.name}_${i++}.${t.ext}`;
      used.add(fn); zip.file(fn, t.blob);
      if (state.lyricsMap[t.id]) zip.file(`${stripExt(fn)}.lrc`, state.lyricsMap[t.id]);
    }
    const zb = await zip.generateAsync({ type: 'blob' });
    await saveOrShareFile(zb, zipName, 'download');
  }

  // ==========================================
  // イントロドン（曲当てクイズ）エンジン
  // ==========================================
  function getTracksByListKey(listKey) {
    if (listKey === 'all') return [...state.tracks];
    if (listKey === 'favorites') return state.tracks.filter((t) => state.favorites.includes(t.id));
    if (listKey === 'later') return state.tracks.filter((t) => state.later.includes(t.id));
    if (listKey === 'videos') return state.tracks.filter((t) => t.isVideo);
    if (listKey === 'history') return state.history.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean);
    if (listKey === 'unlisted') {
      const listedIds = new Set();
      state.playlists.forEach((p) => p.trackIds.forEach((id) => listedIds.add(id)));
      return state.tracks.filter((t) => !listedIds.has(t.id));
    }
    const pl = state.playlists.find((p) => p.id === listKey);
    return pl ? pl.trackIds.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean) : [];
  }

  function updateQuizSourceOptions() {
    const sel = $('quizSourceSelect');
    const prev = sel.value || 'all';
    sel.innerHTML = '';
    const defaults = [
      { id: 'all', label: `🎵 すべての曲 (${state.tracks.length}曲)` },
      { id: 'favorites', label: `❤️ お気に入り (${state.tracks.filter((t) => state.favorites.includes(t.id)).length}曲)` },
      { id: 'later', label: `⏰ 後で聴く (${state.tracks.filter((t) => state.later.includes(t.id)).length}曲)` },
      { id: 'videos', label: `🎬 動画のみ (${state.tracks.filter((t) => t.isVideo).length}曲)` },
      { id: 'unlisted', label: `📂 未分類 (${getTracksByListKey('unlisted').length}曲)` }
    ];
    defaults.forEach((d) => {
      const o = document.createElement('option');
      o.value = d.id; o.textContent = d.label;
      sel.appendChild(o);
    });
    state.playlists.forEach((pl) => {
      const cnt = pl.trackIds.filter((id) => state.tracks.some((t) => t.id === id)).length;
      const o = document.createElement('option');
      o.value = pl.id; o.textContent = `📁 ${pl.name} (${cnt}曲)`;
      sel.appendChild(o);
    });
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    $('quizBestScore').textContent = state.quizBestScore;
  }

  function applyQuizSpoilersMask(masked) {
    if (masked) {
      $('barTitle').textContent = '🎮 イントロドン出題中...';
      $('barSub').textContent = 'この曲は何でしょう？';
      $('stageTitle').textContent = '??? (イントロドン出題中)';
      $('stageMeta').textContent = '答え合わせまで非表示';
      $('stageBadge').textContent = 'QUIZ';
      mediaEl.classList.add('hidden');
      $('audioVisualWrapper').classList.remove('hidden');
    } else if (state.currentTrackId) {
      const t = state.tracks.find((x) => x.id === state.currentTrackId);
      if (t) {
        $('barTitle').textContent = t.name;
        $('barSub').textContent = `${t.ext.toUpperCase()} • ${formatTime(t.duration)}`;
        $('stageTitle').textContent = t.name;
        $('stageMeta').textContent = t.sourceZip ? `📦 ${t.sourceZip} ・ ${t.fileName}` : t.fileName;
      }
    }
    syncNativePlaybackState();
  }

  function restoreAfterQuiz() {
    const q = state.quiz;
    clearInterval(q.timerInterval);
    q.active = false; q.revealed = false; q.listenFull = false;
    mediaEl.pause();
    state.vocalCancel = q.savedVocalCancel;
    state.speed = q.savedSpeed;
    $('vocalCancelSlider').value = Math.round(state.vocalCancel * 100);
    $('vocalCancelVal').textContent = `${Math.round(state.vocalCancel * 100)}%`;
    $('speedSlider').value = state.speed;
    $('speedValue').textContent = `${state.speed.toFixed(2)}x`;
    applyVocalCancel(); applyPlaybackSpeed(); applyQuizSpoilersMask(false); renderTrackList();
  }

  async function startIntroQuiz() {
    const sourceKey = $('quizSourceSelect').value || 'all';
    const pool = getTracksByListKey(sourceKey);
    const mode = $('quizModeSelect').value;

    if (pool.length < 2 && mode !== 'self') {
      return toast('4択・早押しモードは対象リストに2曲以上必要です（自己採点なら1曲からOK）');
    }
    if (pool.length < 1) {
      return toast('出題できる曲がありません。先に曲・動画・ZIPを読み込んでください');
    }

    await initAudioGraph();
    const q = state.quiz;
    q.savedVocalCancel = state.vocalCancel;
    q.savedSpeed = state.speed;
    q.active = true; q.mode = mode;
    q.startPos = $('quizStartPosSelect').value;
    q.clipSec = parseFloat($('quizDurationSelect').value);
    const reqCount = parseInt($('quizCountSelect').value, 10);
    q.totalQuestions = reqCount === 0 ? 0 : Math.min(reqCount, pool.length);
    q.vocalCut = $('quizVocalCutCheck').checked;
    q.fastSpeed = $('quizFastSpeedCheck').checked;
    q.pool = pool; q.queue = shuffleArray(pool);
    q.index = 0; q.score = 0; q.combo = 0; q.maxCombo = 0;
    q.correctCount = 0; q.times = []; q.records = [];

    if (q.vocalCut) { state.vocalCancel = 0.95; applyVocalCancel(); }
    if (q.fastSpeed) { state.speed = 1.5; applyPlaybackSpeed(); }

    $('quizSetupView').classList.add('hidden');
    $('quizResultView').classList.add('hidden');
    $('quizPlayView').classList.remove('hidden');

    loadQuizQuestion();
  }

  async function loadQuizQuestion() {
    const q = state.quiz;
    if (q.totalQuestions > 0 && q.index >= q.totalQuestions) return finishIntroQuiz();
    if (q.index >= q.queue.length) q.queue = q.queue.concat(shuffleArray(q.pool));

    const track = q.queue[q.index];
    q.currentTrack = track; q.revealed = false; q.listenFull = false; q.elapsedSec = 0;

    const dur = track.duration || 0;
    if (q.startPos === 'random' && dur > 15) {
      const minStart = dur * 0.2;
      const maxStart = Math.max(minStart, dur * 0.75 - Math.max(3, q.clipSec));
      q.clipStart = minStart + Math.random() * Math.max(1, maxStart - minStart);
    } else {
      q.clipStart = 0;
    }
    q.clipEnd = q.clipSec > 0 ? (q.clipStart + q.clipSec) : null;

    $('quizProgressBadge').textContent = q.totalQuestions > 0 ? `Q${q.index + 1} / ${q.totalQuestions}` : `Q${q.index + 1} (エンドレス)`;
    $('quizScoreVal').textContent = q.score;
    $('quizComboVal').textContent = q.combo;
    $('quizTimerVal').textContent = '0.00s';
    $('quizStatusIcon').textContent = '🎵';
    $('quizStatusIcon').classList.add('playing');
    $('quizStatusText').textContent = q.clipSec > 0 ? `♪ ${q.clipSec}秒間 再生中... この曲は何？` : '♪ 再生中... この曲は何？';

    $('quizRevealBox').classList.add('hidden');
    $('btnQuizExtend').classList.toggle('hidden', q.clipSec <= 0);
    $('btnQuizGiveUp').classList.remove('hidden');

    $('quizBuzzerWrap').classList.toggle('hidden', q.mode !== 'buzzer');
    $('quizChoicesWrap').classList.toggle('hidden', q.mode !== 'choice4');
    $('quizSelfWrap').classList.toggle('hidden', q.mode !== 'self');
    if (q.mode === 'self') {
      $('btnQuizShowSelfAnswer').classList.remove('hidden');
      $('quizSelfJudgeRow').classList.add('hidden');
    }
    if (q.mode === 'choice4' || q.mode === 'buzzer') buildQuizChoices(track);

    applyQuizSpoilersMask(true);
    await playQuizAudioClip(q.clipStart, q.clipEnd);

    clearInterval(q.timerInterval);
    q.questionStartMs = performance.now();
    q.timerInterval = setInterval(() => {
      if (!q.active || q.revealed) return;
      q.elapsedSec = (performance.now() - q.questionStartMs) / 1000;
      $('quizTimerVal').textContent = `${q.elapsedSec.toFixed(2)}s`;
    }, 50);
  }

  async function playQuizAudioClip(startSec, endSec) {
    const q = state.quiz, track = q.currentTrack;
    if (!track) return;
    await initAudioGraph();
    if (mediaEl.src !== track.url) {
      mediaEl.src = track.url;
      await new Promise((resolve) => {
        const done = () => resolve();
        mediaEl.addEventListener('loadedmetadata', done, { once: true });
        setTimeout(done, 1200);
      });
    }
    q.clipEnd = endSec;
    mediaEl.currentTime = Math.max(0, startSec);
    applyPlaybackSpeed();
    mediaEl.volume = parseFloat($('volumeSlider').value);
    try {
      await mediaEl.play();
      $('quizStatusIcon').classList.add('playing');
      $('btnPlayPause').textContent = '⏸';
      syncNativePlaybackState(true);
    } catch {}
  }

  function buildQuizChoices(correctTrack) {
    const q = state.quiz;
    const others = shuffleArray(q.pool.filter((t) => t.id !== correctTrack.id)).slice(0, 3);
    const options = shuffleArray([correctTrack, ...others]);
    const wrap = $('quizChoicesWrap'); wrap.innerHTML = '';
    options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-choice-btn'; btn.dataset.trackId = opt.id; btn.textContent = opt.name;
      btn.onclick = () => submitQuizChoice(opt.id);
      wrap.appendChild(btn);
    });
  }

  function handleQuizBuzzer() {
    const q = state.quiz;
    if (!q.active || q.revealed) return;
    clearInterval(q.timerInterval);
    q.elapsedSec = (performance.now() - q.questionStartMs) / 1000;
    $('quizTimerVal').textContent = `${q.elapsedSec.toFixed(2)}s`;
    mediaEl.pause();
    $('quizStatusIcon').classList.remove('playing');
    $('quizStatusIcon').textContent = '🚨';
    $('quizStatusText').textContent = `早押し！ (${q.elapsedSec.toFixed(2)}秒) 曲名を選んでください！`;
    $('quizBuzzerWrap').classList.add('hidden');
    $('quizChoicesWrap').classList.remove('hidden');
  }

  function submitQuizChoice(selectedId) {
    const q = state.quiz;
    if (!q.active || q.revealed) return;
    const isCorrect = selectedId === q.currentTrack.id;
    $('quizChoicesWrap').querySelectorAll('.quiz-choice-btn').forEach((btn) => {
      btn.disabled = true;
      if (btn.dataset.trackId === q.currentTrack.id) btn.classList.add('correct');
      else if (btn.dataset.trackId === selectedId && !isCorrect) btn.classList.add('wrong');
    });
    revealQuizAnswer(isCorrect);
  }

  function revealQuizAnswer(isCorrect, gaveUp = false) {
    const q = state.quiz;
    clearInterval(q.timerInterval);
    if (q.elapsedSec === 0) q.elapsedSec = (performance.now() - q.questionStartMs) / 1000;
    q.revealed = true;
    mediaEl.pause();
    $('quizStatusIcon').classList.remove('playing');
    $('btnQuizGiveUp').classList.add('hidden');
    $('quizBuzzerWrap').classList.add('hidden');
    $('quizSelfWrap').classList.add('hidden');

    let gained = 0;
    if (isCorrect) {
      q.correctCount++; q.combo++;
      if (q.combo > q.maxCombo) q.maxCombo = q.combo;
      const speedBonus = Math.max(0, Math.round((10 - Math.min(10, q.elapsedSec)) * 30));
      const comboBonus = (q.combo - 1) * 50;
      const hardBonus = (q.clipSec > 0 && q.clipSec <= 1 ? 150 : 0) + (q.vocalCut ? 100 : 0) + (q.fastSpeed ? 80 : 0);
      gained = 100 + speedBonus + comboBonus + hardBonus;
      q.score += gained; q.times.push(q.elapsedSec);
    } else {
      q.combo = 0;
    }

    q.records.push({ track: q.currentTrack, correct: isCorrect, time: q.elapsedSec });
    $('quizScoreVal').textContent = q.score;
    $('quizComboVal').textContent = q.combo;
    $('quizStatusIcon').textContent = isCorrect ? '🎉' : '😢';
    $('quizStatusText').textContent = isCorrect ? `正解！ +${gained} pt` : (gaveUp ? 'ギブアップ！' : '残念… 不正解！');
    $('quizJudgeTitle').textContent = isCorrect ? `⭕ 正解！ (+${gained} pt)` : (gaveUp ? '🏳️ 答えはこちら' : '❌ 不正解…');
    $('quizAnswerName').textContent = q.currentTrack.name;
    $('quizAnswerMeta').textContent = `回答タイム: ${q.elapsedSec.toFixed(2)}秒${q.currentTrack.sourceZip ? ` • 📦 ${q.currentTrack.sourceZip}` : ''}`;

    const isLast = q.totalQuestions > 0 && (q.index + 1 >= q.totalQuestions);
    $('btnQuizNext').textContent = isLast ? '🏁 結果を見る' : '次の問題へ ➔';
    $('quizRevealBox').classList.remove('hidden');
    syncNativePlaybackState(false);
  }

  function finishIntroQuiz() {
    const q = state.quiz, total = q.records.length;
    const rate = total ? Math.round((q.correctCount / total) * 100) : 0;
    const avg = q.times.length ? (q.times.reduce((a, b) => a + b, 0) / q.times.length) : 0;
    let isNewRecord = false;
    if (q.score > state.quizBestScore) { state.quizBestScore = q.score; isNewRecord = true; saveMeta(); }

    $('quizFinalScore').textContent = q.score;
    $('quizResCorrect').textContent = `${q.correctCount} / ${total}`;
    $('quizResRate').textContent = `${rate}%`;
    $('quizResAvgTime').textContent = `${avg.toFixed(2)}s`;
    $('quizResMaxCombo').textContent = q.maxCombo;
    $('quizNewRecordBadge').classList.toggle('hidden', !isNewRecord);
    $('quizBestScore').textContent = state.quizBestScore;

    const listWrap = $('quizHistoryList'); listWrap.innerHTML = '';
    q.records.forEach((rec, i) => {
      const row = document.createElement('div'); row.className = 'quiz-hist-row';
      row.innerHTML = `<span>${rec.correct ? '⭕' : '❌'} Q${i + 1}</span><span class="quiz-hist-name">${escapeHtml(rec.track.name)}</span><span class="muted">${rec.time.toFixed(2)}s ▶</span>`;
      row.onclick = () => { restoreAfterQuiz(); switchTab('media'); playTrack(rec.track.id); };
      listWrap.appendChild(row);
    });

    restoreAfterQuiz();
    $('quizPlayView').classList.add('hidden');
    $('quizResultView').classList.remove('hidden');
  }

  // ==========================================
  // アップデート & リモート管理者機能
  // ==========================================
  async function fetchRemoteConfig() {
    if (!CFG.githubOwner || !CFG.githubRepo) return;
    try {
      const url = `https://raw.githubusercontent.com/${CFG.githubOwner}/${CFG.githubRepo}/main/remote-config.json?t=${Date.now()}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      state.remoteConfig = await res.json();
      applyRemoteConfig();
    } catch {}
  }

  function applyRemoteConfig() {
    const rc = state.remoteConfig || {};
    if (rc.announcement && rc.announcement.enabled && rc.announcement.text) {
      $('announcementText').textContent = `📢 ${rc.announcement.text}`;
      $('announcementBar').classList.remove('hidden');
    } else {
      $('announcementBar').classList.add('hidden');
    }
    if (rc.maintenance && rc.maintenance.enabled && !state.adminBypassMaint) {
      $('maintenanceMsg').textContent = rc.maintenance.message || '現在メンテナンス中です。';
      $('maintenanceOverlay').classList.remove('hidden');
    } else {
      $('maintenanceOverlay').classList.add('hidden');
    }
    state.forceUpdateRequired = Boolean(rc.minRequiredVersion && compareVersions(rc.minRequiredVersion, installedVersion) > 0);
  }

  async function checkGithubUpdate(manual = false) {
    if (!CFG.githubOwner || !CFG.githubRepo) return;
    try {
      if (manual) toast('🔄 GitHub Releases を確認中...');
      const res = await fetch(`https://api.github.com/repos/${CFG.githubOwner}/${CFG.githubRepo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github.v3+json' }
      });
      if (!res.ok) { if (manual) toast('まだリリース版APKが公開されていません'); return; }
      const rel = await res.json();
      const latestTag = (rel.tag_name || '').replace(/^v/i, '');
      const apkAsset = (rel.assets || []).find((a) => a.name.toLowerCase().endsWith('.apk'));
      state.latestRelease = {
        version: latestTag,
        notes: rel.body || '最新バージョンが公開されています。',
        downloadUrl: apkAsset ? apkAsset.browser_download_url : rel.html_url
      };
      if (compareVersions(latestTag, installedVersion) > 0 || state.forceUpdateRequired) {
        $('updateBannerText').textContent = `🚀 最新版 v${latestTag} が利用可能です（現在 v${installedVersion}）`;
        $('updateBanner').classList.remove('hidden');
        if (manual || state.forceUpdateRequired) openUpdateModal();
      } else if (manual) {
        toast(`✅ 最新バージョンです (v${installedVersion})`);
      }
    } catch {
      if (manual) toast('アップデート確認に失敗しました');
    }
  }

  function openUpdateModal() {
    if (!state.latestRelease) return toast('最新リリース情報がありません');
    $('updateModalTitle').textContent = state.forceUpdateRequired ? '⚠️ 必須アップデートがあります' : '🚀 アップデートのお知らせ';
    $('updateModalVersion').textContent = `現在 v${installedVersion} → 最新 v${state.latestRelease.version}`;
    $('updateModalNotes').textContent = state.latestRelease.notes;
    $('btnLaterUpdate').classList.toggle('hidden', state.forceUpdateRequired);
    $('btnCloseUpdateModal').classList.toggle('hidden', state.forceUpdateRequired);
    $('updateModal').classList.remove('hidden');
  }

  let logoTapCount = 0, logoTapTimer = null;
  function handleLogoTap() {
    logoTapCount++;
    clearTimeout(logoTapTimer);
    if (logoTapCount >= 5) {
      logoTapCount = 0;
      $('adminPassInput').value = '';
      $('adminAuthModal').classList.remove('hidden');
      setTimeout(() => $('adminPassInput').focus(), 100);
      return;
    }
    logoTapTimer = setTimeout(() => { logoTapCount = 0; }, 2200);
  }

  function openAdminPanel() {
    const rc = state.remoteConfig || {};
    $('adminDebugInfo').innerHTML = `
      <strong>バージョン:</strong> v${installedVersion} (Build ${installedBuildCode})<br>
      <strong>リポジトリ:</strong> ${CFG.githubOwner}/${CFG.githubRepo}<br>
      <strong>Native Bridge:</strong> ${nativeBridge ? '🟢 接続済 (BG再生・ウィジェット・共有受信有効)' : '🟡 Webモード'}<br>
      <strong>読込済み曲数:</strong> ${state.tracks.length} 曲
    `;
    $('admAnnounceEnabled').checked = Boolean(rc.announcement && rc.announcement.enabled);
    $('admAnnounceText').value = (rc.announcement && rc.announcement.text) || '';
    $('admMaintEnabled').checked = Boolean(rc.maintenance && rc.maintenance.enabled);
    $('admMaintMsg').value = (rc.maintenance && rc.maintenance.message) || '現在メンテナンス中です。';
    $('admMinVer').value = rc.minRequiredVersion || installedVersion;
    $('admGithubToken').value = localStorage.getItem('st_adm_gh_token') || '';
    $('adminPanelModal').classList.remove('hidden');
  }

  function buildAdminRemoteConfigObj() {
    return {
      announcement: { enabled: $('admAnnounceEnabled').checked, text: $('admAnnounceText').value.trim(), type: 'info' },
      maintenance: { enabled: $('admMaintEnabled').checked, message: $('admMaintMsg').value.trim() || '現在メンテナンス中です。' },
      minRequiredVersion: $('admMinVer').value.trim() || '1.0.0',
      updatedAt: new Date().toISOString()
    };
  }

  async function pushRemoteConfigToGithub() {
    const token = $('admGithubToken').value.trim();
    if (!token) return toast('即時配信には GitHub Token を入力してください');
    localStorage.setItem('st_adm_gh_token', token);
    const newCfg = buildAdminRemoteConfigObj();
    const contentB64 = btoa(unescape(encodeURIComponent(JSON.stringify(newCfg, null, 2))));
    const apiUrl = `https://api.github.com/repos/${CFG.githubOwner}/${CFG.githubRepo}/contents/remote-config.json`;
    try {
      toast('🚀 GitHubへ設定を配信中...');
      let sha = undefined;
      const g = await fetch(apiUrl, { headers: { Authorization: `token ${token}` } });
      if (g.ok) sha = (await g.json()).sha;
      const p = await fetch(apiUrl, {
        method: 'PUT',
        headers: { Authorization: `token ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Update remote-config.json via Admin', content: contentB64, sha })
      });
      if (!p.ok) throw new Error(`HTTP ${p.status}`);
      state.remoteConfig = newCfg;
      applyRemoteConfig();
      toast('✅ リモート設定を配信しました！');
    } catch (e) { toast(`❌ 配信エラー: ${e.message}`); }
  }

  // ==========================================
  // Web Audio API（カラオケ・ピッチ・EQ・リバーブ）
  // ==========================================
  const PITCH_WORKLET_CODE = `
    class PitchShiftProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() { return [{ name: 'semitones', defaultValue: 0, minValue: -12, maxValue: 12 }]; }
      constructor() {
        super();
        this.bufSize = 4096; this.winSize = 2048;
        this.buffers = [new Float32Array(this.bufSize), new Float32Array(this.bufSize)];
        this.writeIdx = 0; this.phase = 0;
      }
      readInterp(buf, idx) {
        const s = this.bufSize, w = ((idx % s) + s) % s;
        const i0 = Math.floor(w), i1 = (i0 + 1) % s, f = w - i0;
        return buf[i0] * (1 - f) + buf[i1] * f;
      }
      process(inputs, outputs, parameters) {
        const input = inputs[0], output = outputs[0];
        if (!input || !input.length) return true;
        const semi = parameters.semitones[0];
        const channels = Math.min(input.length, output.length, 2);
        if (Math.abs(semi) < 0.01) {
          for (let ch = 0; ch < channels; ch++) {
            output[ch].set(input[ch]);
            const buf = this.buffers[ch];
            for (let i = 0; i < input[ch].length; i++) buf[(this.writeIdx + i) % this.bufSize] = input[ch][i];
          }
          this.writeIdx = (this.writeIdx + input[0].length) % this.bufSize;
          return true;
        }
        const ratio = Math.pow(2, semi / 12), phaseStep = (1 - ratio) / this.winSize;
        for (let i = 0; i < input[0].length; i++) {
          for (let ch = 0; ch < channels; ch++) this.buffers[ch][this.writeIdx] = input[ch][i];
          const p1 = this.phase, p2 = (p1 + 0.5) % 1;
          const d1 = p1 * this.winSize, d2 = p2 * this.winSize;
          const w1 = 0.5 * (1 - Math.cos(2 * Math.PI * p1)), w2 = 0.5 * (1 - Math.cos(2 * Math.PI * p2));
          for (let ch = 0; ch < channels; ch++) {
            output[ch][i] = this.readInterp(this.buffers[ch], this.writeIdx - d1) * w1
                          + this.readInterp(this.buffers[ch], this.writeIdx - d2) * w2;
          }
          this.writeIdx = (this.writeIdx + 1) % this.bufSize;
          this.phase = ((this.phase + phaseStep) % 1 + 1) % 1;
        }
        return true;
      }
    }
    registerProcessor('pitch-shift-processor', PitchShiftProcessor);
  `;

  function createImpulseResponse(ctx, duration = 2.0, decay = 2.5) {
    const len = ctx.sampleRate * duration;
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return impulse;
  }

  async function initAudioGraph() {
    if (audioGraphReady) {
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    mediaSource = audioCtx.createMediaElementSource(mediaEl);

    dryGain = audioCtx.createGain();
    cancelGain = audioCtx.createGain();
    bassGain = audioCtx.createGain();
    const vocalSum = audioCtx.createGain();
    mediaSource.connect(dryGain); dryGain.connect(vocalSum);

    const splitter = audioCtx.createChannelSplitter(2);
    const invertR = audioCtx.createGain(); invertR.gain.value = -1;
    const monoCancel = audioCtx.createGain();
    const merger = audioCtx.createChannelMerger(2);
    mediaSource.connect(splitter);
    splitter.connect(monoCancel, 0);
    splitter.connect(invertR, 1); invertR.connect(monoCancel);
    monoCancel.connect(merger, 0, 0); monoCancel.connect(merger, 0, 1);
    merger.connect(cancelGain); cancelGain.connect(vocalSum);

    const bassFilter = audioCtx.createBiquadFilter();
    bassFilter.type = 'lowpass'; bassFilter.frequency.value = 160;
    mediaSource.connect(bassFilter); bassFilter.connect(bassGain); bassGain.connect(vocalSum);

    let afterPitchNode = vocalSum;
    try {
      if (audioCtx.audioWorklet) {
        const blob = new Blob([PITCH_WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await audioCtx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        pitchNode = new AudioWorkletNode(audioCtx, 'pitch-shift-processor', {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]
        });
        vocalSum.connect(pitchNode);
        afterPitchNode = pitchNode;
      }
    } catch {}

    let prev = afterPitchNode;
    eqFilters = EQ_FREQS.map((freq, idx) => {
      const f = audioCtx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : (idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking');
      f.frequency.value = freq; f.Q.value = 1.4; f.gain.value = state.eqGains[idx];
      prev.connect(f); prev = f; return f;
    });

    masterReverbConvolver = audioCtx.createConvolver();
    masterReverbConvolver.buffer = createImpulseResponse(audioCtx, 2.2, 2.4);
    masterReverbDry = audioCtx.createGain();
    masterReverbWet = audioCtx.createGain();
    const masterOut = audioCtx.createGain();
    prev.connect(masterReverbDry); prev.connect(masterReverbConvolver);
    masterReverbConvolver.connect(masterReverbWet);
    masterReverbDry.connect(masterOut); masterReverbWet.connect(masterOut);

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.82;
    masterOut.connect(analyser); analyser.connect(audioCtx.destination);

    audioGraphReady = true;
    applyVocalCancel(); applyPitch(); applyMasterReverb();
  }

  function applyVocalCancel() {
    if (!audioGraphReady) return;
    const amt = state.vocalCancel;
    dryGain.gain.setTargetAtTime(1 - amt, audioCtx.currentTime, 0.02);
    cancelGain.gain.setTargetAtTime(amt * 0.9, audioCtx.currentTime, 0.02);
    bassGain.gain.setTargetAtTime(state.bassPreserve ? amt * 0.85 : 0, audioCtx.currentTime, 0.02);
  }

  function applyPitch() {
    if (!audioGraphReady || !pitchNode) return;
    const p = pitchNode.parameters.get('semitones');
    if (p) p.setValueAtTime(state.pitchSemitones, audioCtx.currentTime);
  }

  function applyMasterReverb() {
    if (!audioGraphReady) return;
    masterReverbDry.gain.setTargetAtTime(1 - state.masterReverb * 0.4, audioCtx.currentTime, 0.02);
    masterReverbWet.gain.setTargetAtTime(state.masterReverb * 0.85, audioCtx.currentTime, 0.02);
  }

  function applyPlaybackSpeed() {
    mediaEl.playbackRate = state.speed;
    if ('preservesPitch' in mediaEl) mediaEl.preservesPitch = state.preservesPitch;
    if ('webkitPreservesPitch' in mediaEl) mediaEl.webkitPreservesPitch = state.preservesPitch;
    if (state.currentTrackId && !state.quiz.active) syncNativePlaybackState();
  }

  async function toggleMic() {
    if (micActive) {
      if (micStream) micStream.getTracks().forEach((t) => t.stop());
      micActive = false;
      $('btnMicToggle').textContent = 'マイク ON';
      $('btnMicToggle').classList.add('btn-primary');
      $('pitchNote').textContent = '--'; $('pitchHz').textContent = '0 Hz'; $('pitchNeedle').style.left = '50%';
      return;
    }
    try {
      if (nativeBridge && nativeBridge.requestMicPermission) nativeBridge.requestMicPermission();
      await initAudioGraph();
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      micSource = audioCtx.createMediaStreamSource(micStream);
      micGainNode = audioCtx.createGain(); micGainNode.gain.value = parseFloat($('micVolSlider').value) / 100;
      micReverbSend = audioCtx.createGain(); micReverbSend.gain.value = parseFloat($('reverbSlider').value) / 100;
      micAnalyser = audioCtx.createAnalyser(); micAnalyser.fftSize = 2048;

      micSource.connect(micAnalyser); micSource.connect(micGainNode);
      micGainNode.connect(audioCtx.destination); micGainNode.connect(micReverbSend);
      micReverbSend.connect(masterReverbConvolver);
      const micWetOut = audioCtx.createGain(); micWetOut.gain.value = 0.7;
      masterReverbConvolver.connect(micWetOut); micWetOut.connect(audioCtx.destination);

      micActive = true;
      $('btnMicToggle').textContent = 'マイク OFF';
      $('btnMicToggle').classList.remove('btn-primary');
      toast('🎤 マイクON（イヤホン使用を推奨します）');
    } catch {
      toast('マイク権限を許可してから再度タップしてください');
    }
  }

  const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  function detectPitch(buf, rate) {
    let rms = 0;
    for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    if (Math.sqrt(rms / buf.length) < 0.015) return null;
    const minLag = Math.floor(rate / 1050), maxLag = Math.floor(rate / 75);
    let bestLag = -1, bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < buf.length - lag; i += 2) corr += buf[i] * buf[i + lag];
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    return (bestLag === -1 || bestCorr < 0.01) ? null : rate / bestLag;
  }

  // ==========================================
  // 統合ファイル読み込み（ZIP親フォルダ自動リスト作成対応）
  // ==========================================
  async function handleUnifiedFiles(fileList, opts = {}) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const autoPlayNew = Boolean(opts.autoPlayNew);

    let addedAudio = 0, addedVideo = 0, addedLyrics = 0, skipped = 0;
    const touchedFolderPlaylists = new Set();
    const createdFolderPlaylists = new Set();
    const directLyricsByBase = {};
    const standaloneLyrics = [];
    const addedTracksInBatch = [];
    const directAddedTracks = [];
    const zipFiles = [];

    for (const file of files) {
      const info = classifyMediaFile(file.name, file.type);
      if (info.kind === 'zip') {
        zipFiles.push(file);
      } else if (info.kind === 'lyric') {
        const text = await file.text();
        directLyricsByBase[stripExt(file.name).toLowerCase()] = text;
        standaloneLyrics.push({ name: file.name, text });
        addedLyrics++;
      } else if (info.kind === 'audio' || info.kind === 'video') {
        const isVideo = info.kind === 'video';
        const typedBlob = (file.type && (file.type.startsWith('audio/') || file.type.startsWith('video/')))
          ? file : new Blob([file], { type: info.mime });
        const displayFileName = getExt(file.name) ? file.name : `${file.name}.${info.ext}`;
        const track = await registerTrack(typedBlob, displayFileName, info.ext, isVideo, '');
        addedTracksInBatch.push(track);
        directAddedTracks.push(track);
        if (isVideo) addedVideo++; else addedAudio++;
      } else {
        skipped++;
      }
    }

    for (const track of addedTracksInBatch) {
      const key = track.name.toLowerCase();
      if (directLyricsByBase[key]) state.lyricsMap[track.id] = directLyricsByBase[key];
    }

    if (addedTracksInBatch.length === 0 && zipFiles.length === 0 && standaloneLyrics.length > 0 && state.currentTrackId) {
      state.lyricsMap[state.currentTrackId] = standaloneLyrics[0].text;
      saveMeta(); renderLyricsForCurrent(); renderTrackList();
      toast(`📜 歌詞「${standaloneLyrics[0].name}」を再生中の曲に設定しました`);
      return;
    }

    for (const zfile of zipFiles) {
      toast(`📦 ${zfile.name} を展開中...`);
      try {
        const zip = await JSZip.loadAsync(zfile, { decodeFileName: decodeZipFileName });
        const entries = Object.values(zip.files).filter((f) => {
          const norm = normalizeZipPath(f.name);
          return !f.dir && !norm.startsWith('__MACOSX/') && !norm.includes('/__MACOSX/');
        });

        const zipLyricsByFull = {}, zipLyricsByBase = {};
        for (const entry of entries) {
          const info = classifyMediaFile(entry.name, '');
          if (info.kind === 'lyric') {
            const text = await entry.async('string');
            zipLyricsByFull[stripPathExtLower(entry.name)] = text;
            zipLyricsByBase[stripExt(entry.name).toLowerCase()] = text;
            addedLyrics++;
          }
        }

        for (const entry of entries) {
          const info = classifyMediaFile(entry.name, '');
          if (info.kind !== 'audio' && info.kind !== 'video') continue;
          const isVideo = info.kind === 'video';
          const rawBlob = await entry.async('blob');
          const typedBlob = new Blob([rawBlob], { type: info.mime });
          const cleanName = normalizeZipPath(entry.name).split('/').pop();
          const parentFolder = getParentFolderName(entry.name);
          const sourceLabel = parentFolder ? `${zfile.name} / ${parentFolder}` : zfile.name;

          const track = await registerTrack(typedBlob, cleanName, info.ext, isVideo, sourceLabel);
          const fullKey = stripPathExtLower(entry.name);
          const baseKey = stripExt(cleanName).toLowerCase();
          if (zipLyricsByFull[fullKey]) state.lyricsMap[track.id] = zipLyricsByFull[fullKey];
          else if (zipLyricsByBase[baseKey]) state.lyricsMap[track.id] = zipLyricsByBase[baseKey];
          else if (directLyricsByBase[baseKey]) state.lyricsMap[track.id] = directLyricsByBase[baseKey];

          if (state.autoPlaylistFromFolder && parentFolder) {
            const res = addTrackToFolderPlaylist(parentFolder, track.id);
            touchedFolderPlaylists.add(parentFolder);
            if (res.created) createdFolderPlaylists.add(parentFolder);
          }
          addedTracksInBatch.push(track);
          if (isVideo) addedVideo++; else addedAudio++;
        }
      } catch (err) {
        console.error(err);
        toast(`❌ ${zfile.name} の展開に失敗しました`);
      }
    }

    const totalAdded = addedAudio + addedVideo;
    if (totalAdded > 0) {
      saveMeta(); renderAll();
      const parts = [];
      if (addedAudio > 0) parts.push(`音声${addedAudio}件`);
      if (addedVideo > 0) parts.push(`動画${addedVideo}件`);
      if (addedLyrics > 0) parts.push(`歌詞${addedLyrics}件`);
      if (touchedFolderPlaylists.size > 0) {
        parts.push(createdFolderPlaylists.size > 0 ? `📁リスト${createdFolderPlaylists.size}件自動作成` : `📁既存リスト${touchedFolderPlaylists.size}件へ追加`);
      }
      if (skipped > 0) parts.push(`非対応${skipped}件スキップ`);
      toast(`✅ ${parts.join('・')}を読み込みました`);
      if (!state.quiz.active && addedTracksInBatch.length > 0 && (autoPlayNew || !state.currentTrackId)) {
        switchTab('media');
        playTrack(addedTracksInBatch[0].id);
      }
      if (state.askPlaylistOnMultiImport && directAddedTracks.length >= 2) {
        openImportPlaylistPrompt(directAddedTracks, { fromDevice: false });
      }
    } else if (skipped > 0) {
      toast('⚠️ 対応する音声・動画・ZIPファイルが見つかりませんでした');
    }
  }

  async function registerTrack(blob, fileName, ext, isVideo, sourceZip = '') {
    const url = URL.createObjectURL(blob);
    const duration = await probeDuration(url, isVideo);
    const track = { id: genId('trk'), name: stripExt(fileName), fileName, ext, isVideo, blob, url, duration, addedAt: Date.now(), sourceZip };
    state.tracks.push(track);
    await saveTrackToDB(track);
    return track;
  }

  function probeDuration(url, isVideo) {
    return new Promise((resolve) => {
      const el = document.createElement(isVideo ? 'video' : 'audio');
      el.preload = 'metadata';
      const t = setTimeout(() => resolve(0), 2500);
      el.onloadedmetadata = () => { clearTimeout(t); resolve(el.duration || 0); };
      el.onerror = () => { clearTimeout(t); resolve(0); };
      el.src = url;
    });
  }

  async function playTrack(trackId) {
    if (state.quiz.active) restoreAfterQuiz();
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    await initAudioGraph();
    state.currentTrackId = track.id;
    state.loopA = null; state.loopB = null; updateABUI();

    mediaEl.src = track.url;
    applyPlaybackSpeed();
    mediaEl.volume = parseFloat($('volumeSlider').value);

    if (track.isVideo) {
      mediaEl.classList.remove('hidden'); $('audioVisualWrapper').classList.add('hidden');
      $('btnFullscreen').classList.remove('hidden'); $('btnQuickExtractAudio').classList.remove('hidden');
      $('barThumb').textContent = '🎬';
    } else {
      mediaEl.classList.add('hidden'); $('audioVisualWrapper').classList.remove('hidden');
      $('btnFullscreen').classList.add('hidden'); $('btnQuickExtractAudio').classList.add('hidden');
      $('barThumb').textContent = '🎵';
    }

    $('stageBadge').textContent = track.isVideo ? `VIDEO (${track.ext.toUpperCase()})` : `AUDIO (${track.ext.toUpperCase()})`;
    $('stageTitle').textContent = track.name;
    $('stageMeta').textContent = track.sourceZip ? `📦 ${track.sourceZip} ・ ${track.fileName}` : track.fileName;
    $('barTitle').textContent = track.name;
    $('barSub').textContent = `${track.ext.toUpperCase()} • ${formatTime(track.duration)}`;

    state.history = [track.id, ...state.history.filter((id) => id !== track.id)].slice(0, 50);
    saveMeta(); updateConvertSelect(track.id); renderLyricsForCurrent(); updateStageQuickButtons(); renderTrackList(); updateCounts();

    try {
      await mediaEl.play();
      $('btnPlayPause').textContent = '⏸';
      syncNativePlaybackState(true);
    } catch {
      $('btnPlayPause').textContent = '▶';
      syncNativePlaybackState(false);
    }

    if (!nativeBridge && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.name,
        artist: track.sourceZip || 'シンギング タイム',
        artwork: [{ src: './icon.png', sizes: '512x512', type: 'image/png' }]
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => togglePlay());
      navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
    }
  }

  async function togglePlay() {
    if (state.quiz.active) return;
    if (!state.currentTrackId) {
      const v = getVisibleTracks();
      if (v.length) return playTrack(v[0].id);
      return toast('曲を読み込んでください');
    }
    await initAudioGraph();
    if (mediaEl.paused) {
      await mediaEl.play(); $('btnPlayPause').textContent = '⏸'; syncNativePlaybackState(true);
    } else {
      mediaEl.pause(); $('btnPlayPause').textContent = '▶'; syncNativePlaybackState(false);
    }
  }

  function playNext(auto = false) {
    if (state.quiz.active) return;
    const list = getVisibleTracks();
    if (!list.length) return;
    if (auto && state.sleepStopAfterTrack) {
      state.sleepStopAfterTrack = false; updateSleepUI(); mediaEl.pause();
      $('btnPlayPause').textContent = '▶'; syncNativePlaybackState(false);
      return toast('🌙 曲の終了で停止しました');
    }
    if (auto && state.repeat === 'one') {
      mediaEl.currentTime = 0; mediaEl.play(); syncNativePlaybackState(true); return;
    }
    if (state.shuffle) return playTrack(list[Math.floor(Math.random() * list.length)].id);
    const idx = list.findIndex((t) => t.id === state.currentTrackId);
    if (idx + 1 < list.length) playTrack(list[idx + 1].id);
    else if (state.repeat === 'all' || !auto) playTrack(list[0].id);
    else { $('btnPlayPause').textContent = '▶'; syncNativePlaybackState(false); }
  }

  function playPrev() {
    if (state.quiz.active) return;
    if (mediaEl.currentTime > 3) { mediaEl.currentTime = 0; return; }
    const list = getVisibleTracks();
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === state.currentTrackId);
    playTrack(list[idx > 0 ? idx - 1 : list.length - 1].id);
  }

  function parseLrc(text) {
    if (!text) return [];
    const result = [], regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    let hasTime = false;
    for (const line of text.split(/\r?\n/)) {
      const matches = [...line.matchAll(regex)];
      const content = line.replace(regex, '').trim();
      if (matches.length) {
        hasTime = true;
        for (const m of matches) {
          result.push({ time: parseInt(m[1],10)*60 + parseInt(m[2],10) + (m[3]?parseInt(m[3].padEnd(3,'0'),10):0)/1000, text: content || '♪' });
        }
      } else if (line.trim()) result.push({ time: null, text: line.trim() });
    }
    if (hasTime) result.sort((a, b) => (a.time ?? 99999) - (b.time ?? 99999));
    return result;
  }

  function renderLyricsForCurrent() {
    const raw = state.currentTrackId ? state.lyricsMap[state.currentTrackId] : '';
    const box = $('lyricsDisplay');
    activeParsedLyrics = parseLrc(raw);
    if (!activeParsedLyrics.length) {
      box.innerHTML = '<p class="lyrics-empty">歌詞はまだありません。「📂 読込」または「✏️ 編集」から追加できます。</p>';
      return;
    }
    box.innerHTML = '';
    activeParsedLyrics.forEach((line) => {
      const div = document.createElement('div');
      div.className = 'lyric-line'; div.textContent = line.text;
      if (line.time !== null) div.onclick = () => { mediaEl.currentTime = line.time; };
      box.appendChild(div);
    });
  }

  function syncLyricsHighlight(t) {
    if (!activeParsedLyrics.length || document.hidden || state.quiz.active) return;
    let act = -1;
    for (let i = 0; i < activeParsedLyrics.length; i++) {
      if (activeParsedLyrics[i].time !== null && t >= activeParsedLyrics[i].time) act = i;
    }
    if (act === -1) return;
    $('lyricsDisplay').querySelectorAll('.lyric-line').forEach((el, i) => {
      const isA = i === act;
      if (el.classList.contains('active') !== isA) {
        el.classList.toggle('active', isA);
        if (isA) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }

  function resizeCanvas() {
    const r = canvas.parentElement.getBoundingClientRect();
    canvas.width = Math.max(280, r.width * devicePixelRatio);
    canvas.height = Math.max(180, r.height * devicePixelRatio);
  }
  window.addEventListener('resize', resizeCanvas);

  function renderVisualLoop() {
    requestAnimationFrame(renderVisualLoop);
    if (document.hidden) return;

    if (micActive && micAnalyser && audioCtx) {
      const buf = new Float32Array(micAnalyser.fftSize);
      micAnalyser.getFloatTimeDomainData(buf);
      const freq = detectPitch(buf, audioCtx.sampleRate);
      if (freq) {
        const midi = 12 * Math.log2(freq / 440) + 69;
        const round = Math.round(midi), cents = (midi - round) * 100;
        $('pitchNote').textContent = NOTE_NAMES[((round % 12) + 12) % 12] + (Math.floor(round / 12) - 1);
        $('pitchHz').textContent = `${Math.round(freq)} Hz`;
        $('pitchNeedle').style.left = `${Math.max(5, Math.min(95, 50 + cents))}%`;
      }
    }
    if (!analyser || $('audioVisualWrapper').classList.contains('hidden')) return;
    const w = canvas.width, h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);

    if (state.visMode === 0) {
      const bins = 56, data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const bw = w / bins;
      for (let i = 0; i < bins; i++) {
        const bh = (data[i * 3] / 255) * h * 0.85;
        const g = ctx2d.createLinearGradient(0, h, 0, h - bh);
        g.addColorStop(0, '#06b6d4'); g.addColorStop(0.5, '#7c3aed'); g.addColorStop(1, '#ec4899');
        ctx2d.fillStyle = g; ctx2d.fillRect(i * bw + 2, h - bh, bw - 4, bh);
      }
    } else if (state.visMode === 1) {
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.24;
      ctx2d.beginPath();
      for (let i = 0; i < 84; i++) {
        const a = (i / 84) * Math.PI * 2, amp = (data[i * 2] / 255) * (Math.min(w, h) * 0.22);
        const x = cx + Math.cos(a) * (r + amp), y = cy + Math.sin(a) * (r + amp);
        if (i === 0) ctx2d.moveTo(x, y); else ctx2d.lineTo(x, y);
      }
      ctx2d.closePath(); ctx2d.strokeStyle = '#06b6d4'; ctx2d.lineWidth = 3 * devicePixelRatio; ctx2d.stroke();
    } else {
      const data = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(data);
      ctx2d.beginPath(); const sl = w / data.length;
      for (let i = 0; i < data.length; i++) {
        const y = (data[i] / 128) * h / 2;
        if (i === 0) ctx2d.moveTo(0, y); else ctx2d.lineTo(i * sl, y);
      }
      ctx2d.strokeStyle = '#ec4899'; ctx2d.lineWidth = 2.5 * devicePixelRatio; ctx2d.stroke();
    }
  }

  function setConvertProgress(pct, text) {
    $('convertProgressWrap').classList.remove('hidden');
    $('convertProgressBar').style.width = `${pct}%`;
    $('convertStatusText').textContent = text;
  }

  async function renderBufferWithEffects(audioBuffer) {
    const ch = Math.min(2, audioBuffer.numberOfChannels);
    const offline = new OfflineAudioContext(ch, audioBuffer.length, audioBuffer.sampleRate);
    const src = offline.createBufferSource(); src.buffer = audioBuffer;
    let node = src;
    if (state.vocalCancel > 0 && ch === 2) {
      const amt = state.vocalCancel;
      const dry = offline.createGain(); dry.gain.value = 1 - amt;
      const wet = offline.createGain(); wet.gain.value = amt * 0.9;
      const bassG = offline.createGain(); bassG.gain.value = state.bassPreserve ? amt * 0.85 : 0;
      const sum = offline.createGain();
      src.connect(dry); dry.connect(sum);
      const sp = offline.createChannelSplitter(2), inv = offline.createGain(); inv.gain.value = -1;
      const mono = offline.createGain(), mg = offline.createChannelMerger(2);
      src.connect(sp); sp.connect(mono, 0); sp.connect(inv, 1); inv.connect(mono);
      mono.connect(mg, 0, 0); mono.connect(mg, 0, 1); mg.connect(wet); wet.connect(sum);
      const lp = offline.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
      src.connect(lp); lp.connect(bassG); bassG.connect(sum);
      node = sum;
    }
    EQ_FREQS.forEach((freq, i) => {
      if (state.eqGains[i] !== 0) {
        const f = offline.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : (i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking');
        f.frequency.value = freq; f.Q.value = 1.4; f.gain.value = state.eqGains[i];
        node.connect(f); node = f;
      }
    });
    node.connect(offline.destination); src.start(0);
    return await offline.startRendering();
  }

  function encodeWav(ab) {
    const numCh = ab.numberOfChannels, rate = ab.sampleRate, len = ab.length;
    const blockAlign = numCh * 2, dataSize = len * blockAlign;
    const buf = new ArrayBuffer(44 + dataSize), view = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    ws(0,'RIFF'); view.setUint32(4, 36 + dataSize, true); ws(8,'WAVE'); ws(12,'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, numCh, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * blockAlign, true);
    view.setUint16(32, blockAlign, true); view.setUint16(34, 16, true);
    ws(36,'data'); view.setUint32(40, dataSize, true);
    const chs = []; for (let c = 0; c < numCh; c++) chs.push(ab.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, chs[c][i]));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true); off += 2;
      }
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  async function encodeMp3(ab, kbps = 192) {
    const numCh = Math.min(2, ab.numberOfChannels), encoder = new lamejs.Mp3Encoder(numCh, ab.sampleRate, kbps);
    const f2i = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); o[i] = s < 0 ? s * 0x8000 : s * 0x7FFF; } return o; };
    const left = f2i(ab.getChannelData(0)), right = numCh > 1 ? f2i(ab.getChannelData(1)) : null;
    const step = 1152 * 20, out = [];
    for (let i = 0; i < left.length; i += step) {
      const b = numCh > 1 ? encoder.encodeBuffer(left.subarray(i, i + step), right.subarray(i, i + step)) : encoder.encodeBuffer(left.subarray(i, i + step));
      if (b.length) out.push(b);
      const pct = 35 + Math.round((i / left.length) * 60);
      setConvertProgress(pct, `MP3変換中... (${pct}%)`);
      await new Promise((r) => setTimeout(r, 0));
    }
    const end = encoder.flush(); if (end.length) out.push(end);
    return new Blob(out, { type: 'audio/mpeg' });
  }

  async function encodeViaMediaRecorder(ab, format) {
    const cands = format === 'ogg' ? ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus'] : ['audio/webm;codecs=opus', 'audio/webm'];
    const mime = cands.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error('指定形式は非対応です');
    const tc = new (window.AudioContext || window.webkitAudioContext)(), dest = tc.createMediaStreamDestination();
    const src = tc.createBufferSource(); src.buffer = ab; src.connect(dest);
    return new Promise((resolve, reject) => {
      const chunks = [], rec = new MediaRecorder(dest.stream, { mimeType: mime });
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => { tc.close(); resolve({ blob: new Blob(chunks, { type: mime }), actualExt: mime.includes('ogg') ? 'ogg' : 'webm' }); };
      rec.onerror = (e) => { tc.close(); reject(e); };
      src.onended = () => rec.stop();
      rec.start(); src.start(0);
    });
  }

  async function runConversion(actionMode) {
    const track = state.tracks.find((t) => t.id === $('convertTrackSelect').value);
    if (!track) return toast('曲を選択してください');
    const format = $('convertFormat').value;
    const base = ($('convertFileName').value || track.name).trim();
    const applyFx = $('applyEffectsOnExport').checked;

    try {
      let outBlob = track.blob, outExt = track.ext;
      if (format !== 'original') {
        setConvertProgress(12, '音声データを解析中...');
        const decCtx = new (window.AudioContext || window.webkitAudioContext)();
        let ab = await decCtx.decodeAudioData(await track.blob.arrayBuffer());
        await decCtx.close();
        if (applyFx && (format.startsWith('mp3') || format === 'wav')) {
          setConvertProgress(25, 'ボーカルカット・EQを適用中...');
          ab = await renderBufferWithEffects(ab);
        }
        if (format === 'wav') { setConvertProgress(70, 'WAV生成中...'); outBlob = encodeWav(ab); outExt = 'wav'; }
        else if (format.startsWith('mp3')) { outBlob = await encodeMp3(ab, parseInt(format.split('_')[1], 10) || 192); outExt = 'mp3'; }
        else { const r = await encodeViaMediaRecorder(ab, format); outBlob = r.blob; outExt = r.actualExt; }
      }
      const fname = `${base}.${outExt}`;
      setConvertProgress(100, `完了: ${fname}`);
      if (actionMode === 'library') {
        const nt = await registerTrack(outBlob, fname, outExt, false, '変換・抽出');
        saveMeta(); renderAll(); toast(`➕ 「${nt.name}」を追加しました`);
      } else {
        await saveOrShareFile(outBlob, fname, actionMode);
      }
    } catch (err) {
      setConvertProgress(0, '変換エラー');
      toast(`❌ 失敗: ${err.message || err}`);
    }
  }

  function getVisibleTracks() {
    let base = getTracksByListKey(state.currentList);
    const q = $('searchInput').value.trim().toLowerCase();
    if (q) base = base.filter((t) => t.name.toLowerCase().includes(q) || t.fileName.toLowerCase().includes(q));
    const sort = $('sortSelect').value;
    if (sort === 'name_asc') base.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    else if (sort === 'name_desc') base.sort((a, b) => b.name.localeCompare(a.name, 'ja'));
    else if (sort === 'type') base.sort((a, b) => Number(b.isVideo) - Number(a.isVideo));
    return base;
  }

  function updateCounts() {
    $('count-all').textContent = state.tracks.length;
    $('count-favorites').textContent = state.tracks.filter((t) => state.favorites.includes(t.id)).length;
    $('count-later').textContent = state.tracks.filter((t) => state.later.includes(t.id)).length;
    $('count-videos').textContent = state.tracks.filter((t) => t.isVideo).length;
    $('count-history').textContent = state.history.filter((id) => state.tracks.some((t) => t.id === id)).length;
    if ($('count-unlisted')) $('count-unlisted').textContent = getTracksByListKey('unlisted').length;
  }

  function renderCustomPlaylists() {
    const wrap = $('customPlaylistsContainer'); wrap.innerHTML = '';
    state.playlists.forEach((pl) => {
      const row = document.createElement('div'); row.className = 'custom-playlist-row';
      const btn = document.createElement('button');
      btn.className = `nav-item ${state.currentList === pl.id ? 'active' : ''}`;
      const cnt = pl.trackIds.filter((id) => state.tracks.some((t) => t.id === id)).length;
      btn.innerHTML = `<span class="pl-name">📁 ${escapeHtml(pl.name)}</span><span class="count">${cnt}</span>`;
      btn.onclick = () => selectList(pl.id);
      const del = document.createElement('button'); del.className = 'pl-del-btn'; del.textContent = '✕';
      del.onclick = () => {
        if (!confirm(`リスト「${pl.name}」を削除しますか？`)) return;
        state.playlists = state.playlists.filter((p) => p.id !== pl.id);
        if (state.currentList === pl.id) state.currentList = 'all';
        saveMeta(); renderAll();
      };
      row.appendChild(btn); row.appendChild(del); wrap.appendChild(row);
    });
  }

  function selectList(key) {
    state.currentList = key;
    document.querySelectorAll('.sidebar .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.list === key));
    const map = { all:'🎵 すべての曲', favorites:'❤️ お気に入り', later:'⏰ 後で聴く', videos:'🎬 動画のみ', history:'🕒 再生履歴', unlisted:'📂 未分類（リスト未登録）' };
    const pl = state.playlists.find((p) => p.id === key);
    $('currentListTitle').textContent = pl ? `📁 ${pl.name}` : (map[key] || '🎵 すべての曲');
    $('sidebar').classList.remove('open');
    renderCustomPlaylists();
    updateBulkUI();
    renderTrackList();
  }

  function renderTrackList() {
    const list = getVisibleTracks();
    $('visibleCount').textContent = `${list.length} 件`;
    const box = $('trackListContainer'); box.innerHTML = '';
    if (!list.length) {
      const emptyMsg = state.currentList === 'unlisted'
        ? '🎉 未分類の曲はありません（すべての曲が名前付きリストに登録済みです）'
        : '表示できる曲がありません。「🎵 曲・動画」や「📦 ZIP」、または他アプリの共有メニューから取り込めます。';
      box.innerHTML = `<div class="empty-state"><p>${emptyMsg}</p></div>`;
      return;
    }

    list.forEach((track) => {
      const isP = !state.quiz.active && track.id === state.currentTrackId;
      const isF = state.favorites.includes(track.id), isL = state.later.includes(track.id);
      const isSel = state.selectionMode && state.selectedIds.has(track.id);

      const row = document.createElement('div');
      row.className = `track-row ${isP ? 'playing' : ''} ${isSel ? 'selected' : ''}`;

      const leftHtml = state.selectionMode
        ? `<div class="track-check">${isSel ? '✓' : ''}</div>`
        : `<div class="track-play-icon">${isP ? '🔊' : (track.isVideo ? '🎬' : '🎵')}</div>`;

      const rightHtml = state.selectionMode
        ? `<div class="track-actions"><span class="muted">${formatTime(track.duration)}</span></div>`
        : `<div class="track-actions">
            <button class="t-btn btn-fav ${isF ? 'active' : ''}">${isF ? '❤️' : '🤍'}</button>
            <button class="t-btn btn-later ${isL ? 'active-later' : ''}">⏰</button>
            <button class="t-btn btn-add-pl">➕</button>
            <button class="t-btn btn-conv">📤</button>
            <button class="t-btn btn-del">🗑️</button>
          </div>`;

      row.innerHTML = `
        ${leftHtml}
        <div class="track-main">
          <div class="track-name">${escapeHtml(track.name)}</div>
          <div class="track-meta">
            <span class="type-tag ${track.isVideo ? 'video' : ''}">${track.ext.toUpperCase()}</span>
            ${state.lyricsMap[track.id] ? '<span class="type-tag lrc">歌詞</span>' : ''}
            <span>${formatTime(track.duration)}</span>
          </div>
        </div>
        ${rightHtml}`;

      if (state.selectionMode) {
        row.onclick = () => toggleTrackSelection(track.id);
      } else {
        // 通常時：長押しで複数選択モードへ自動移行
        let pressTimer = null;
        let longPressed = false;
        const startPress = () => {
          longPressed = false;
          pressTimer = setTimeout(() => {
            longPressed = true;
            setSelectionMode(true, track.id);
            toast('☑️ 複数選択モードにしました');
          }, 520);
        };
        const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

        row.addEventListener('touchstart', startPress, { passive: true });
        row.addEventListener('touchend', cancelPress);
        row.addEventListener('touchmove', cancelPress);
        row.addEventListener('touchcancel', cancelPress);
        row.addEventListener('mousedown', startPress);
        row.addEventListener('mouseup', cancelPress);
        row.addEventListener('mouseleave', cancelPress);

        row.querySelector('.track-play-icon').onclick = () => { if (!longPressed) playTrack(track.id); };
        row.querySelector('.track-main').onclick = () => { if (!longPressed) playTrack(track.id); };
        row.querySelector('.btn-fav').onclick = (e) => { e.stopPropagation(); toggleFavorite(track.id); };
        row.querySelector('.btn-later').onclick = (e) => { e.stopPropagation(); toggleLater(track.id); };
        row.querySelector('.btn-add-pl').onclick = (e) => { e.stopPropagation(); openAddToPlaylistModal([track.id]); };
        row.querySelector('.btn-conv').onclick = (e) => { e.stopPropagation(); updateConvertSelect(track.id); switchTab('convert'); };
        row.querySelector('.btn-del').onclick = (e) => { e.stopPropagation(); deleteTrack(track.id); };
      }

      box.appendChild(row);
    });
  }

  function updateConvertSelect(pref = null) {
    const sel = $('convertTrackSelect'), prev = pref || sel.value || state.currentTrackId;
    sel.innerHTML = '';
    state.tracks.forEach((t) => {
      const o = document.createElement('option'); o.value = t.id;
      o.textContent = `${t.isVideo ? '[動画] ' : '[音声] '}${t.name} (.${t.ext})`;
      sel.appendChild(o);
    });
    if (prev && state.tracks.some((t) => t.id === prev)) sel.value = prev;
    const c = state.tracks.find((t) => t.id === sel.value);
    $('convertFileName').value = c ? c.name : '';
  }

  function toggleFavorite(id) {
    state.favorites = state.favorites.includes(id) ? state.favorites.filter((x) => x !== id) : [...state.favorites, id];
    saveMeta(); updateCounts(); updateStageQuickButtons(); renderTrackList(); updateQuizSourceOptions();
  }

  function toggleLater(id) {
    state.later = state.later.includes(id) ? state.later.filter((x) => x !== id) : [...state.later, id];
    saveMeta(); updateCounts(); updateStageQuickButtons(); renderTrackList(); updateQuizSourceOptions();
  }

  function updateStageQuickButtons() {
    const id = state.currentTrackId;
    const isF = id && state.favorites.includes(id), isL = id && state.later.includes(id);
    $('btnStageFav').textContent = isF ? '❤️ お気に入り済' : '🤍 お気に入り';
    $('btnStageFav').classList.toggle('active', Boolean(isF));
    $('btnStageLater').textContent = isL ? '⏰ 後で聴く済' : '⏰ 後で聴く';
    $('btnStageLater').classList.toggle('active', Boolean(isL));
  }

  async function deleteTrack(id) {
    const idx = state.tracks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const [rm] = state.tracks.splice(idx, 1);
    URL.revokeObjectURL(rm.url); await deleteTrackFromDB(id);
    delete state.lyricsMap[id];
    state.selectedIds.delete(id);
    state.favorites = state.favorites.filter((x) => x !== id);
    state.later = state.later.filter((x) => x !== id);
    state.history = state.history.filter((x) => x !== id);
    state.playlists.forEach((p) => { p.trackIds = p.trackIds.filter((x) => x !== id); });
    if (state.currentTrackId === id) {
      mediaEl.pause(); state.currentTrackId = null; $('btnPlayPause').textContent = '▶';
      syncNativePlaybackState(false);
    }
    saveMeta(); renderAll(); toast('🗑️ 削除しました');
  }

  function createNamedPlaylist() {
    const name = prompt('新しいリスト名を入力してください');
    if (!name || !name.trim()) return null;
    const pl = { id: genId('pl'), name: name.trim(), trackIds: [] };
    state.playlists.push(pl); saveMeta(); updateCounts(); renderCustomPlaylists(); renderTrackList(); updateQuizSourceOptions(); if (state.selectionMode) updateBulkUI();
    return pl;
  }

  // 単曲・複数曲どちらでも使えるプレイリスト追加モーダル
  function openAddToPlaylistModal(trackIds) {
    const ids = Array.isArray(trackIds) ? trackIds : [trackIds];
    if (!ids.length) return toast('曲を選択してください');
    state.modalTargetTrackIds = ids;

    const isBulk = ids.length > 1;
    $('addToPlaylistTitle').textContent = isBulk ? `📋 ${ids.length}件をリストに追加` : '📋 リストに追加';

    const wrap = $('modalPlaylistOptions'); wrap.innerHTML = '';
    if (!state.playlists.length) {
      wrap.innerHTML = '<p class="muted">まだリストがありません。下のボタンから作成してください。</p>';
    } else {
      state.playlists.forEach((pl) => {
        const allIn = ids.every((id) => pl.trackIds.includes(id));
        const someIn = !allIn && ids.some((id) => pl.trackIds.includes(id));
        const icon = allIn ? '✅' : (someIn ? '☑️' : '➕');
        const btn = document.createElement('button'); btn.className = 'nav-item';
        btn.innerHTML = `<span>${icon} ${escapeHtml(pl.name)}</span><span class="count">${pl.trackIds.length}</span>`;
        btn.onclick = () => {
          if (isBulk) {
            if (allIn) {
              pl.trackIds = pl.trackIds.filter((x) => !ids.includes(x));
              toast(`「${pl.name}」から ${ids.length}件を外しました`);
            } else {
              pl.trackIds = [...new Set([...pl.trackIds, ...ids])];
              toast(`📁 「${pl.name}」に ${ids.length}件を追加しました`);
            }
          } else {
            const tid = ids[0];
            pl.trackIds = pl.trackIds.includes(tid)
              ? pl.trackIds.filter((x) => x !== tid)
              : [...pl.trackIds, tid];
          }
          saveMeta(); updateCounts(); renderCustomPlaylists(); renderTrackList(); updateQuizSourceOptions(); if (state.selectionMode) updateBulkUI();
          openAddToPlaylistModal(ids);
        };
        wrap.appendChild(btn);
      });
    }
    $('addToPlaylistModal').classList.remove('hidden');
  }

  function switchTab(name) {
    if (state.quiz.active && name !== 'quiz') {
      restoreAfterQuiz();
      $('quizPlayView').classList.add('hidden');
      $('quizResultView').classList.add('hidden');
      $('quizSetupView').classList.remove('hidden');
    }
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
    if (name === 'media') resizeCanvas();
    if (name === 'quiz') updateQuizSourceOptions();
  }

  function renderAll() {
    updateCounts(); renderCustomPlaylists(); renderTrackList();
    updateConvertSelect(); updateStageQuickButtons(); updateQuizSourceOptions();
    if (state.selectionMode) updateBulkUI();
  }

  function buildEqUI() {
    const wrap = $('eqSlidersContainer'); wrap.innerHTML = '';
    EQ_FREQS.forEach((freq, i) => {
      const b = document.createElement('div'); b.className = 'eq-band';
      b.innerHTML = `<span class="eq-db" id="eqDb-${i}">0dB</span><input type="range" id="eqRange-${i}" min="-12" max="12" step="0.5" value="0" /><span class="eq-freq">${freq>=1000?freq/1000+'k':freq}Hz</span>`;
      b.querySelector('input').oninput = (e) => {
        const v = parseFloat(e.target.value); state.eqGains[i] = v;
        $(`eqDb-${i}`).textContent = `${v>0?'+':''}${v}dB`;
        if (eqFilters[i]) eqFilters[i].gain.setTargetAtTime(v, audioCtx.currentTime, 0.02);
      };
      wrap.appendChild(b);
    });
  }

  function applyEqPreset(name) {
    (EQ_PRESETS[name] || EQ_PRESETS.flat).forEach((g, i) => {
      state.eqGains[i] = g; $(`eqRange-${i}`).value = g; $(`eqDb-${i}`).textContent = `${g>0?'+':''}${g}dB`;
      if (eqFilters[i]) eqFilters[i].gain.setTargetAtTime(g, audioCtx.currentTime, 0.02);
    });
    document.querySelectorAll('.eq-preset').forEach((b) => b.classList.toggle('active', b.dataset.preset === name));
    if (name === 'nightcore') { state.speed = 1.25; state.preservesPitch = false; $('speedSlider').value = 1.25; $('speedValue').textContent = '1.25x'; $('preservesPitchCheck').checked = false; applyPlaybackSpeed(); }
    else if (name === 'flat') { state.speed = 1.0; state.preservesPitch = true; $('speedSlider').value = 1.0; $('speedValue').textContent = '1.00x'; $('preservesPitchCheck').checked = true; applyPlaybackSpeed(); }
  }

  function updateABUI() {
    $('abStatus').textContent = (state.loopA !== null && state.loopB !== null) ? `${formatTime(state.loopA)} ⇄ ${formatTime(state.loopB)}` : (state.loopA !== null ? `A: ${formatTime(state.loopA)} → B待機` : 'OFF');
  }

  function setSleepTimer(opt) {
    clearInterval(state.sleepTimerInterval); state.sleepEndTime = null; state.sleepStopAfterTrack = false;
    if (opt === '0') toast('🌙 タイマー解除');
    else if (opt === 'track') { state.sleepStopAfterTrack = true; toast('🌙 この曲の終了で停止'); }
    else {
      const m = parseInt(opt, 10); state.sleepEndTime = Date.now() + m * 60000;
      toast(`🌙 ${m}分後に停止します`);
      state.sleepTimerInterval = setInterval(() => {
        if (state.sleepEndTime - Date.now() <= 0) {
          clearInterval(state.sleepTimerInterval); state.sleepEndTime = null;
          mediaEl.pause(); $('btnPlayPause').textContent = '▶'; syncNativePlaybackState(false);
          toast('🌙 停止しました');
        }
        updateSleepUI();
      }, 1000);
    }
    updateSleepUI(); $('sleepModal').classList.add('hidden');
  }

  function updateSleepUI() {
    const b = $('sleepBadge'), s = $('sleepModalStatus');
    if (state.sleepStopAfterTrack) { b.textContent = '曲終'; b.classList.remove('hidden'); s.textContent = 'この曲の終了後に停止します。'; }
    else if (state.sleepEndTime) { const m = Math.ceil((state.sleepEndTime - Date.now()) / 60000); b.textContent = `${m}m`; b.classList.remove('hidden'); s.textContent = `残り 約${m}分`; }
    else { b.classList.add('hidden'); s.textContent = '設定されていません。'; }
  }

  function bindEvents() {
    $('brandVersionSub').textContent = `v${installedVersion}`;
    $('brandLogoTrigger').onclick = handleLogoTap;

    $('btnImportZip').onclick = () => $('zipInput').click();
    $('btnImportFiles').onclick = () => $('fileInput').click();
    $('zipInput').onchange = (e) => { if (e.target.files.length) handleUnifiedFiles(e.target.files); e.target.value = ''; };
    $('fileInput').onchange = (e) => { if (e.target.files.length) handleUnifiedFiles(e.target.files); e.target.value = ''; };

    let dc = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); dc++; $('dropOverlay').classList.remove('hidden'); });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('dragleave', (e) => { e.preventDefault(); if (--dc <= 0) { dc = 0; $('dropOverlay').classList.add('hidden'); } });
    window.addEventListener('drop', (e) => { e.preventDefault(); dc = 0; $('dropOverlay').classList.add('hidden'); if (e.dataTransfer.files.length) handleUnifiedFiles(e.dataTransfer.files); });

    $('btnMenuToggle').onclick = () => $('sidebar').classList.toggle('open');
    document.querySelectorAll('.sidebar .nav-item[data-list]').forEach((b) => { b.onclick = () => selectList(b.dataset.list); });
    document.querySelectorAll('.tab-btn').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
    $('btnNewPlaylist').onclick = () => createNamedPlaylist();
    $('btnModalCreatePlaylist').onclick = () => {
      const pl = createNamedPlaylist();
      if (pl && state.modalTargetTrackIds.length) {
        pl.trackIds = [...new Set([...pl.trackIds, ...state.modalTargetTrackIds])];
        saveMeta(); updateCounts(); renderCustomPlaylists(); renderTrackList(); updateQuizSourceOptions(); if (state.selectionMode) updateBulkUI();
        toast(`📁 「${pl.name}」を作成して ${state.modalTargetTrackIds.length}件を追加しました`);
        openAddToPlaylistModal(state.modalTargetTrackIds);
      }
    };

    // 複数選択＆一括操作イベント
    $('btnToggleSelectMode').onclick = () => setSelectionMode(!state.selectionMode);
    $('btnBulkDone').onclick = () => setSelectionMode(false);
    $('btnBulkSelectAll').onclick = () => bulkSelectAllVisible();
    $('btnBulkSelectRange').onclick = () => bulkSelectRangeVisible();
    $('btnBulkInvert').onclick = () => bulkInvertVisible();
    $('btnBulkClear').onclick = () => { state.selectedIds.clear(); updateBulkUI(); renderTrackList(); };
    $('btnBulkAddPlaylist').onclick = () => openAddToPlaylistModal(getSelectedValidIds());
    $('btnBulkFav').onclick = () => bulkToggleFavorites();
    $('btnBulkLater').onclick = () => bulkToggleLater();
    $('btnBulkRemoveFromPl').onclick = () => bulkRemoveFromCurrentPlaylist();
    $('btnBulkDelete').onclick = () => bulkDeleteTracks();
    $('btnBulkExportZip').onclick = () => {
      const ids = new Set(getSelectedValidIds());
      const targets = state.tracks.filter((t) => ids.has(t.id));
      if (!targets.length) return toast('ZIP保存する曲を選択してください');
      exportTracksAsZip(targets, `singing-time-selected-${targets.length}.zip`);
    };

    // イントロドン
    $('btnQuizStart').onclick = () => startIntroQuiz();
    $('btnQuizBuzzer').onclick = () => handleQuizBuzzer();
    $('btnQuizReplay').onclick = () => { const q = state.quiz; if (q.active && q.currentTrack) playQuizAudioClip(q.clipStart, q.listenFull ? null : q.clipEnd); };
    $('btnQuizExtend').onclick = () => { const q = state.quiz; if (!q.active || !q.currentTrack) return; playQuizAudioClip(q.clipStart, (q.clipEnd || (q.clipStart + 3)) + 2); toast('⏩ 再生時間を +2秒 延長しました'); };
    $('btnQuizGiveUp').onclick = () => {
      if (!state.quiz.active || state.quiz.revealed) return;
      if (state.quiz.mode === 'choice4' || state.quiz.mode === 'buzzer') {
        $('quizChoicesWrap').classList.remove('hidden');
        $('quizChoicesWrap').querySelectorAll('.quiz-choice-btn').forEach((b) => { b.disabled = true; if (b.dataset.trackId === state.quiz.currentTrack.id) b.classList.add('correct'); });
      }
      revealQuizAnswer(false, true);
    };
    $('btnQuizShowSelfAnswer').onclick = () => {
      const q = state.quiz; if (!q.active || q.revealed) return;
      clearInterval(q.timerInterval); q.elapsedSec = (performance.now() - q.questionStartMs) / 1000;
      $('quizTimerVal').textContent = `${q.elapsedSec.toFixed(2)}s`; mediaEl.pause();
      $('quizStatusIcon').classList.remove('playing'); $('quizStatusText').textContent = `答え：${q.currentTrack.name}`;
      $('btnQuizShowSelfAnswer').classList.add('hidden'); $('quizSelfJudgeRow').classList.remove('hidden');
    };
    $('btnQuizSelfCorrect').onclick = () => revealQuizAnswer(true);
    $('btnQuizSelfWrong').onclick = () => revealQuizAnswer(false);
    $('btnQuizListenFull').onclick = () => { const q = state.quiz; if (!q.currentTrack) return; q.listenFull = true; playQuizAudioClip(q.clipStart, null); };
    $('btnQuizNext').onclick = () => { state.quiz.index++; loadQuizQuestion(); };
    $('btnQuizQuit').onclick = () => {
      if (state.quiz.records.length > 0) finishIntroQuiz();
      else { restoreAfterQuiz(); $('quizPlayView').classList.add('hidden'); $('quizSetupView').classList.remove('hidden'); }
    };
    $('btnQuizRetry').onclick = () => startIntroQuiz();
    $('btnQuizBackSetup').onclick = () => { $('quizResultView').classList.add('hidden'); $('quizSetupView').classList.remove('hidden'); updateQuizSourceOptions(); };

    // プレーヤー
    $('btnPlayPause').onclick = () => togglePlay();
    $('btnNext').onclick = () => playNext(false);
    $('btnPrev').onclick = () => playPrev();
    $('btnShuffle').onclick = () => { state.shuffle = !state.shuffle; $('btnShuffle').classList.toggle('active', state.shuffle); };
    $('btnRepeat').onclick = () => {
      const o = ['off', 'all', 'one']; state.repeat = o[(o.indexOf(state.repeat) + 1) % 3];
      $('btnRepeat').textContent = state.repeat === 'one' ? '🔂' : '🔁';
      $('btnRepeat').classList.toggle('active', state.repeat !== 'off');
    };
    $('volumeSlider').oninput = (e) => { mediaEl.volume = parseFloat(e.target.value); mediaEl.muted = false; };
    $('btnMute').onclick = () => { mediaEl.muted = !mediaEl.muted; $('btnMute').textContent = mediaEl.muted ? '🔇' : '🔊'; };

    mediaEl.onplay = () => { $('btnPlayPause').textContent = '⏸'; syncNativePlaybackState(true); };
    mediaEl.onpause = () => { $('btnPlayPause').textContent = '▶'; syncNativePlaybackState(false); };
    mediaEl.ontimeupdate = () => {
      if (!isFinite(mediaEl.duration)) return;
      if (state.quiz.active) {
        if (!state.quiz.listenFull && state.quiz.clipEnd !== null && mediaEl.currentTime >= state.quiz.clipEnd) {
          mediaEl.pause(); $('quizStatusIcon').classList.remove('playing');
        }
        return;
      }
      $('currentTime').textContent = formatTime(mediaEl.currentTime);
      $('totalTime').textContent = formatTime(mediaEl.duration);
      $('seekBar').value = (mediaEl.currentTime / mediaEl.duration) * 100;
      if (state.loopA !== null && state.loopB !== null && mediaEl.currentTime >= state.loopB) {
        mediaEl.currentTime = state.loopA;
        syncNativePlaybackState();
      }
      syncLyricsHighlight(mediaEl.currentTime);
      syncWidgetProgressThrottled(false);
    };
    mediaEl.onloadedmetadata = () => {
      if (!state.quiz.active && state.currentTrackId) syncNativePlaybackState();
    };
    mediaEl.onseeked = () => {
      if (!state.quiz.active && state.currentTrackId) syncNativePlaybackState();
    };
    mediaEl.onended = () => {
      if (state.quiz.active) { $('quizStatusIcon').classList.remove('playing'); return; }
      playNext(true);
    };
    $('seekBar').oninput = (e) => { if (!state.quiz.active && isFinite(mediaEl.duration)) mediaEl.currentTime = (parseFloat(e.target.value) / 100) * mediaEl.duration; };

    $('btnVisMode').onclick = () => { state.visMode = (state.visMode + 1) % 3; $('btnVisMode').textContent = `📊 表示: ${['バー','サークル','波形'][state.visMode]}`; };
    $('btnKeepScreen').onclick = () => {
      state.keepScreenOn = !state.keepScreenOn;
      $('btnKeepScreen').textContent = `💡 画面常時点灯: ${state.keepScreenOn ? 'ON' : 'OFF'}`;
      $('btnKeepScreen').classList.toggle('active', state.keepScreenOn);
      if (nativeBridge && nativeBridge.setKeepScreenOn) nativeBridge.setKeepScreenOn(state.keepScreenOn);
    };
    $('btnFullscreen').onclick = () => { if (mediaEl.requestFullscreen) mediaEl.requestFullscreen(); };
    $('btnQuickExtractAudio').onclick = () => { if (!state.currentTrackId) return; updateConvertSelect(state.currentTrackId); $('convertFormat').value = 'mp3_192'; switchTab('convert'); };
    $('btnStageFav').onclick = () => { if (state.currentTrackId) toggleFavorite(state.currentTrackId); };
    $('btnStageLater').onclick = () => { if (state.currentTrackId) toggleLater(state.currentTrackId); };

    $('vocalCancelSlider').oninput = (e) => { state.vocalCancel = parseInt(e.target.value,10)/100; $('vocalCancelVal').textContent = `${e.target.value}%`; applyVocalCancel(); };
    $('bassPreserveCheck').onchange = (e) => { state.bassPreserve = e.target.checked; applyVocalCancel(); };
    const updKey = () => { const s = state.pitchSemitones; $('keyValue').textContent = s===0?'原曲キー (0)':`${s>0?'+':''}${s} 半音`; applyPitch(); };
    $('btnKeyDown').onclick = () => { state.pitchSemitones = Math.max(-6, state.pitchSemitones - 1); updKey(); };
    $('btnKeyUp').onclick = () => { state.pitchSemitones = Math.min(6, state.pitchSemitones + 1); updKey(); };
    $('btnKeyReset').onclick = () => { state.pitchSemitones = 0; updKey(); };
    $('speedSlider').oninput = (e) => { state.speed = parseFloat(e.target.value); $('speedValue').textContent = `${state.speed.toFixed(2)}x`; applyPlaybackSpeed(); };
    $('preservesPitchCheck').onchange = (e) => { state.preservesPitch = e.target.checked; applyPlaybackSpeed(); };
    $('btnLoopA').onclick = () => { state.loopA = mediaEl.currentTime; if (state.loopB !== null && state.loopB <= state.loopA) state.loopB = null; updateABUI(); };
    $('btnLoopB').onclick = () => { if (state.loopA === null) state.loopA = 0; state.loopB = Math.max(state.loopA + 0.5, mediaEl.currentTime); updateABUI(); };
    $('btnLoopClear').onclick = () => { state.loopA = null; state.loopB = null; updateABUI(); };

    $('btnMicToggle').onclick = () => toggleMic();
    $('micVolSlider').oninput = (e) => { $('micVolVal').textContent = `${e.target.value}%`; if (micGainNode) micGainNode.gain.setTargetAtTime(parseInt(e.target.value,10)/100, audioCtx.currentTime, 0.02); };
    $('reverbSlider').oninput = (e) => { $('reverbVal').textContent = `${e.target.value}%`; if (micReverbSend) micReverbSend.gain.setTargetAtTime(parseInt(e.target.value,10)/100, audioCtx.currentTime, 0.02); };

    $('btnImportLyrics').onclick = () => $('lyricsInput').click();
    $('lyricsInput').onchange = async (e) => {
      const f = e.target.files[0]; if (!f || !state.currentTrackId) return;
      state.lyricsMap[state.currentTrackId] = await f.text(); saveMeta(); renderLyricsForCurrent(); renderTrackList();
      toast(`📜 歌詞「${f.name}」を読み込みました`); e.target.value = '';
    };
    $('btnEditLyrics').onclick = () => {
      if (!state.currentTrackId) return toast('曲を選択してください');
      $('lyricsTextarea').value = state.lyricsMap[state.currentTrackId] || '';
      $('lyricsDisplay').classList.add('hidden'); $('lyricsEditorWrap').classList.remove('hidden');
    };
    $('btnInsertTimestamp').onclick = () => {
      const t = mediaEl.currentTime || 0, tag = `[${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(2).padStart(5,'0')}]`;
      const ta = $('lyricsTextarea'), pos = ta.selectionStart;
      ta.value = ta.value.slice(0, pos) + tag + ta.value.slice(pos); ta.focus();
    };
    $('btnSaveLyrics').onclick = () => { state.lyricsMap[state.currentTrackId] = $('lyricsTextarea').value; saveMeta(); $('lyricsEditorWrap').classList.add('hidden'); $('lyricsDisplay').classList.remove('hidden'); renderLyricsForCurrent(); renderTrackList(); };
    $('btnCancelLyrics').onclick = () => { $('lyricsEditorWrap').classList.add('hidden'); $('lyricsDisplay').classList.remove('hidden'); };

    document.querySelectorAll('.eq-preset').forEach((b) => { b.onclick = () => applyEqPreset(b.dataset.preset); });
    $('btnResetEq').onclick = () => applyEqPreset('flat');
    $('masterReverbSlider').oninput = (e) => { state.masterReverb = parseInt(e.target.value,10)/100; $('masterReverbVal').textContent = `${e.target.value}%`; applyMasterReverb(); };
    $('convertTrackSelect').onchange = () => { const t = state.tracks.find((x) => x.id === $('convertTrackSelect').value); if (t) $('convertFileName').value = t.name; };
    $('btnConvertDownload').onclick = () => runConversion('download');
    $('btnConvertShare').onclick = () => runConversion('share');
    $('btnExtractToLibrary').onclick = () => runConversion('library');
    $('btnExportZip').onclick = () => exportTracksAsZip(getVisibleTracks(), 'singing-time-list.zip');
    $('searchInput').oninput = () => { renderTrackList(); if (state.selectionMode) updateBulkUI(); };
    $('sortSelect').onchange = () => { renderTrackList(); if (state.selectionMode) updateBulkUI(); };

    $('btnSleepTimer').onclick = () => $('sleepModal').classList.remove('hidden');
    document.querySelectorAll('.sleep-opt').forEach((b) => { b.onclick = () => setSleepTimer(b.dataset.min); });

    $('btnStorageModal').onclick = () => {
      const mb = (state.tracks.reduce((a, t) => a + (t.blob ? t.blob.size : 0), 0) / 1048576).toFixed(1);
      $('settingsAppVer').textContent = `v${installedVersion} (Build ${installedBuildCode})`;
      $('settingsEnv').textContent = nativeBridge ? 'Android Native (BG再生・ウィジェット・共有受信対応)' : 'Web Browser';
      $('storageUsageText').textContent = `保存データ合計: ${mb} MB (${state.tracks.length}曲)`;
      $('storageModal').classList.remove('hidden');
    };
    $('btnCheckUpdateManual').onclick = () => checkGithubUpdate(true);
    $('autoSaveDbCheck').onchange = (e) => { state.autoSaveDb = e.target.checked; saveMeta(); };
    $('autoPlaylistFromFolderCheck').onchange = (e) => { state.autoPlaylistFromFolder = e.target.checked; saveMeta(); };
    if ($('askPlaylistOnMultiImportCheck')) $('askPlaylistOnMultiImportCheck').onchange = (e) => { state.askPlaylistOnMultiImport = e.target.checked; saveMeta(); };
    $('btnClearDb').onclick = async () => {
      if (!confirm('保存されている曲データを全削除しますか？')) return;
      await clearAllDB(); state.tracks.forEach((t) => URL.revokeObjectURL(t.url));
      state.tracks = []; state.currentTrackId = null; state.selectedIds.clear(); mediaEl.pause();
      if (nativeBridge && nativeBridge.stopBackgroundService) nativeBridge.stopBackgroundService();
      renderAll(); $('storageModal').classList.add('hidden');
    };

    $('btnCloseAnnouncement').onclick = () => $('announcementBar').classList.add('hidden');
    $('btnOpenUpdateModal').onclick = () => openUpdateModal();
    $('btnDownloadApkNow').onclick = () => {
      if (!state.latestRelease || !state.latestRelease.downloadUrl) return;
      if (nativeBridge && nativeBridge.openExternalUrl) nativeBridge.openExternalUrl(state.latestRelease.downloadUrl);
      else window.open(state.latestRelease.downloadUrl, '_blank');
    };

    $('btnMaintCheck').onclick = () => fetchRemoteConfig();
    $('btnMaintAdmin').onclick = () => { $('adminPassInput').value = ''; $('adminAuthModal').classList.remove('hidden'); };

    $('btnAdminLogin').onclick = () => {
      if ($('adminPassInput').value === state.adminPasscode) {
        $('adminAuthModal').classList.add('hidden');
        state.adminBypassMaint = true;
        $('maintenanceOverlay').classList.add('hidden');
        openAdminPanel();
      } else {
        toast('❌ パスコードが違います');
      }
    };
    $('btnAdmPushRemote').onclick = () => pushRemoteConfigToGithub();
    $('btnAdmCopyJson').onclick = async () => {
      const txt = JSON.stringify(buildAdminRemoteConfigObj(), null, 2);
      try { await navigator.clipboard.writeText(txt); toast('📋 remote-config.json をコピーしました'); }
      catch { prompt('以下をコピーしてください', txt); }
    };
    $('btnAdmTestApply').onclick = () => { state.remoteConfig = buildAdminRemoteConfigObj(); state.adminBypassMaint = false; applyRemoteConfig(); toast('👁️ ローカルへ仮適用しました'); };
    $('btnAdmChangePass').onclick = () => {
      const np = $('admNewPass').value.trim();
      if (np.length < 4) return toast('4文字以上で入力してください');
      state.adminPasscode = np; saveMeta(); $('admNewPass').value = ''; toast('🔑 パスコードを変更しました');
    };
    $('btnAdmForceCheckUpdate').onclick = () => checkGithubUpdate(true);
    $('btnAdmReloadApp').onclick = () => location.reload();

    document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => $(b.dataset.close).classList.add('hidden'); });
  }

  async function boot() {
    loadMeta(); buildEqUI(); bindEvents(); resizeCanvas(); renderVisualLoop(); updateQuizSourceOptions();
    try {
      await openDB();
      const saved = await loadTracksFromDB();
      if (saved.length) {
        state.tracks = saved.map((t) => ({ ...t, url: URL.createObjectURL(t.blob) }));
        renderAll(); toast(`💾 保存済みの ${saved.length} 曲を復元しました`);
      }
    } catch {}

    if (nativeBridge && nativeBridge.notifyWebReady) {
      nativeBridge.notifyWebReady();
      await pullIncomingNativeFiles();
    }

    await fetchRemoteConfig();
    await checkGithubUpdate(false);
  }

  // === DEVICE_SCANNER_START ===
  const devScan = {
    items: [],
    selectedUris: new Set(),
    typeFilter: 'all',
    importing: false
  };

  function isAlreadyInLibrary(item) {
    const fnLower = String(item.fileName || '').toLowerCase();
    return state.tracks.some((t) => {
      if (t.deviceUri && t.deviceUri === item.uri) return true;
      if (String(t.fileName || '').toLowerCase() === fnLower) {
        if (!t.blob || !item.size) return true;
        return Math.abs(t.blob.size - item.size) < 1024;
      }
      return false;
    });
  }

  function getFilteredDeviceItems() {
    const hideShort = $('devHideShortCheck') ? $('devHideShortCheck').checked : true;
    const folder = $('devFolderSelect') ? $('devFolderSelect').value : '__all__';
    const q = $('devSearchInput') ? $('devSearchInput').value.trim().toLowerCase() : '';

    return devScan.items.filter((it) => {
      if (devScan.typeFilter === 'audio' && it.isVideo) return false;
      if (devScan.typeFilter === 'video' && !it.isVideo) return false;
      if (hideShort && it.durationMs > 0 && it.durationMs < 5000) return false;
      if (folder !== '__all__' && it.folder !== folder) return false;
      if (q) {
        const hay = `${it.title} ${it.fileName} ${it.artist} ${it.folder}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function populateDeviceFolders() {
    const sel = $('devFolderSelect');
    if (!sel) return;
    const prev = sel.value || '__all__';
    const counts = new Map();
    devScan.items.forEach((it) => {
      const f = it.folder || '端末フォルダ';
      counts.set(f, (counts.get(f) || 0) + 1);
    });
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    sel.innerHTML = `<option value="__all__">📁 すべてのフォルダ (${devScan.items.length})</option>`;
    sorted.forEach(([fname, cnt]) => {
      const o = document.createElement('option');
      o.value = fname;
      o.textContent = `📁 ${fname} (${cnt})`;
      sel.appendChild(o);
    });
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }

  function updateDeviceSelectionUI() {
    const count = devScan.selectedUris.size;
    if ($('devSelectedInfo')) $('devSelectedInfo').textContent = `${count}件選択`;
    if ($('btnDevImportSelected')) {
      $('btnDevImportSelected').textContent = count > 0
        ? `⬇️ 選択した ${count}件 を読み込む`
        : '⬇️ 選択した曲を読み込む';
    }
  }

  function renderDeviceScanList() {
    const list = getFilteredDeviceItems();
    if ($('devFoundCount')) $('devFoundCount').textContent = `${list.length}件表示`;
    const box = $('devListContainer');
    if (!box) return;
    box.innerHTML = '';

    if (!list.length) {
      box.innerHTML = '<div class="empty-state"><p>条件に一致する音楽・動画ファイルが見つかりませんでした。</p></div>';
      updateDeviceSelectionUI();
      return;
    }

    const frag = document.createDocumentFragment();
    list.forEach((item) => {
      const isSel = devScan.selectedUris.has(item.uri);
      const imported = isAlreadyInLibrary(item);
      const ext = getExt(item.fileName) || (item.isVideo ? 'mp4' : 'mp3');
      const mb = (item.size / 1048576).toFixed(1);

      const row = document.createElement('div');
      row.className = `dev-row ${isSel ? 'selected' : ''} ${imported ? 'imported' : ''}`;
      row.innerHTML = `
        <div class="dev-check">${isSel ? '✓' : ''}</div>
        <div class="dev-main">
          <div class="dev-title">${item.isVideo ? '🎬' : '🎵'} ${escapeHtml(item.fileName)}</div>
          <div class="dev-meta">
            <span class="type-tag ${item.isVideo ? 'video' : ''}">${ext.toUpperCase()}</span>
            ${imported ? '<span class="dev-badge-done">読込済</span>' : ''}
            <span>📁 ${escapeHtml(item.folder || '端末')}</span>
            <span>${formatTime((item.durationMs || 0) / 1000)}</span>
            <span>${mb}MB</span>
          </div>
        </div>
        <div class="muted">${item.artist ? escapeHtml(item.artist) : ''}</div>
      `;
      row.onclick = () => {
        if (devScan.importing) return;
        if (devScan.selectedUris.has(item.uri)) devScan.selectedUris.delete(item.uri);
        else devScan.selectedUris.add(item.uri);
        row.classList.toggle('selected', devScan.selectedUris.has(item.uri));
        row.querySelector('.dev-check').textContent = devScan.selectedUris.has(item.uri) ? '✓' : '';
        updateDeviceSelectionUI();
      };
      frag.appendChild(row);
    });
    box.appendChild(frag);
    updateDeviceSelectionUI();
  }

  async function runDeviceMediaScan() {
    if (!nativeBridge || !nativeBridge.scanDeviceMediaJson) {
      toast('端末スキャンはAndroidアプリ版で利用できます（Web版は「🎵 曲・動画」から選択してください）');
      return;
    }

    const hasPerm = nativeBridge.hasDeviceMediaPermission && nativeBridge.hasDeviceMediaPermission();
    if (!hasPerm) {
      $('devicePermBox').classList.remove('hidden');
      $('deviceBrowserWrap').classList.add('hidden');
      return;
    }

    $('devicePermBox').classList.add('hidden');
    $('deviceBrowserWrap').classList.remove('hidden');
    $('devListContainer').innerHTML = '<div class="empty-state"><p>🔍 端末内の音楽・動画をスキャン中...</p></div>';

    await new Promise((r) => setTimeout(r, 30));
    try {
      const raw = nativeBridge.scanDeviceMediaJson();
      const parsed = JSON.parse(raw || '{}');
      if (parsed.error === 'NO_PERMISSION') {
        $('devicePermBox').classList.remove('hidden');
        $('deviceBrowserWrap').classList.add('hidden');
        return;
      }
      if (parsed.error) throw new Error(parsed.error);

      devScan.items = Array.isArray(parsed.items) ? parsed.items : [];
      devScan.selectedUris.clear();
      populateDeviceFolders();
      renderDeviceScanList();
      toast(`📱 端末内から ${devScan.items.length} 件のメディアを検出しました`);
    } catch (e) {
      console.error(e);
      $('devListContainer').innerHTML = '<div class="empty-state"><p>❌ スキャンに失敗しました。権限を確認してください。</p></div>';
    }
  }

  function decodeB64Local(b64) {
    if (typeof base64ToUint8Array === 'function') return base64ToUint8Array(b64);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function importSelectedDeviceItems() {
    if (devScan.importing) return;
    const targets = devScan.items.filter((it) => devScan.selectedUris.has(it.uri));
    if (!targets.length) return toast('読み込む曲・動画を選択してください');

    devScan.importing = true;
    $('btnDevImportSelected').disabled = true;
    $('devProgressWrap').classList.remove('hidden');

    let addedCount = 0;
    const importedTracks = [];

    try {
      for (let i = 0; i < targets.length; i++) {
        const item = targets[i];
        const basePct = Math.round((i / targets.length) * 100);
        $('devProgressBar').style.width = `${basePct}%`;
        $('devProgressText').textContent = `読み込み中 (${i + 1} / ${targets.length}): ${item.fileName}`;

        const chunks = [];
        const chunkSize = 512 * 1024;
        let offset = 0;
        const totalSize = Math.max(1, item.size || 0);

        while (offset < totalSize) {
          const b64 = nativeBridge.readContentUriChunk(item.uri, offset, chunkSize);
          if (!b64) break;
          const bytes = decodeB64Local(b64);
          chunks.push(bytes);
          offset += bytes.length;
          const innerPct = Math.round(((i + Math.min(1, offset / totalSize)) / targets.length) * 100);
          $('devProgressBar').style.width = `${innerPct}%`;
          await new Promise((r) => setTimeout(r, 0));
        }

        if (!chunks.length) continue;

        const info = classifyMediaFile(item.fileName, item.mime);
        const isVideo = info.kind === 'video' || Boolean(item.isVideo);
        const ext = info.ext || (isVideo ? 'mp4' : 'mp3');
        const mime = info.mime || item.mime || (isVideo ? 'video/mp4' : 'audio/mpeg');
        const blob = new Blob(chunks, { type: mime });
        const displayFileName = getExt(item.fileName) ? item.fileName : `${item.fileName}.${ext}`;

        const track = await registerTrack(blob, displayFileName, ext, isVideo, `📱 ${item.folder || '端末'}`);
        track.deviceUri = item.uri;
        track.deviceFolder = item.folder || '';
        importedTracks.push(track);
        addedCount++;
      }

      $('devProgressBar').style.width = '100%';
      $('devProgressText').textContent = `完了: ${addedCount}件を読み込みました`;

      if (addedCount > 0) {
        saveMeta();
        renderAll();
        devScan.selectedUris.clear();
        renderDeviceScanList();
        toast(`✅ 端末から ${addedCount} 件を直接読み込みました！`);
        $('deviceScanModal').classList.add('hidden');
        if (!state.quiz.active && importedTracks.length > 0 && (!state.currentTrackId || importedTracks.length === 1)) {
          switchTab('media');
          playTrack(importedTracks[0].id);
        }
        if (state.askPlaylistOnMultiImport && importedTracks.length >= 2) {
          openImportPlaylistPrompt(importedTracks, { fromDevice: true });
        }
      } else {
        toast('⚠️ ファイルを読み込めませんでした');
      }
    } catch (err) {
      console.error(err);
      toast(`❌ 読み込みエラー: ${err.message || err}`);
    } finally {
      devScan.importing = false;
      $('btnDevImportSelected').disabled = false;
      setTimeout(() => {
        if ($('devProgressWrap')) $('devProgressWrap').classList.add('hidden');
      }, 1200);
    }
  }

  window.__onDeviceMediaPermission = (granted) => {
    if (granted) {
      toast('🔓 アクセスが許可されました！スキャンします');
      runDeviceMediaScan();
    } else {
      toast('⚠️ アクセスが拒否されました。Androidの設定から権限を許可してください');
    }
  };

  function initDeviceScanner() {
    if ($('btnDeviceScan')) {
      $('btnDeviceScan').onclick = () => {
        if (!nativeBridge || !nativeBridge.scanDeviceMediaJson) {
          toast('Androidアプリ版で使える機能です。「🎵 曲・動画」からファイルを選択してください');
          $('fileInput').click();
          return;
        }
        $('deviceScanModal').classList.remove('hidden');
        runDeviceMediaScan();
      };
    }
    if ($('btnDeviceReqPerm')) {
      $('btnDeviceReqPerm').onclick = () => {
        if (nativeBridge && nativeBridge.requestDeviceMediaPermission) {
          nativeBridge.requestDeviceMediaPermission();
        }
      };
    }
    if ($('btnDeviceRescan')) {
      $('btnDeviceRescan').onclick = () => runDeviceMediaScan();
    }
    document.querySelectorAll('.dev-type-chip').forEach((btn) => {
      btn.onclick = () => {
        devScan.typeFilter = btn.dataset.devtype;
        document.querySelectorAll('.dev-type-chip').forEach((b) => b.classList.toggle('active', b === btn));
        renderDeviceScanList();
      };
    });
    if ($('devHideShortCheck')) $('devHideShortCheck').onchange = () => renderDeviceScanList();
    if ($('devFolderSelect')) $('devFolderSelect').onchange = () => renderDeviceScanList();
    if ($('devSearchInput')) $('devSearchInput').oninput = () => renderDeviceScanList();

    if ($('btnDevSelectVisible')) {
      $('btnDevSelectVisible').onclick = () => {
        const list = getFilteredDeviceItems();
        const allSel = list.length > 0 && list.every((it) => devScan.selectedUris.has(it.uri));
        if (allSel) list.forEach((it) => devScan.selectedUris.delete(it.uri));
        else list.forEach((it) => devScan.selectedUris.add(it.uri));
        renderDeviceScanList();
      };
    }
    if ($('btnDevSelectUnread')) {
      $('btnDevSelectUnread').onclick = () => {
        const list = getFilteredDeviceItems();
        list.forEach((it) => {
          if (!isAlreadyInLibrary(it)) devScan.selectedUris.add(it.uri);
        });
        renderDeviceScanList();
      };
    }
    if ($('btnDevClearSel')) {
      $('btnDevClearSel').onclick = () => {
        devScan.selectedUris.clear();
        renderDeviceScanList();
      };
    }
    if ($('btnDevImportSelected')) {
      $('btnDevImportSelected').onclick = () => importSelectedDeviceItems();
    }
  }
  initDeviceScanner();
  // === DEVICE_SCANNER_END ===

  // === IMPORT_PLAYLIST_PROMPT_START ===
  const importPlState = {
    tracks: [],
    trackIds: [],
    fromDevice: false,
    assignedAny: false
  };

  function renderImportPlaylistModal() {
    const ids = importPlState.trackIds;
    if (!ids.length) return;

    const audioCnt = importPlState.tracks.filter((t) => !t.isVideo).length;
    const videoCnt = importPlState.tracks.filter((t) => t.isVideo).length;
    const detail = [audioCnt ? `音声${audioCnt}件` : '', videoCnt ? `動画${videoCnt}件` : ''].filter(Boolean).join('・');
    if ($('importPlSummary')) {
      $('importPlSummary').textContent = `${ids.length}件（${detail}）を追加しました。リストに振り分けますか？`;
    }

    // お気に入り / 後で聴くボタンの現在状態
    const allFav = ids.every((id) => state.favorites.includes(id));
    const allLater = ids.every((id) => state.later.includes(id));
    if ($('btnImportPlFav')) {
      $('btnImportPlFav').textContent = allFav ? '❤️ お気に入り登録済' : '🤍 お気に入りに追加';
      $('btnImportPlFav').classList.toggle('active-toggle', allFav);
    }
    if ($('btnImportPlLater')) {
      $('btnImportPlLater').textContent = allLater ? '⏰ 後で聴く登録済' : '⏰ 後で聴くに追加';
      $('btnImportPlLater').classList.toggle('active-toggle', allLater);
    }

    // 端末スキャン経由でフォルダ名がある曲が含まれる場合のみ自動振り分けボタン表示
    const hasDeviceFolders = importPlState.fromDevice && importPlState.tracks.some((t) => t.deviceFolder);
    if ($('btnImportPlByDeviceFolder')) {
      $('btnImportPlByDeviceFolder').classList.toggle('hidden', !hasDeviceFolders);
    }

    // 既存の名前付きリスト一覧
    const wrap = $('importPlExistingList');
    if (!wrap) return;
    wrap.innerHTML = '';

    if (!state.playlists.length) {
      wrap.innerHTML = '<p class="muted">まだ名前付きリストがありません。上の入力欄から新しく作成できます。</p>';
    } else {
      state.playlists.forEach((pl) => {
        const allIn = ids.every((id) => pl.trackIds.includes(id));
        const someIn = !allIn && ids.some((id) => pl.trackIds.includes(id));
        const icon = allIn ? '✅' : (someIn ? '☑️' : '➕');

        const btn = document.createElement('button');
        btn.className = `nav-item ${allIn ? 'active' : ''}`;
        btn.innerHTML = `<span>${icon} ${escapeHtml(pl.name)}</span><span class="count">${pl.trackIds.length}</span>`;
        btn.onclick = () => {
          if (allIn) {
            pl.trackIds = pl.trackIds.filter((x) => !ids.includes(x));
            toast(`「${pl.name}」から ${ids.length}件を外しました`);
          } else {
            pl.trackIds = [...new Set([...pl.trackIds, ...ids])];
            importPlState.assignedAny = true;
            toast(`📁 「${pl.name}」に ${ids.length}件を追加しました`);
          }
          saveMeta();
          renderAll();
          renderImportPlaylistModal();
        };
        wrap.appendChild(btn);
      });
    }

    if ($('btnImportPlSkip')) {
      $('btnImportPlSkip').textContent = importPlState.assignedAny ? '閉じる' : '入れずに閉じる';
    }
  }

  function openImportPlaylistPrompt(tracks, opts = {}) {
    if (!tracks || !tracks.length || !$('importPlaylistModal')) return;
    importPlState.tracks = tracks;
    importPlState.trackIds = tracks.map((t) => t.id);
    importPlState.fromDevice = Boolean(opts.fromDevice);
    importPlState.assignedAny = false;
    if ($('importPlNewName')) $('importPlNewName').value = '';
    renderImportPlaylistModal();
    $('importPlaylistModal').classList.remove('hidden');
  }

  function initImportPlaylistPrompt() {
    if ($('btnImportPlFav')) {
      $('btnImportPlFav').onclick = () => {
        const ids = importPlState.trackIds;
        if (!ids.length) return;
        const allFav = ids.every((id) => state.favorites.includes(id));
        if (allFav) {
          state.favorites = state.favorites.filter((id) => !ids.includes(id));
          toast(`🤍 ${ids.length}件をお気に入りから外しました`);
        } else {
          state.favorites = [...new Set([...state.favorites, ...ids])];
          importPlState.assignedAny = true;
          toast(`❤️ ${ids.length}件をお気に入りに追加しました`);
        }
        saveMeta(); renderAll(); renderImportPlaylistModal();
      };
    }

    if ($('btnImportPlLater')) {
      $('btnImportPlLater').onclick = () => {
        const ids = importPlState.trackIds;
        if (!ids.length) return;
        const allLater = ids.every((id) => state.later.includes(id));
        if (allLater) {
          state.later = state.later.filter((id) => !ids.includes(id));
          toast(`⏰ ${ids.length}件を「後で聴く」から外しました`);
        } else {
          state.later = [...new Set([...state.later, ...ids])];
          importPlState.assignedAny = true;
          toast(`⏰ ${ids.length}件を「後で聴く」に追加しました`);
        }
        saveMeta(); renderAll(); renderImportPlaylistModal();
      };
    }

    if ($('btnImportPlByDeviceFolder')) {
      $('btnImportPlByDeviceFolder').onclick = () => {
        const created = new Set();
        const touched = new Set();
        importPlState.tracks.forEach((t) => {
          if (!t.deviceFolder) return;
          const res = addTrackToFolderPlaylist(t.deviceFolder, t.id);
          touched.add(t.deviceFolder);
          if (res.created) created.add(t.deviceFolder);
        });
        if (touched.size > 0) {
          importPlState.assignedAny = true;
          saveMeta(); renderAll(); renderImportPlaylistModal();
          toast(created.size > 0
            ? `📁 端末フォルダ名で ${created.size}件 のリストを自動作成して振り分けました`
            : `📁 既存の ${touched.size}件 のリストへ振り分けました`);
        }
      };
    }

    const createAndAdd = () => {
      const input = $('importPlNewName');
      const name = input ? input.value.trim() : '';
      if (!name) return toast('新しいリスト名を入力してください');
      const ids = importPlState.trackIds;
      if (!ids.length) return;

      let pl = state.playlists.find((p) => p.name === name);
      if (pl) {
        pl.trackIds = [...new Set([...pl.trackIds, ...ids])];
        toast(`📁 既存リスト「${pl.name}」に ${ids.length}件を追加しました`);
      } else {
        pl = { id: genId('pl'), name, trackIds: [...ids] };
        state.playlists.push(pl);
        toast(`📁 新リスト「${pl.name}」を作成して ${ids.length}件を追加しました`);
      }
      importPlState.assignedAny = true;
      input.value = '';
      saveMeta(); renderAll(); renderImportPlaylistModal();
    };

    if ($('btnImportPlCreateAndAdd')) $('btnImportPlCreateAndAdd').onclick = createAndAdd;
    if ($('importPlNewName')) {
      $('importPlNewName').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); createAndAdd(); }
      });
    }
  }
  initImportPlaylistPrompt();
  // === IMPORT_PLAYLIST_PROMPT_END ===

  boot();
})();
