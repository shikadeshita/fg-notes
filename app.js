'use strict';
(() => {
  // ---------- 基本ユーティリティ ----------
  const KEY = 'fgnotes.v1';
  const UI_KEY = 'fgnotes.ui';
  // メモの種類（この順にタブが並ぶ。先頭がキャラを開いたときのタブ）
  const TYPES = { tactics: '戦術', combo: 'コンボ', matchup: '対策' };
  const FIRST_TAB = Object.keys(TYPES)[0];
  // ゲーム全体のメモ（システム・攻略）。charId に 'g:<ゲームID>' を入れて、キャラのメモと同じ仕組みで扱う
  const SYS = 'system';
  const TYPE_LABEL = { ...TYPES, [SYS]: 'システム・攻略' };
  const gameKey = gid => 'g:' + gid;
  const isGameKey = id => typeof id === 'string' && id.startsWith('g:');
  const DEFAULT_CATS = ['通常技', '特殊技', '必殺技', '超必殺技'];
  const PRESETS = [
    { label: 'ストリートファイター6風', buttons: ['LP', 'MP', 'HP', 'LK', 'MK', 'HK', 'DR', 'DI'], strengths: ['弱', '中', '強', 'OD'], moveCats: ['通常技', '特殊技', '必殺技', 'SA'],
      joiners: [{ sym: '→', name: 'つなぎ' }] },
    { label: '星の翼・3D対戦など', buttons: [], strengths: [], moveCats: ['射撃', '格闘', '特殊', '覚醒'],
      joiners: [{ sym: '→', name: 'キャンセル' }, { sym: '>', name: 'ステップ' }, { sym: '≫', name: 'BD' }] }
  ];
  const $ = (s, r = document) => r.querySelector(s);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
  const isImg = s => typeof s === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s);
  const initial = c => esc([...c.name][0] || '?');
  // 数字入りタグを数値順に並べる（1.5コスト < 2コスト < 2.5コスト < 3コスト）
  function natCmp(a, b) {
    const re = /\d+(?:\.\d+)?/;
    const ma = a.match(re), mb = b.match(re);
    if (ma && mb && a.replace(re, '#') === b.replace(re, '#')) return parseFloat(ma[0]) - parseFloat(mb[0]);
    return a.localeCompare(b, 'ja', { numeric: true });
  }
  const tagsOfChars = (chars, cmp = natCmp) => [...new Set(chars.flatMap(c => c.tags || []))].sort(cmp);

  // メモ左端のラインに付けられる色（未設定なら種類の色：対策=オレンジ、コンボ=水色）
  const COLORS = {
    blue: { name: '青', v: '#4f8cff' },
    yellow: { name: '黄', v: '#f2c641' },
    red: { name: '赤', v: '#ff5c5c' },
    green: { name: '緑', v: '#3fcf7a' },
    purple: { name: '紫', v: '#a878ff' },
    pink: { name: 'ピンク', v: '#ff79c0' },
    gray: { name: 'グレー', v: '#8b93a5' }
  };

  // ---------- ドラッグで並べ替え（マウス・タッチ共通） ----------
  const HANDLE = '<span class="drag-handle" title="ドラッグで並べ替え" aria-hidden="true">⋮⋮</span>';
  function scrollParent(el) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }
  // container の直下にある item（data-id 付き）を、.drag-handle をつかんで並べ替える
  // opts.whole: つまみなしで項目そのものをドラッグ（マウスは少し動かしたら、タッチは長押しで開始。
  //             動かさずに離せば普通のクリック）
  function makeSortable(container, item, onEnd, opts = {}) {
    if (!container) return;
    if (container._sortable) { container._sortable.onEnd = onEnd; return; }
    const cfg = container._sortable = { onEnd, justDragged: false };
    const items = () => [...container.children].filter(x => x.matches(item));
    container.addEventListener('click', e => {
      if (cfg.justDragged || (!opts.whole && e.target.closest('.drag-handle'))) {
        e.preventDefault(); e.stopPropagation(); cfg.justDragged = false;
      }
    }, true);
    // ブラウザ標準のドラッグ（画像・文字）が始まると操作が中断されるので止める
    if (opts.whole) container.addEventListener('dragstart', e => e.preventDefault());
    container.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const el = opts.whole ? e.target.closest(item) : (e.target.closest('.drag-handle') || { closest: () => null }).closest(item);
      if (!el || el.parentElement !== container) return;
      if (!opts.whole) { e.preventDefault(); startDrag(e, el); return; }
      // つまみなし: ドラッグかクリックかを見分ける
      const sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch';
      let timer = 0, last = e;
      const cleanup = () => {
        clearTimeout(timer);
        removeEventListener('pointermove', pmove);
        removeEventListener('pointerup', cleanup);
        removeEventListener('pointercancel', cleanup);
      };
      const begin = () => { cleanup(); startDrag(last, el, sx, sy); };
      const pmove = ev => {
        last = ev;
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy) > (touch ? 10 : 5);
        if (!far) return;
        if (touch) cleanup(); // 長押し前に動いた → スクロール扱い
        else begin();
      };
      if (touch) timer = setTimeout(begin, 350);
      addEventListener('pointermove', pmove);
      addEventListener('pointerup', cleanup);
      addEventListener('pointercancel', cleanup);
    });
    function startDrag(e, el, sx = e.clientX, sy = e.clientY) {
      const before = items().map(x => x.dataset.id).join();
      const rect = el.getBoundingClientRect();
      const ghost = el.cloneNode(true);
      ghost.classList.add('drag-ghost');
      const dx = sx - rect.left, dy = sy - rect.top;
      Object.assign(ghost.style, { width: rect.width + 'px', height: rect.height + 'px', left: e.clientX - dx + 'px', top: e.clientY - dy + 'px' });
      document.body.appendChild(ghost);
      document.body.classList.add('dragging');
      el.classList.add('drag-src');
      if (navigator.vibrate && e.pointerType === 'touch') navigator.vibrate(15);
      const noScroll = ev => ev.preventDefault(); // タッチ中に画面がスクロールしないように
      addEventListener('touchmove', noScroll, { passive: false });
      const cs = getComputedStyle(container);
      const grid = cs.display === 'grid' || (cs.display === 'flex' && !cs.flexDirection.startsWith('column'));
      const scroller = scrollParent(container);
      let px = e.clientX, py = e.clientY, raf = 0;
      const place = () => {
        const t = document.elementFromPoint(px, py);
        const over = t && t.closest(item);
        if (!over || over === el || over.parentElement !== container) return;
        const r = over.getBoundingClientRect();
        const after = grid ? px > r.left + r.width / 2 : py > r.top + r.height / 2;
        container.insertBefore(el, after ? over.nextSibling : over);
      };
      const move = ev => {
        px = ev.clientX; py = ev.clientY;
        ghost.style.left = px - dx + 'px'; ghost.style.top = py - dy + 'px';
        place();
      };
      const tick = () => { // 端に近づいたら自動スクロール
        const b = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: innerHeight };
        const edge = 60;
        let d = 0;
        if (py < b.top + edge) d = -Math.min(20, (b.top + edge - py) / 3);
        else if (py > b.bottom - edge) d = Math.min(20, (py - (b.bottom - edge)) / 3);
        if (d) { if (scroller) scroller.scrollTop += d; else scrollBy(0, d); place(); }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      const up = () => {
        cancelAnimationFrame(raf);
        ghost.remove();
        el.classList.remove('drag-src');
        document.body.classList.remove('dragging');
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        removeEventListener('touchmove', noScroll);
        if (opts.whole) { cfg.justDragged = true; setTimeout(() => { cfg.justDragged = false; }, 0); }
        const ids = items().map(x => x.dataset.id);
        if (ids.join() !== before) cfg.onEnd(ids, el.dataset.id);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
      move(e);
    }
  }
  // タグ候補リストの中で、表示中のタグ（tags）が占める位置だけを新しい順番で入れ直す
  function reorderTagDict(g, kind, tags) {
    learnTags(g, kind, tags);
    const d = tagDict(g, kind);
    const pos = d.map((t, i) => (tags.includes(t) ? i : -1)).filter(i => i >= 0);
    tags.forEach((t, k) => { d[pos[k]] = t; });
  }
  // 表示中の項目だけを並べ替え（他の項目の位置はそのまま）: order 値を入れ替える
  function applyOrder(objs, ids) {
    const byId = new Map(objs.map(o => [o.id, o]));
    const list = ids.map(id => byId.get(id)).filter(Boolean);
    const slots = list.map(o => o.order).sort((a, b) => a - b);
    list.forEach((o, i) => { o.order = slots[i]; });
  }
  // 配列内で、ids の要素が占めている位置に新しい順番で入れ直す
  function permuteSlots(arr, ids) {
    const byId = new Map(arr.map(o => [o.id, o]));
    const pos = arr.map((o, i) => (ids.includes(o.id) ? i : -1)).filter(i => i >= 0);
    ids.forEach((id, k) => { arr[pos[k]] = byId.get(id); });
  }

  // ---------- ゲームごとのタグ候補 ----------
  const TAGKEY = { char: 'charTags', entry: 'entryTags' };
  const tagDict = (g, kind) => (Array.isArray(g[TAGKEY[kind]]) ? g[TAGKEY[kind]] : (g[TAGKEY[kind]] = []));
  function learnTags(g, kind, tags) {
    if (!g) return;
    const d = tagDict(g, kind);
    tags.forEach(t => { if (!d.includes(t)) d.push(t); });
  }
  // 候補リストの並び順を優先し、候補にないタグは数値順
  function tagCmpFor(g, kind) {
    const d = g ? tagDict(g, kind) : [];
    return (a, b) => {
      const ia = d.indexOf(a), ib = d.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return natCmp(a, b);
    };
  }
  function entriesOfGame(gid) {
    const ids = new Set(state.characters.filter(c => c.gameId === gid).map(c => c.id));
    ids.add(gameKey(gid));
    return state.entries.filter(e => ids.has(e.charId));
  }
  // 候補チップ（押すとタグ欄にON/OFF）
  function tagPicker(input, box, candidates) {
    const paint = () => {
      const cur = parseTags(input.value);
      const all = [...candidates, ...cur.filter(t => !candidates.includes(t))];
      box.innerHTML = all.length
        ? all.map(t => `<button type="button" class="chip sm ${cur.includes(t) ? 'on' : ''}" data-pick="${esc(t)}">${esc(t)}</button>`).join('')
        : '<small class="hint">候補はまだありません（入力したタグは保存時に自動で候補に追加されます）</small>';
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      const t = b.dataset.pick;
      const cur = parseTags(input.value);
      input.value = (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]).join(' ');
      paint();
    });
    input.addEventListener('input', paint);
    paint();
  }
  // 分類の候補チップ（1つだけ選択。押すと入力欄に入る）
  function catPicker(input, box, cats) {
    const paint = () => {
      const cur = input.value.trim();
      box.innerHTML = cats.map(t => `<button type="button" class="chip sm ${t === cur ? 'on' : ''}" data-cat="${esc(t)}">${esc(t)}</button>`).join('');
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      input.value = b.dataset.cat;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.addEventListener('input', paint);
    paint();
  }
  // キャラのアイコン（画像があれば画像、なければ頭文字）
  const avatar = (c, cls = '') => isImg(c.image)
    ? `<span class="avatar ${cls} has-img"><img src="${esc(c.image)}" alt=""></span>`
    : `<span class="avatar ${cls}" style="--h:${hue(c.name)}">${initial(c)}</span>`;

  // ---------- データ ----------
  function seed() {
    const s = { version: 1, games: [], characters: [], entries: [] };
    const p = PRESETS[0];
    const sf = { id: uid(), name: 'ストリートファイター6', buttons: [...p.buttons], strengths: [...p.strengths], moveCats: [...p.moveCats], joiners: p.joiners.map(j => ({ ...j })) };
    const hs = { id: uid(), name: '星の翼' };
    s.games.push(sf, hs);
    const ch = { id: uid(), gameId: sf.id, name: 'サンプルキャラ', memo: 'キャラ全体のメモ欄です。「キャラ編集」から書き換えたり、キャラごと削除できます。' };
    s.characters.push(ch);
    const now = Date.now();
    s.entries.push(
      { id: uid(), charId: ch.id, type: 'matchup', title: '（例）要注意技と確定反撃', recipe: '', damage: '', meter: '',
        body: '相手の〇〇はガード後 -6F。\n→ 中足始動で確定反撃。\n\n「編集」→「リンク」にYouTubeやwikiのURLを貼ると、ここに動画やリンクが表示されます。',
        tags: ['確反', '例'], links: [], pinned: true, updatedAt: now },
      { id: uid(), charId: ch.id, type: 'combo', title: '（例）基本コンボ', recipe: '2MK > DR 5MP > 5HP > 236HP', damage: '2400', meter: 'D3',
        body: '画面端だとダメージアップ。', tags: ['基本', '例'], links: [], pinned: false, updatedAt: now - 1 }
    );
    return s;
  }

  function normalize(d) {
    const s = normalizeRaw(d);
    // 並び順（order）が無いデータは今の表示順で初期化
    const groupBy = (list, key) => list.reduce((m, x) => { (m[key(x)] = m[key(x)] || []).push(x); return m; }, {});
    Object.values(groupBy(s.entries, e => e.charId + '/' + e.type)).forEach(list => {
      if (list.some(e => typeof e.order !== 'number')) list.sort((a, b) => b.updatedAt - a.updatedAt).forEach((e, i) => { e.order = i; });
    });
    Object.values(groupBy(s.characters, c => c.gameId)).forEach(list => {
      if (list.some(c => typeof c.order !== 'number')) list.sort((a, b) => a.name.localeCompare(b.name, 'ja')).forEach((c, i) => { c.order = i; });
    });
    // ゲームごとのタグ候補（無ければ使用中のタグから作る）
    s.games.forEach(g => {
      ['buttons', 'strengths', 'moveCats'].forEach(k => { if (!Array.isArray(g[k])) g[k] = k === 'moveCats' ? [...DEFAULT_CATS] : []; });
      // コンボのつなぎ記号（無ければ：星の翼は3種、それ以外は → のみ）
      if (!Array.isArray(g.joiners) || !g.joiners.length) {
        g.joiners = (/星の翼/.test(g.name) ? PRESETS[1] : PRESETS[0]).joiners.map(j => ({ ...j }));
      }
      const chars = s.characters.filter(c => c.gameId === g.id);
      const ids = new Set(chars.map(c => c.id)); ids.add(gameKey(g.id));
      if (!Array.isArray(g.charTags)) g.charTags = [...new Set(chars.flatMap(c => c.tags))].sort(natCmp);
      if (!Array.isArray(g.entryTags)) g.entryTags = [...new Set(s.entries.filter(e => ids.has(e.charId)).flatMap(e => e.tags))].sort(natCmp);
    });
    return s;
  }
  function normalizeRaw(d) {
    return {
      version: 1,
      games: (d.games || []).filter(g => g && g.id),
      characters: (d.characters || []).filter(c => c && c.id).map(c => ({
        ...c, image: isImg(c.image) ? c.image : '', tags: Array.isArray(c.tags) ? c.tags : [],
        moves: (Array.isArray(c.moves) ? c.moves : []).filter(m => m && m.id).map(m => ({ cat: '', name: '', short: '', cmd: '', note: '', ...m, strengths: Array.isArray(m.strengths) ? m.strengths : [] }))
      })),
      entries: (d.entries || []).filter(e => e && e.id).map(e => ({
        type: 'matchup', title: '', recipe: '', damage: '', meter: '', body: '', pinned: false, updatedAt: 0,
        ...e, tags: Array.isArray(e.tags) ? e.tags : [], links: Array.isArray(e.links) ? e.links : [],
        // 締め分岐（共通ルートのあとに続く締めの候補）
        finishers: (Array.isArray(e.finishers) ? e.finishers : []).filter(x => x && typeof x === 'object')
          .map(x => ({ route: '', damage: '', meter: '', note: '', ...x, id: x.id || uid() }))
      })),
      // 対戦の戦績（バックルの対戦履歴から取り込み）
      battles: (Array.isArray(d.battles) ? d.battles : []).filter(b => b && b.key && b.gameId),
      // Act・モード・使用キャラごとの集計（バックルのPLAY「キャラクター別対戦数」から取り込み）
      actStats: (Array.isArray(d.actStats) ? d.actStats : []).filter(s => s && s.key && s.gameId && Array.isArray(s.rows))
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const d = JSON.parse(raw); if (d && Array.isArray(d.games)) return normalize(d); }
    } catch (e) { /* 読めなければ初期データ */ }
    return normalize(seed());
  }
  // この端末に書くだけ（同期の対象にはしない）
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
    catch (e) { toast('保存に失敗しました: ' + e.message); return false; }
  }
  // 編集の保存: この端末に書き、ログイン中ならクラウドにも送る（少し待ってまとめて送信）
  function save() {
    if (!persist()) return;
    if (!sbReady()) return;
    sync.dirty = true; saveSync();
    clearTimeout(pushTimer); pushTimer = setTimeout(() => syncNow(), 1500);
    paintSync();
  }
  function loadUi() { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } }
  function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* noop */ } }

  // ---------- クラウド同期の状態（処理は下の「クラウド同期」） ----------
  const CFG = window.FG_CONFIG || {};
  const SB_URL = String(CFG.supabaseUrl || '').trim().replace(/\/+$/, '');
  const SB_KEY = String(CFG.supabaseKey || '').trim();
  const sbReady = () => !!(SB_URL && SB_KEY);
  const AUTH_KEY = 'fgnotes.auth';  // ログイン情報（トークン）
  const SYNC_KEY = 'fgnotes.sync';  // base: 最後に揃えたときのクラウド側の更新時刻 / dirty: 未送信の変更あり
  const loadJson = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  let auth = loadJson(AUTH_KEY);
  let sync = { base: null, dirty: false, at: 0, ...(loadJson(SYNC_KEY) || {}) };
  let syncState = { s: 'idle', msg: '' };
  let pushTimer = 0;
  function saveSync() { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (e) { /* noop */ } }

  let state = load();
  let ui = loadUi();
  let charView = { charId: null, tag: '', q: '' };
  let gameView = { gameId: null, q: '', tags: [] };
  persist();

  const gameById = id => state.games.find(g => g.id === id);
  const charById = id => state.characters.find(c => c.id === id);
  // メモが属するゲーム（キャラのメモ・ゲーム全体のメモの両方）
  const gameOfOwner = id => isGameKey(id) ? gameById(id.slice(2)) : (c => c && gameById(c.gameId))(charById(id));
  const charsOf = gid => state.characters.filter(c => c.gameId === gid).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const sortEntries = list => [...list].sort((a, b) => (b.pinned - a.pinned) || (a.order - b.order));
  const topOrder = (charId, type) => Math.min(0, ...state.entries.filter(e => e.charId === charId && e.type === type).map(e => e.order)) - 1;

  function matches(e, q) {
    const c = charById(e.charId);
    return [e.title, e.recipe, e.body, e.damage, e.meter, c && c.name, ...e.tags, ...e.links.map(l => l.label + ' ' + l.url),
      ...(e.finishers || []).map(x => [x.route, x.damage, x.meter, x.note].join(' '))]
      .join(' ').toLowerCase().includes(q);
  }
  function parseTags(s) {
    return [...new Set(String(s || '').split(/[\s,、，#＃]+/).map(t => t.trim()).filter(Boolean))];
  }
  function normUrl(s) {
    s = String(s || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (e) { return ''; }
  }

  // ---------- YouTube ----------
  function parseT(t) {
    if (!t) return 0;
    if (/^\d+$/.test(t)) return +t;
    const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
  }
  function ytInfo(url) {
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
      let id = null;
      if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
      else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        if (u.pathname === '/watch') id = u.searchParams.get('v');
        else { const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{11})/); if (m) id = m[2]; }
      }
      if (!id || !/^[\w-]{11}$/.test(id)) return null;
      return { id, start: parseT(u.searchParams.get('t') || u.searchParams.get('start')) };
    } catch (e) { return null; }
  }
  const fmtTime = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };

  function renderLinks(links) {
    return links.map(l => {
      const y = ytInfo(l.url);
      if (y) {
        return `<div class="yt" data-yt="${y.id}" data-start="${y.start}">
          <button class="yt-thumb" data-act="play" style="background-image:url('https://i.ytimg.com/vi/${y.id}/hqdefault.jpg')" aria-label="動画を再生"><span class="play">▶</span></button>
          <div class="yt-cap"><span class="yt-label">${esc(l.label || 'YouTube')}${y.start ? ` <span class="ts">${fmtTime(y.start)}〜</span>` : ''}</span>
          <a href="${esc(l.url)}" target="_blank" rel="noopener">YouTubeで開く ↗</a></div>
        </div>`;
      }
      let host = ''; try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch (e) { /* noop */ }
      return `<a class="weblink" href="${esc(l.url)}" target="_blank" rel="noopener"><span class="wl-icon">🔗</span><span class="wl-text"><span>${esc(l.label || host || l.url)}</span><small>${esc(host)}</small></span><span class="wl-go">↗</span></a>`;
    }).join('');
  }

  // メモ表示: **太字** __下線__ とURLのリンク化
  function fmt(t) {
    return esc(t)
      .replace(/\*\*([\s\S]+?)\*\*/g, '<b>$1</b>')
      .replace(/__([\s\S]+?)__/g, '<u>$1</u>')
      .replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`)
      .replace(/\n/g, '<br>');
  }
  const stripMarks = s => String(s).replace(/\*\*|__/g, '');
  // 書式ボタン（選択範囲を **…** / __…__ で囲む。囲まれていれば外す）
  const RICH_BAR = `<div class="rich-bar">
      <button type="button" class="rb" data-mark="**" title="太字（Ctrl+B）"><b>B</b></button>
      <button type="button" class="rb" data-mark="__" title="下線（Ctrl+U）"><u>U</u></button>
      <small class="muted">文字を選んでから押す</small></div>`;
  function toggleMark(ta, mark) {
    const v = ta.value, n = mark.length;
    let s = ta.selectionStart, e = ta.selectionEnd;
    // 選択範囲の前後の空白は囲まない
    while (s < e && /\s/.test(v[s])) s++;
    while (e > s && /\s/.test(v[e - 1])) e--;
    const sel = v.slice(s, e);
    let out, ns, ne;
    if (v.slice(s - n, s) === mark && v.slice(e, e + n) === mark) {          // **[選択]** → 外す
      out = v.slice(0, s - n) + sel + v.slice(e + n); ns = s - n; ne = e - n;
    } else if (sel.length >= 2 * n && sel.startsWith(mark) && sel.endsWith(mark)) { // [**選択**] → 外す
      out = v.slice(0, s) + sel.slice(n, -n) + v.slice(e); ns = s; ne = e - 2 * n;
    } else {
      out = v.slice(0, s) + mark + sel + mark + v.slice(e); ns = s + n; ne = e + n;
    }
    ta.value = out;
    ta.focus();
    ta.setSelectionRange(ns, ne);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function setupRich(root) {
    root.querySelectorAll('textarea.rich').forEach(ta => {
      const bar = ta.previousElementSibling;
      if (bar && bar.classList.contains('rich-bar')) {
        bar.addEventListener('mousedown', ev => { if (ev.target.closest('[data-mark]')) ev.preventDefault(); });
        bar.addEventListener('click', ev => { const b = ev.target.closest('[data-mark]'); if (b) toggleMark(ta, b.dataset.mark); });
      }
      ta.addEventListener('keydown', ev => {
        if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
        const k = ev.key.toLowerCase();
        if (k === 'b' || k === 'u') { ev.preventDefault(); toggleMark(ta, k === 'b' ? '**' : '__'); }
      });
    });
  }
  // ---------- コンボのつなぎ記号 ----------
  const LEGACY_SEPS = ['→', '->', '>>', '>', '▶', '▸', '≫', 'xx'];
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const joinersOf = g => (g && g.joiners && g.joiners.length ? g.joiners : PRESETS[0].joiners);
  function sepSource(g) {
    const list = [...new Set([...joinersOf(g).map(j => j.sym), ...LEGACY_SEPS])].sort((a, b) => b.length - a.length);
    return list.map(reEsc).join('|');
  }
  // ルートを表示用に整形（つなぎ記号ごとに色分け。登録外の記号は ▸）
  function fmtRecipe(r, g) {
    const js = joinersOf(g);
    return String(r || '').split(new RegExp(`\\s*(${sepSource(g)})\\s*`)).map((s, i) => {
      if (i % 2 === 0) return esc(s);
      const k = js.findIndex(j => j.sym === s);
      if (k < 0) return ' <span class="sep j0">▸</span> ';
      return ` <span class="sep j${Math.min(k, 4)}" title="${esc(js[k].name)}">${s === '→' ? '▸' : esc(s)}</span> `;
    }).join('');
  }

  // ---------- 画面 ----------
  const main = $('#main');

  function route() {
    const p = location.hash.replace(/^#\/?/, '').split('/');
    return { view: p[0] || '', id: p[1] || '', tab: p[2] || '' };
  }
  const go = h => { if (location.hash === h) render(); else location.hash = h; };

  function render() {
    const r = route();
    let activeGame = null;
    if (r.view === 'c') { const c = charById(r.id); if (c) { activeGame = c.gameId; renderSidebar(activeGame); return renderChar(c, r.tab); } }
    if (r.view === 'g') { const g = gameById(r.id); if (g) { activeGame = g.id; renderSidebar(activeGame); return renderGame(g, r.tab); } }
    const g = gameById(ui.lastGame) || state.games[0];
    if (g) { location.replace('#/g/' + g.id); return; }
    renderSidebar(null);
    renderEmpty();
  }

  function renderSidebar(activeId) {
    $('#gameList').innerHTML = state.games.map(g =>
      `<a href="#/g/${g.id}" class="game-item ${g.id === activeId ? 'active' : ''}" style="--h:${hue(g.name)}">
        <span class="dot"></span><span class="gname">${esc(g.name)}</span><span class="count">${state.characters.filter(c => c.gameId === g.id).length}</span></a>`
    ).join('') || '<p class="side-empty">ゲームがありません</p>';
  }

  function topbar(titleHtml, actionsHtml) {
    return `<header class="topbar">
      <button class="icon-btn menu" data-act="menu" aria-label="メニュー">☰</button>
      <div class="titles">${titleHtml}</div>
      <div class="actions">${actionsHtml}</div>
    </header>`;
  }

  function renderEmpty() {
    main.innerHTML = topbar('<h1>FG Notes</h1>', '') + `<div class="content"><div class="welcome">
      <h2>ゲームを追加して始めましょう</h2><p>ゲームごとにキャラ対策とコンボをまとめられます。</p>
      <button class="btn primary" data-act="add-game">＋ ゲームを追加</button></div></div>`;
  }

  // --- ゲーム画面 ---
  function renderGame(g, tab) {
    ui.lastGame = g.id; saveUi();
    if (gameView.gameId !== g.id) gameView = { gameId: g.id, q: '', tags: [] };
    const sys = tab === SYS;
    const nChars = state.characters.filter(c => c.gameId === g.id).length;
    const nSys = state.entries.filter(e => e.charId === gameKey(g.id)).length;
    main.innerHTML = topbar(`<h1>${esc(g.name)}</h1>`,
      `<button class="btn ghost sm" data-act="battles">戦績</button>
       <button class="btn ghost sm" data-act="tag-manager">タグ管理</button>
       <button class="btn ghost sm" data-act="rename-game">ゲーム設定</button>
       <button class="btn ghost sm danger" data-act="delete-game">削除</button>`) +
      `<div class="content">
        <div class="tabs game-tabs">
          <a class="tab t-chars ${sys ? '' : 'active'}" href="#/g/${g.id}">キャラ<span class="badge">${nChars}</span></a>
          <a class="tab t-system ${sys ? 'active' : ''}" href="#/g/${g.id}/${SYS}">システム・攻略<span class="badge">${nSys}</span></a>
        </div>
        ${sys ? '<div id="sysBody"></div>' : `
        <div class="searchbar"><span class="s-icon">⌕</span><input id="gameSearch" type="search" placeholder="このゲームのメモを全文検索（キャラ名・技名・タグなど）" value="${esc(gameView.q)}"></div>
        <div id="gameBody"></div>`}
      </div>`;
    if (sys) return renderSystem(g);
    const input = $('#gameSearch');
    input.addEventListener('input', () => { gameView.q = input.value; renderGameBody(g); });
    renderGameBody(g);
  }

  // --- ゲーム全体のメモ（システム・攻略） ---
  function renderSystem(g) {
    const key = gameKey(g.id);
    if (charView.charId !== key) charView = { charId: key, tag: '', q: '', color: '' };
    const list = state.entries.filter(e => e.charId === key);
    $('#sysBody').innerHTML = entryListHtml(g, list, SYS);
    wireEntryList(g, list, SYS);
  }

  function charCard(c, draggable) {
    const es = state.entries.filter(e => e.charId === c.id);
    const portrait = isImg(c.image)
      ? `<span class="portrait"><img src="${esc(c.image)}" alt="" loading="lazy"></span>`
      : `<span class="portrait letter">${initial(c)}</span>`;
    return `<a class="char-card" href="#/c/${c.id}" style="--h:${hue(c.name)}" data-id="${c.id}">
      ${draggable === true ? HANDLE : ''}${portrait}
      <span class="card-info"><span class="cname">${esc(c.name)}</span>
      ${c.tags && c.tags.length ? `<span class="ctags">${c.tags.map(t => `<span>${esc(t)}</span>`).join('')}</span>` : ''}
      <span class="counts">${Object.entries(TYPES).map(([k, v]) =>
        `<span class="c-${k}">${v} ${es.filter(e => e.type === k).length}</span>`).join('')}</span>
      ${(() => { const g = gameById(c.gameId); const s = g ? statVs(g, c) : { n: 0 };
        return s.n ? `<span class="card-wl" title="戦績"><b class="${rateClass(s)}">${s.rate}%</b> ${s.w}勝${s.l}敗</span>` : ''; })()}</span></a>`;
  }

  function renderGameBody(g) {
    const body = $('#gameBody');
    const chars = charsOf(g.id);
    const q = gameView.q.trim().toLowerCase();
    if (q) {
      const ids = new Set(chars.map(c => c.id)); ids.add(gameKey(g.id));
      const hits = state.entries.filter(e => ids.has(e.charId) && matches(e, q));
      const charHits = chars.filter(c => [c.name, c.memo, ...(c.tags || [])].join(' ').toLowerCase().includes(q));
      body.innerHTML =
        (charHits.length ? `<h2 class="section">キャラ</h2><div class="char-grid">${charHits.map(charCard).join('')}</div>` : '') +
        `<h2 class="section">メモ <span class="muted">${hits.length}件</span></h2>` +
        (hits.length ? `<div class="entries">${sortEntries(hits).map(e => entryCard(e, true)).join('')}</div>` : '<p class="empty">見つかりませんでした</p>');
      return;
    }
    const cmp = tagCmpFor(g, 'char');
    const allTags = tagsOfChars(chars, cmp);
    gameView.tags = gameView.tags.filter(t => allTags.includes(t));
    const shown = chars.filter(c => gameView.tags.every(t => (c.tags || []).includes(t)));
    const sort = (ui.charSort || {})[g.id] || 'name';
    const addCard = `<button class="char-card add" data-act="add-char"><span class="portrait plus">＋</span><span class="card-info"><span class="cname">キャラを追加</span><span class="counts"><span>複数まとめて追加もOK</span></span></span></button>`;

    let list;
    if (sort === 'name') {
      list = `<div class="char-grid">${shown.map(charCard).join('')}${addCard}</div>`;
    } else if (sort === 'winrate') {
      // 勝率の低い順（苦手な相手が先頭）。戦績のないキャラは最後に名前順
      const st = new Map(shown.map(c => [c.id, statVs(g, c)]));
      const sorted = [...shown].sort((a, b) => {
        const x = st.get(a.id), y = st.get(b.id);
        if (!x.n !== !y.n) return x.n ? -1 : 1;
        return (x.rate - y.rate) || (y.n - x.n) || a.name.localeCompare(b.name, 'ja');
      });
      list = `<div class="char-grid">${sorted.map(charCard).join('')}${addCard}</div>`;
    } else if (sort === 'manual') {
      list = `<div class="char-grid" id="charGrid">${[...shown].sort((a, b) => a.order - b.order).map(c => charCard(c, true)).join('')}${addCard}</div>`;
    } else {
      // 各キャラの「最初のタグ」でグループ分け
      const groups = new Map();
      shown.forEach(c => {
        const k = (c.tags && c.tags[0]) || '';
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(c);
      });
      const keys = [...groups.keys()].filter(Boolean).sort(cmp);
      if (sort === 'tag-desc') keys.reverse();
      if (groups.has('')) keys.push('');
      list = keys.map(k => `<h3 class="group-head">${k ? esc(k) : 'タグなし'} <span class="muted">${groups.get(k).length}</span></h3>
        <div class="char-grid">${groups.get(k).map(charCard).join('')}</div>`).join('') +
        `<div class="char-grid">${addCard}</div>`;
    }

    body.innerHTML = `<div class="list-head">
        <h2 class="section">キャラクター <span class="muted">${shown.length === chars.length ? chars.length : `${shown.length} / ${chars.length}`}</span></h2>
        ${(() => { const opts = scopeOptions(g); const cur = scopeOf(g);
          return battlesOfGame(g.id).length || summariesOf(g.id).length ? `<label class="sort">戦績
          <select id="scopeSel">${opts.map(o => `<option value="${esc(o)}" ${o === cur ? 'selected' : ''}>${esc(scopeLabel(o))}</option>`).join('')}</select>
        </label>` : ''; })()}
        <label class="sort">並び順
          <select id="charSort">
            <option value="name" ${sort === 'name' ? 'selected' : ''}>名前順</option>
            <option value="manual" ${sort === 'manual' ? 'selected' : ''}>手動（ドラッグで並べ替え）</option>
            <option value="tag-asc" ${sort === 'tag-asc' ? 'selected' : ''}>タグでまとめる（昇順）</option>
            <option value="tag-desc" ${sort === 'tag-desc' ? 'selected' : ''}>タグでまとめる（降順）</option>
            <option value="winrate" ${sort === 'winrate' ? 'selected' : ''}>勝率の低い順（苦手順）</option>
          </select>
        </label>
      </div>
      ${allTags.length ? `<div class="tagbar" id="charTagbar" title="タグはドラッグで並べ替えできます">
        <button class="chip ${gameView.tags.length ? '' : 'on'}" data-act="ctag" data-tag="">すべて</button>
        ${allTags.map(t => `<button class="chip ${gameView.tags.includes(t) ? 'on' : ''}" data-act="ctag" data-tag="${esc(t)}" data-id="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>` : ''}
      ${sort === 'tag-asc' || sort === 'tag-desc' ? '<p class="hint group-hint">各キャラの<b>最初に書いたタグ</b>でまとめて表示しています。</p>' : ''}
      ${sort === 'manual' ? '<p class="hint group-hint">カード左上の <b>⋮⋮</b> をつかんでドラッグすると並べ替えられます。</p>' : ''}
      ${shown.length || !chars.length ? list : `<p class="empty">選んだタグをすべて持つキャラはいません</p>`}`;

    makeSortable($('#charTagbar'), '.chip[data-id]', ids => {
      reorderTagDict(g, 'char', ids); save(); renderGameBody(g);
    }, { whole: true });
    makeSortable($('#charGrid'), '.char-card[data-id]', ids => {
      applyOrder(state.characters.filter(c => ids.includes(c.id)), ids);
      save(); renderGameBody(g);
    });
    $('#charSort').addEventListener('change', e => {
      ui.charSort = { ...(ui.charSort || {}), [g.id]: e.target.value };
      saveUi(); renderGameBody(g);
    });
    const scopeSel = $('#scopeSel');
    if (scopeSel) scopeSel.addEventListener('change', e => {
      ui.battleScope = { ...(ui.battleScope || {}), [g.id]: e.target.value };
      saveUi(); renderGameBody(g);
    });
  }

  // --- キャラ画面 ---
  function renderChar(c, tab) {
    if (!TYPES[tab] && tab !== 'moves') tab = FIRST_TAB;
    if (charView.charId !== c.id) charView = { charId: c.id, tag: '', q: '', color: '' };
    const g = gameById(c.gameId);
    ui.lastGame = c.gameId; saveUi();
    const all = state.entries.filter(e => e.charId === c.id);
    const list = all.filter(e => e.type === tab);

    main.innerHTML = topbar(
      `<a class="crumb" href="#/g/${c.gameId}">← ${esc(g ? g.name : '')}</a><h1>${avatar(c, 'sm')}${esc(c.name)}</h1>`,
      `<button class="btn ghost sm" data-act="tag-manager">タグ管理</button>
       <button class="btn ghost sm" data-act="edit-char">キャラ編集</button>`) +
      `<div class="content">
        ${c.tags && c.tags.length ? `<div class="ctags big">${c.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
        ${c.memo ? `<div class="char-memo">${fmt(c.memo)}</div>` : ''}
        ${charBattleHtml(c, g)}
        <div class="tabs">${Object.entries(TYPES).map(([k, v]) =>
          `<a class="tab t-${k} ${k === tab ? 'active' : ''}" href="#/c/${c.id}/${k}">${v}<span class="badge">${all.filter(e => e.type === k).length}</span></a>`).join('')}
          <a class="tab t-moves ${tab === 'moves' ? 'active' : ''}" href="#/c/${c.id}/moves">技リスト<span class="badge">${c.moves.length}</span></a>
        </div>
        ${tab === 'moves' ? movesHtml(c, g) : entryListHtml(g, list, tab)}
      </div>`;
    if (tab === 'moves') {
      main.querySelectorAll('.moves').forEach(box => makeSortable(box, '.move', ids => {
        permuteSlots(c.moves, ids); save(); render();
      }));
      return;
    }
    wireEntryList(g, list, tab);
  }

  // メモ一覧（絞り込み欄・追加ボタン・タグ・色・一覧）。キャラのタブとゲームのシステム・攻略で共通
  function entryListHtml(g, list, tab) {
    const tags = [...new Set(list.flatMap(e => e.tags))].sort(tagCmpFor(g, 'entry'));
    if (charView.tag && !tags.includes(charView.tag)) charView.tag = '';
    // 色の絞り込み: このタブで使われている色だけ出す（'none' = 標準の色）
    const usedColors = Object.keys(COLORS).filter(k => list.some(e => e.color === k));
    const colorKeys = usedColors.length ? [...usedColors, ...(list.some(e => !COLORS[e.color]) ? ['none'] : [])] : [];
    if (!colorKeys.includes(charView.color)) charView.color = '';
    const colorBar = colorKeys.length ? `<div class="colorbar"><span class="muted">色</span>
      <button class="cdot all ${charView.color ? '' : 'on'}" data-act="color" data-color="">すべて</button>
      ${colorKeys.map(k => k === 'none'
        ? `<button class="cdot std ${charView.color === k ? 'on' : ''}" data-act="color" data-color="none" title="標準の色" style="--c:var(--${tab})"></button>`
        : `<button class="cdot ${charView.color === k ? 'on' : ''}" data-act="color" data-color="${k}" title="${COLORS[k].name}" style="--c:${COLORS[k].v}"></button>`).join('')}
    </div>` : '';
    return `<div class="toolbar">
          <div class="searchbar small"><span class="s-icon">⌕</span><input id="charSearch" type="search" placeholder="絞り込み" value="${esc(charView.q)}"></div>
          <button class="btn primary" data-act="add-entry" data-type="${tab}">＋ ${tab === SYS ? 'メモ' : TYPES[tab]}を追加</button>
        </div>
        ${tags.length ? `<div class="tagbar" id="entryTagbar" title="タグはドラッグで並べ替えできます">${['', ...tags].map(t =>
          `<button class="chip ${t === charView.tag ? 'on' : ''}" data-act="tag" data-tag="${esc(t)}"${t ? ` data-id="${esc(t)}"` : ''}>${t ? '#' + esc(t) : 'すべて'}</button>`).join('')}</div>` : ''}
        ${colorBar}
        <div id="entryList" class="entries"></div>`;
  }
  function wireEntryList(g, list, tab) {
    if (g) makeSortable($('#entryTagbar'), '.chip[data-id]', ids => {
      reorderTagDict(g, 'entry', ids); save(); render();
    }, { whole: true });
    const inp = $('#charSearch');
    inp.addEventListener('input', () => { charView.q = inp.value; renderEntryList(list, tab); });
    renderEntryList(list, tab);
  }

  // ---------- 技リスト ----------
  function moveCatsOf(c, g) {
    const cats = [...(g && g.moveCats || [])];
    c.moves.forEach(m => { if (!cats.includes(m.cat)) cats.push(m.cat); });
    return cats;
  }
  function strengthChips(m, g) {
    const order = (g && g.strengths) || [];
    const list = order.filter(s => m.strengths.includes(s));
    return list.map(s => `<span class="str ${/^(OD|EX)$/i.test(s) ? 'str-od' : ''}">${esc(s)}</span>`).join('');
  }
  function movesHtml(c, g) {
    const cats = moveCatsOf(c, g).filter(cat => c.moves.some(m => m.cat === cat));
    const setupHint = g && !g.strengths.length && !g.buttons.length
      ? `<p class="hint">「ゲーム設定」でボタンや強度区分（弱・中・強・ODなど）を設定できます。</p>` : '';
    return `<div class="toolbar">
        <span class="muted">${c.moves.length}技</span>
        <div class="actions">
          <button class="btn ghost" data-act="paste-moves">まとめて貼り付け</button>
          <button class="btn primary" data-act="add-move">＋ 技を追加</button>
        </div>
      </div>
      ${setupHint}
      ${c.moves.length ? cats.map(cat => `
        <h3 class="group-head">${esc(cat || '分類なし')} <span class="muted">${c.moves.filter(m => m.cat === cat).length}</span></h3>
        <div class="moves">${c.moves.filter(m => m.cat === cat).map(m => `
          <div class="move" data-id="${m.id}">
            ${HANDLE}
            <div class="mv-name">${esc(m.name)}${m.short ? `<span class="mv-short">${esc(m.short)}</span>` : ''}</div>
            <code class="mv-cmd">${esc(m.cmd)}</code>
            <div class="mv-str">${strengthChips(m, g)}</div>
            <button class="btn ghost sm" data-act="edit-move" data-id="${m.id}">編集</button>
            ${m.note ? `<div class="mv-note">${fmt(m.note)}</div>` : ''}
          </div>`).join('')}
        </div>`).join('')
      : `<p class="empty">まだ技が登録されていません。<br>「＋ 技を追加」で1つずつ、「まとめて貼り付け」で一括登録できます。</p>`}`;
  }

  function strengthBoxes(g, checked) {
    if (!g || !g.strengths.length) return '';
    return `<div class="field"><span>強度（あるものにチェック）</span>
      <div class="checks">${g.strengths.map(s =>
        `<label class="check"><input type="checkbox" name="str" value="${esc(s)}" ${checked.includes(s) ? 'checked' : ''}><span>${esc(s)}</span></label>`).join('')}
        <button type="button" class="btn ghost sm" data-act="str-all">すべて</button>
        <button type="button" class="btn ghost sm" data-act="str-none">なし</button>
      </div></div>`;
  }
  function wireStrengthBoxes(form) {
    form.addEventListener('click', e => {
      const b = e.target.closest('[data-act="str-all"],[data-act="str-none"]'); if (!b) return;
      form.querySelectorAll('input[name=str]').forEach(x => { x.checked = b.dataset.act === 'str-all'; });
    });
  }

  function openMoveEditor(c, mv) {
    const g = gameById(c.gameId);
    const last = ui.lastMove || {};
    const m = mv || { cat: last.cat || (g.moveCats[0] || ''), name: '', short: '', cmd: '', note: '', strengths: last.strengths || [] };
    openModal(`<form class="editor" id="moveForm">
      <h2>${mv ? '技を編集' : '技を追加'} <span class="muted">${esc(c.name)}</span></h2>
      <div class="field"><span>分類（候補を押すか、新しい分類名を入力）</span>
        <div class="suggest" id="catPick"></div>
        <input name="cat" value="${esc(m.cat)}" placeholder="例：必殺技">
      </div>
      <div class="row2">
        <label class="field"><span>技名</span><input name="name" required value="${esc(m.name)}" placeholder="例：波動拳"></label>
        <label class="field"><span>略称（任意・コンボ入力で使用）</span><input name="short" value="${esc(m.short)}" placeholder="例：波動"></label>
      </div>
      <label class="field"><span>コマンド</span><input name="cmd" class="mono" value="${esc(m.cmd)}" placeholder="例：236P"></label>
      ${strengthBoxes(g, m.strengths)}
      <div class="field"><span>メモ（任意）</span>${RICH_BAR}<textarea name="note" rows="2" class="rich" placeholder="用途、注意点など">${esc(m.note)}</textarea></div>
      <footer class="modal-foot">
        ${mv ? '<button type="button" class="btn ghost danger" data-act="delete-move">削除</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="close">キャンセル</button>
        ${mv ? '' : '<button type="submit" class="btn ghost" name="cont" value="1">保存して続けて追加</button>'}
        <button type="submit" class="btn primary">保存</button>
      </footer>
    </form>`, root => {
      const form = $('#moveForm', root);
      setupRich(form);
      catPicker(form.elements.cat, $('#catPick', root), moveCatsOf(c, g));
      wireStrengthBoxes(form);
      form.addEventListener('click', e => {
        if (!e.target.closest('[data-act="delete-move"]')) return;
        if (!confirm(`「${mv.name}」を削除しますか？`)) return;
        c.moves = c.moves.filter(x => x.id !== mv.id);
        save(); closeModal(); render(); toast('削除しました');
      });
      form.addEventListener('submit', e => {
        e.preventDefault();
        const f = new FormData(form);
        const data = {
          cat: String(f.get('cat')).trim(), name: String(f.get('name')).trim(), short: String(f.get('short')).trim(),
          cmd: String(f.get('cmd')).trim(), note: String(f.get('note')).trimEnd(), strengths: f.getAll('str').map(String)
        };
        if (!data.name) return;
        if (mv) Object.assign(mv, data); else c.moves.push({ id: uid(), ...data });
        if (data.cat && !g.moveCats.includes(data.cat)) g.moveCats.push(data.cat);
        ui.lastMove = { cat: data.cat, strengths: data.strengths }; saveUi();
        save(); closeModal(); render();
        if (e.submitter && e.submitter.name === 'cont') { toast(`「${data.name}」を追加しました`); openMoveEditor(c, null); }
        else toast('保存しました');
      });
    });
  }

  // ---------- 技のまとめて貼り付け ----------
  function parseStrengthToken(tok, strs) {
    if (!strs.length) return null;
    let s = tok.replace(/[\/・,、|]/g, '');
    if (s === '全' || /^all$/i.test(s)) return [...strs];
    const sorted = [...strs].sort((a, b) => b.length - a.length);
    const out = [];
    while (s) {
      const hit = sorted.find(x => s.toUpperCase().startsWith(x.toUpperCase()));
      if (!hit) return null;
      out.push(hit); s = s.slice(hit.length);
    }
    return strs.filter(x => out.includes(x));
  }
  function parseMoves(text, g, startCat) {
    let cat = startCat;
    const out = [];
    String(text).split(/\r?\n/).forEach(raw => {
      const line = raw.trim();
      if (!line) return;
      const head = line.match(/^[#＃]\s*(.+)$/) || line.match(/^[【\[]\s*(.+?)\s*[】\]]$/);
      if (head) { cat = head[1].trim(); return; }
      const toks = line.includes('\t') ? line.split('\t').map(s => s.trim()).filter(Boolean) : line.split(/\s+/);
      let strengths = [];
      if (toks.length > 1) { const st = parseStrengthToken(toks[toks.length - 1], g.strengths); if (st) { strengths = st; toks.pop(); } }
      const cmd = toks.length > 1 ? toks.pop() : '';
      let name = toks.join(' '), short = '';
      const ms = name.match(/^(.*?)\s*[（(]([^）)]+)[）)]$/);
      if (ms) { name = ms[1].trim(); short = ms[2].trim(); }
      if (name) out.push({ cat, name, short, cmd, note: '', strengths });
    });
    return out;
  }
  function openMovePaste(c) {
    const g = gameById(c.gameId);
    const st = g.strengths.join('');
    const example = g.strengths.length
      ? `# 必殺技\n波動拳(波動) 236P ${st}\n竜巻旋風脚(竜巻) 214K ${st}\n# SA\n真空波動拳 236236P`
      : `# 射撃\nメイン射撃(メイン) 射\n# 格闘\n特殊格闘(特格) 特格`;
    openModal(`<form class="editor" id="pasteForm">
      <h2>技をまとめて貼り付け <span class="muted">${esc(c.name)}</span></h2>
      <div class="paste-help">
        <p>1行に1技。<code>技名 コマンド${g.strengths.length ? ' 強度' : ''}</code> の順にスペースかタブで区切ります。</p>
        <ul>
          <li><code># 分類名</code> の行で分類を切り替え（それより下の技に適用）</li>
          <li>技名の後ろに <code>(略称)</code> を付けると略称として登録</li>
          ${g.strengths.length ? `<li>強度は <code>${esc(st)}</code> のように続けて書く（<code>全</code> ですべて）。省略すると強度なし</li>` : ''}
        </ul>
        <pre class="paste-ex">${esc(example)}</pre>
      </div>
      <div class="field"><span>最初の分類（# 行がない場合に使用）</span>
        <div class="suggest" id="pasteCatPick"></div>
        <input name="cat" value="${esc((ui.lastMove && ui.lastMove.cat) || g.moveCats[0] || '')}">
      </div>
      <label class="field"><span>貼り付け</span><textarea name="text" rows="8" class="mono" placeholder="${esc(example)}"></textarea></label>
      <div id="pastePreview" class="paste-preview"></div>
      <footer class="modal-foot"><span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="close">キャンセル</button>
        <button type="submit" class="btn primary" id="pasteOk" disabled>追加</button>
      </footer>
    </form>`, root => {
      const form = $('#pasteForm', root);
      const preview = $('#pastePreview', root);
      catPicker(form.elements.cat, $('#pasteCatPick', root), moveCatsOf(c, g));
      let parsed = [];
      const exists = m => c.moves.some(x => x.name === m.name && x.cmd === m.cmd);
      const update = () => {
        parsed = parseMoves(form.elements.text.value, g, form.elements.cat.value.trim());
        const fresh = parsed.filter(m => !exists(m));
        $('#pasteOk', root).disabled = !fresh.length;
        $('#pasteOk', root).textContent = fresh.length ? `${fresh.length}技を追加` : '追加';
        preview.innerHTML = parsed.length ? `<table class="pv"><thead><tr><th>分類</th><th>技名</th><th>略称</th><th>コマンド</th>${g.strengths.length ? '<th>強度</th>' : ''}</tr></thead><tbody>${parsed.map(m =>
          `<tr class="${exists(m) ? 'dup' : ''}"><td>${esc(m.cat)}</td><td>${esc(m.name)}${exists(m) ? ' <small>（登録済み）</small>' : ''}</td><td>${esc(m.short)}</td><td><code>${esc(m.cmd)}</code></td>${g.strengths.length ? `<td>${strengthChips(m, g)}</td>` : ''}</tr>`).join('')}</tbody></table>` : '';
      };
      form.addEventListener('input', update);
      form.addEventListener('submit', e => {
        e.preventDefault();
        const fresh = parsed.filter(m => !exists(m));
        if (!fresh.length) return;
        fresh.forEach(m => {
          c.moves.push({ id: uid(), ...m });
          if (m.cat && !g.moveCats.includes(m.cat)) g.moveCats.push(m.cat);
        });
        save(); closeModal(); render(); toast(`${fresh.length}技を追加しました`);
      });
    });
  }

  function renderEntryList(list, tab) {
    const q = charView.q.trim().toLowerCase();
    const col = charView.color;
    const colorOk = e => !col || (col === 'none' ? !COLORS[e.color] : e.color === col);
    const shown = list.filter(e => (!charView.tag || e.tags.includes(charView.tag)) && colorOk(e) && (!q || matches(e, q)));
    $('#entryList').innerHTML = shown.length
      ? sortEntries(shown).map(e => entryCard(e, false)).join('')
      : `<p class="empty">${list.length ? '条件に合うメモがありません' : tab === SYS
        ? 'まだメモがありません。<br>システムの仕様や、ゲーム全体の立ち回り・攻略をまとめておけます。<br>タグ（例：覚醒、コスト、ゲージ）で分類すると絞り込みが楽になります。'
        : `まだ${TYPES[tab]}メモがありません。「＋ ${TYPES[tab]}を追加」から作成できます。`}</p>`;
    makeSortable($('#entryList'), '.entry', (ids, dragged) => {
      const moved = state.entries.filter(e => ids.includes(e.id));
      const get = id => moved.find(x => x.id === id);
      // ピン留めの中に入れたらピン留め、外に出したらピン解除
      const i = ids.indexOf(dragged), d = get(dragged);
      const above = i > 0 ? get(ids[i - 1]) : null, below = i < ids.length - 1 ? get(ids[i + 1]) : null;
      const near = [above, below].filter(Boolean);
      if (near.length && near.every(x => x.pinned)) d.pinned = true;
      else if (near.length && near.every(x => !x.pinned)) d.pinned = false;
      applyOrder(moved, ids);
      save(); render();
    });
  }

  function entryCard(e, showChar) {
    const c = charById(e.charId);
    const isCombo = e.type === 'combo';
    const fins = isCombo ? (e.finishers || []).filter(x => x.route || x.damage || x.meter || x.note) : [];
    const g = gameOfOwner(e.charId);
    const col = COLORS[e.color];
    const owner = c ? `<a class="entry-char" href="#/c/${c.id}/${e.type}">${esc(c.name)} · ${TYPES[e.type]}</a>`
      : g && isGameKey(e.charId) ? `<a class="entry-char" href="#/g/${g.id}/${SYS}">${TYPE_LABEL[SYS]}</a>` : '';
    const recipeHtml = isCombo && (e.recipe || fins.length) ? `<div class="recipe">${fmtRecipe(e.recipe, g)}${fins.length
        ? `${e.recipe ? ' <span class="sep">▸</span> ' : ''}<span class="fin-mark">締め ${fins.length}種</span>` : ''}</div>` : '';
    const metaHtml = isCombo && (e.damage || e.meter) ? `<div class="meta">${e.damage ? `<span>ダメージ <b>${esc(e.damage)}</b></span>` : ''}${e.meter ? `<span>ゲージ <b>${esc(e.meter)}</b></span>` : ''}</div>` : '';
    const bodyHtml = e.body ? `<div class="body">${fmt(e.body)}</div>` : '';
    // タイトルなし: 見出しの位置にレシピ（コンボ以外はメモ本文）を置いて縦幅を詰める
    const compact = !e.title;
    const bodyInHead = compact && !(isCombo && (recipeHtml || metaHtml));
    const headMain = !compact ? `<h3>${esc(e.title)}</h3>` : bodyInHead ? bodyHtml : recipeHtml + metaHtml;
    return `<article class="entry t-${e.type} ${e.pinned ? 'pinned' : ''} ${col ? 'has-color' : ''} ${compact ? 'no-title' : ''}" data-id="${e.id}"${col ? ` style="--c:${col.v}"` : ''}>
      <header class="entry-head">
        ${showChar ? '' : HANDLE}
        <button class="pin ${e.pinned ? 'on' : ''}" data-act="pin" data-id="${e.id}" title="ピン留め（上に固定）">★</button>
        <div class="entry-title">
          ${showChar ? owner : ''}
          ${headMain}
        </div>
        <button class="btn ghost sm" data-act="edit-entry" data-id="${e.id}">編集</button>
      </header>
      ${compact ? '' : recipeHtml}
      ${fins.length ? `<div class="finishers">${fins.map(x => `<div class="fin">
          <span class="fin-route">${fmtRecipe(x.route, g)}</span>
          <span class="fin-num">${x.damage ? `<b>${esc(x.damage)}</b>` : ''}</span>
          <span class="fin-num">${x.meter ? esc(x.meter) : ''}</span>
          <span class="fin-note">${esc(x.note)}</span></div>`).join('')}</div>` : ''}
      ${compact ? '' : metaHtml}
      ${bodyInHead ? '' : bodyHtml}
      ${e.links.length ? `<div class="links">${renderLinks(e.links)}</div>` : ''}
      ${e.tags.length ? `<div class="tags">${e.tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
    </article>`;
  }

  // ---------- モーダル ----------
  const modal = $('#modal');
  const modalBody = $('#modalBody');
  function openModal(html, onMount) {
    modalBody.innerHTML = html;
    modal.hidden = false;
    document.body.classList.add('modal-open');
    if (onMount) onMount(modalBody);
    const f = modalBody.querySelector('input:not([type=radio]),textarea');
    if (f) setTimeout(() => f.focus(), 30);
  }
  let modalCleanup = null;
  function closeModal() {
    if (modalCleanup) { modalCleanup(); modalCleanup = null; }
    const wasConflict = !!$('#conflictForm', modalBody);
    modal.hidden = true;
    modalBody.innerHTML = '';
    document.body.classList.remove('modal-open');
    // 編集中で待たせていた同期を再開（「どちらを残すか」を閉じたときは除く）
    if (!wasConflict && (syncState.s === 'later' || syncState.s === 'conflict')) setTimeout(syncNow, 0);
  }
  modal.addEventListener('mousedown', e => { if (e.target === modal) closeModal(); });
  modal.addEventListener('click', e => { if (e.target.closest('[data-act="close"]')) closeModal(); });
  modal.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { const f = modalBody.querySelector('form'); if (f) { e.preventDefault(); f.requestSubmit(); } }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  const footer = (delAct) => `<footer class="modal-foot">
    ${delAct ? `<button type="button" class="btn ghost danger" data-act="${delAct}">削除</button>` : ''}
    <span class="spacer"></span>
    <button type="button" class="btn ghost" data-act="close">キャンセル</button>
    <button type="submit" class="btn primary">保存</button></footer>`;

  const joinersText = js => (js || []).map(j => `${j.sym} ${j.name}`.trim()).join('\n');
  function parseJoiners(text) {
    const seen = new Set();
    return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const [sym, ...rest] = l.split(/\s+/);
      return { sym, name: rest.join(' ') };
    }).filter(j => j.sym && !seen.has(j.sym) && seen.add(j.sym));
  }
  function openGameEditor(g) {
    const v = k => esc(g ? (g[k] || []).join(' ') : (k === 'moveCats' ? DEFAULT_CATS.join(' ') : ''));
    openModal(`<form class="editor" id="gameForm">
      <h2>${g ? 'ゲーム設定' : 'ゲームを追加'}</h2>
      <label class="field"><span>ゲーム名</span><input name="name" required value="${esc(g && g.name)}" placeholder="例：ストリートファイター6"></label>
      <div class="field"><span>プリセット（押すと下の項目に入力されます）</span>
        <div class="suggest">${PRESETS.map((p, i) => `<button type="button" class="chip sm" data-preset="${i}">${esc(p.label)}</button>`).join('')}</div>
      </div>
      <label class="field"><span>ボタン（スペース区切り）</span>
        <input name="buttons" value="${v('buttons')}" placeholder="例：LP MP HP LK MK HK DR DI ／ 射 格 特射 特格 BD">
        <small class="hint">コンボ入力パレットの「通常技」の段に並びます（空欄なら表示しません）。</small></label>
      <label class="field"><span>技の強度区分（スペース区切り・不要なら空欄）</span>
        <input name="strengths" value="${v('strengths')}" placeholder="例：弱 中 強 OD">
        <small class="hint">技を登録するとき、どの強度があるかをチェックで選べるようになります。</small></label>
      <label class="field"><span>技の分類（スペース区切り・この順で表示）</span>
        <input name="moveCats" value="${v('moveCats')}" placeholder="例：通常技 特殊技 必殺技 SA"></label>
      <label class="field"><span>コンボのつなぎ記号（1行に「記号 意味」・1行目が標準）</span>
        <textarea name="joiners" rows="3" class="mono" placeholder="→ キャンセル&#10;> ステップ&#10;≫ BD">${esc(joinersText(g ? g.joiners : PRESETS[0].joiners))}</textarea>
        <small class="hint">コンボ入力のボタンになり、表示では記号ごとに色分けされます。パーツを続けて押したときは1行目の記号が自動で入ります。</small></label>
      ${footer()}</form>`, root => {
      const form = $('#gameForm', root);
      form.addEventListener('click', ev => {
        const b = ev.target.closest('[data-preset]'); if (!b) return;
        const p = PRESETS[+b.dataset.preset];
        form.elements.buttons.value = p.buttons.join(' ');
        form.elements.strengths.value = p.strengths.join(' ');
        form.elements.moveCats.value = p.moveCats.join(' ');
        form.elements.joiners.value = joinersText(p.joiners);
      });
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const f = new FormData(form);
        const name = String(f.get('name')).trim();
        if (!name) return;
        const joiners = parseJoiners(f.get('joiners'));
        const data = { name, buttons: parseTags(f.get('buttons')), strengths: parseTags(f.get('strengths')), moveCats: parseTags(f.get('moveCats')),
          joiners: joiners.length ? joiners : PRESETS[0].joiners.map(j => ({ ...j })) };
        let target = g;
        if (g) Object.assign(g, data); else { target = { id: uid(), charTags: [], entryTags: [], ...data }; state.games.push(target); }
        save(); closeModal(); go('#/g/' + target.id); toast('保存しました');
      });
    });
  }

  function deleteGame(g) {
    const chars = state.characters.filter(c => c.gameId === g.id);
    const ids = new Set(chars.map(c => c.id)); ids.add(gameKey(g.id));
    const n = state.entries.filter(e => ids.has(e.charId)).length;
    if (!confirm(`「${g.name}」を削除しますか？\nキャラ ${chars.length} 体とメモ ${n} 件もすべて削除され、元に戻せません。`)) return;
    state.games = state.games.filter(x => x.id !== g.id);
    state.characters = state.characters.filter(c => c.gameId !== g.id);
    state.entries = state.entries.filter(e => !ids.has(e.charId));
    state.battles = state.battles.filter(b => b.gameId !== g.id);
    state.actStats = state.actStats.filter(s => s.gameId !== g.id);
    if (ui.lastGame === g.id) { ui.lastGame = null; saveUi(); }
    save(); location.hash = ''; render(); toast('削除しました');
  }

  function openCharEditor(gameId, c) {
    openModal(`<form class="editor" id="charForm">
      <h2>${c ? 'キャラを編集' : 'キャラを追加'}</h2>
      ${c
        ? `<label class="field"><span>キャラ名</span><input name="name" required value="${esc(c.name)}"></label>`
        : `<label class="field"><span>キャラ名（改行で区切ると複数まとめて追加）</span><textarea name="name" rows="4" required placeholder="リュウ&#10;ケン&#10;春麗"></textarea></label>`}
      <div class="field"><span>タグ（任意・スペース区切り）</span>
        <input name="ctags" value="${esc(c ? (c.tags || []).join(' ') : '')}" placeholder="例：3コスト 格闘機">
        <div class="suggest" id="ctagPick"></div>
        ${c ? '' : '<small class="hint">まとめて追加した場合は全員に同じタグが付きます。</small>'}
      </div>
      <div class="field"><span>キャラ画像（任意）</span>
        <div class="img-edit">
          <div class="img-stage" id="imgStage" tabindex="0" title="ドラッグで位置調整 / ホイールで拡大">
            <canvas id="imgCanvas" width="${IMG_STAGE}" height="${IMG_STAGE}"></canvas>
            <div class="img-empty" id="imgEmpty">画像をドロップ<br>または<br>Ctrl+V で貼り付け</div>
          </div>
          <div class="img-ctrl">
            <button type="button" class="btn ghost sm" data-act="pick-img">画像を選択…</button>
            <input type="file" id="imgFile" accept="image/*" hidden>
            <label class="zoom" id="imgZoomWrap">拡大<input type="range" id="imgZoom" min="1" max="4" step="0.01" value="1"></label>
            <button type="button" class="btn ghost sm danger" data-act="clear-img" id="imgClear">画像を外す</button>
            <small class="hint">画像をドラッグして表示位置を調整できます。${c ? '' : '<br>複数キャラをまとめて追加するときは画像は登録されません。'}</small>
          </div>
        </div>
      </div>
      <div class="field"><span>キャラ全体のメモ（任意）</span>${RICH_BAR}<textarea name="memo" rows="4" class="rich" placeholder="キャラの特徴、全体的な方針など">${esc(c && c.memo)}</textarea></div>
      ${footer(c ? 'delete-char' : '')}</form>`, root => {
      const form = $('#charForm', root);
      setupRich(form);
      const imgEd = setupImageEditor(root, c && c.image);
      const game = gameById(c ? c.gameId : gameId);
      tagPicker(form.elements.ctags, $('#ctagPick', root), [...tagDict(game, 'char')]);
      form.addEventListener('click', ev => {
        if (!ev.target.closest('[data-act="delete-char"]')) return;
        const n = state.entries.filter(e => e.charId === c.id).length;
        if (!confirm(`「${c.name}」を削除しますか？\nメモ ${n} 件も削除され、元に戻せません。`)) return;
        state.characters = state.characters.filter(x => x.id !== c.id);
        state.entries = state.entries.filter(e => e.charId !== c.id);
        save(); closeModal(); go('#/g/' + c.gameId); toast('削除しました');
      });
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const f = new FormData(form);
        const memo = String(f.get('memo') || '').trimEnd();
        const image = imgEd.result();
        const tags = parseTags(f.get('ctags'));
        learnTags(game, 'char', tags);
        if (c) {
          const name = String(f.get('name')).trim(); if (!name) return;
          c.name = name; c.memo = memo; c.image = image; c.tags = tags; save(); closeModal(); render(); toast('保存しました'); return;
        }
        const existing = new Set(charsOf(gameId).map(x => x.name));
        const names = [...new Set(String(f.get('name')).split(/\r?\n/).map(s => s.trim()).filter(Boolean))].filter(n => !existing.has(n));
        if (!names.length) { toast('追加するキャラがありません（同名キャラは追加されません）'); return; }
        const single = names.length === 1;
        let next = Math.max(-1, ...state.characters.filter(x => x.gameId === gameId).map(x => x.order)) + 1;
        names.forEach(name => state.characters.push({ id: uid(), gameId, name, memo: single ? memo : '', image: single ? image : '', tags: [...tags], order: next++ }));
        save(); closeModal(); render(); toast(`${names.length}体追加しました`);
      });
    });
  }

  // ---------- タグ管理（ゲームごとの候補） ----------
  function openTagManager(g, startKind) {
    const KINDS = { char: 'キャラのタグ', entry: 'メモのタグ' };
    const items = kind => kind === 'char' ? state.characters.filter(c => c.gameId === g.id) : entriesOfGame(g.id);
    const usage = (kind, t) => items(kind).filter(x => x.tags.includes(t)).length;
    const work = {
      char: tagDict(g, 'char').map(t => ({ id: uid(), orig: t, name: t })),
      entry: tagDict(g, 'entry').map(t => ({ id: uid(), orig: t, name: t }))
    };
    let kind = startKind;

    openModal(`<form class="editor" id="tagForm">
      <h2>タグ管理 <span class="muted">${esc(g.name)}</span></h2>
      <div class="seg">${Object.entries(KINDS).map(([k, v]) =>
        `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
      <p class="hint">ここに登録したタグが、入力画面の候補として表示されます。並び順は一覧の絞り込みや「タグでまとめる」の順番にも使われます。<br>名前を変えると、そのタグが付いた項目もすべて書き換わります。</p>
      <div class="tm-list" id="tmList"></div>
      <div class="tm-add">
        <input id="tmNew" placeholder="新しいタグ（スペース区切りで複数可）">
        <button type="button" class="btn ghost sm" data-act="tm-add">追加</button>
      </div>
      ${footer()}
    </form>`, root => {
      const form = $('#tagForm', root);
      const list = $('#tmList', root);
      const paint = () => {
        const rows = work[kind];
        list.innerHTML = rows.length ? rows.map((r, i) => `<div class="tm-row" data-id="${r.id}">
            ${HANDLE}
            <input data-i="${i}" value="${esc(r.name)}" aria-label="タグ名">
            <span class="tm-count">${r.orig ? usage(kind, r.orig) : 0}件</span>
            <button type="button" class="icon-btn" data-mv="-1" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button>
            <button type="button" class="icon-btn" data-mv="1" data-i="${i}" ${i === rows.length - 1 ? 'disabled' : ''} aria-label="下へ">▼</button>
            <button type="button" class="icon-btn" data-rm="${i}" aria-label="削除">✕</button>
          </div>`).join('') : '<p class="empty">タグはまだありません</p>';
      };
      paint();
      makeSortable(list, '.tm-row', ids => {
        const byId = new Map(work[kind].map(r => [r.id, r]));
        work[kind] = ids.map(id => byId.get(id));
        paint();
      });

      form.addEventListener('change', e => { if (e.target.name === 'kind') { kind = e.target.value; paint(); } });
      list.addEventListener('input', e => { const i = e.target.dataset.i; if (i != null) work[kind][+i].name = e.target.value; });
      const addNew = () => {
        const inp = $('#tmNew', root);
        const have = new Set(work[kind].map(r => r.name.trim()));
        parseTags(inp.value).forEach(t => { if (!have.has(t)) { work[kind].push({ id: uid(), orig: null, name: t }); have.add(t); } });
        inp.value = ''; paint(); inp.focus();
      };
      $('#tmNew', root).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); addNew(); } });
      form.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        const rows = work[kind];
        if (b.dataset.act === 'tm-add') addNew();
        if (b.dataset.mv) {
          const i = +b.dataset.i, j = i + +b.dataset.mv;
          if (j >= 0 && j < rows.length) { [rows[i], rows[j]] = [rows[j], rows[i]]; paint(); }
        }
        if (b.dataset.rm != null) { rows.splice(+b.dataset.rm, 1); paint(); }
      });

      form.addEventListener('submit', e => {
        e.preventDefault();
        // 削除されるタグが使用中なら確認
        const plan = {};
        const warn = [];
        for (const k of Object.keys(KINDS)) {
          const rows = work[k].map(r => ({ orig: r.orig, name: parseTags(r.name)[0] || '' }));
          const kept = new Map(rows.filter(r => r.orig && r.name).map(r => [r.orig, r.name]));
          const removed = tagDict(g, k).filter(t => !kept.has(t));
          removed.forEach(t => { const n = usage(k, t); if (n) warn.push(`「${t}」（${n}件）`); });
          plan[k] = { kept, removed: new Set(removed), dict: [...new Set(rows.map(r => r.name).filter(Boolean))] };
        }
        if (warn.length && !confirm(`次のタグを削除します。付いている項目からも外れます。\n${warn.join('\n')}\nよろしいですか？`)) return;
        for (const k of Object.keys(KINDS)) {
          const { kept, removed, dict } = plan[k];
          items(k).forEach(x => {
            x.tags = [...new Set(x.tags.map(t => removed.has(t) ? '' : (kept.get(t) || t)).filter(Boolean))];
          });
          g[TAGKEY[k]] = dict;
        }
        save(); closeModal(); render(); toast('タグを保存しました');
      });
    });
  }

  // ---------- キャラ画像エディタ（正方形トリミング） ----------
  const IMG_STAGE = 320; // 編集用キャンバス
  const IMG_OUT = 192;   // 保存サイズ（約10KB前後のJPEG）

  function setupImageEditor(root, initialSrc) {
    const stage = $('#imgStage', root), canvas = $('#imgCanvas', root), ctx = canvas.getContext('2d');
    const empty = $('#imgEmpty', root), zoomEl = $('#imgZoom', root), fileEl = $('#imgFile', root);
    const st = { img: null, zoom: 1, ox: 0, oy: 0, changed: false, src: isImg(initialSrc) ? initialSrc : '' };

    function geom(size) {
      const { img } = st; const k = size / IMG_STAGE;
      const base = Math.max(IMG_STAGE / img.naturalWidth, IMG_STAGE / img.naturalHeight);
      const dw = img.naturalWidth * base * st.zoom, dh = img.naturalHeight * base * st.zoom;
      st.ox = Math.max(-(dw - IMG_STAGE) / 2, Math.min((dw - IMG_STAGE) / 2, st.ox));
      st.oy = Math.max(-(dh - IMG_STAGE) / 2, Math.min((dh - IMG_STAGE) / 2, st.oy));
      return [((IMG_STAGE - dw) / 2 + st.ox) * k, ((IMG_STAGE - dh) / 2 + st.oy) * k, dw * k, dh * k];
    }
    function draw() {
      ctx.clearRect(0, 0, IMG_STAGE, IMG_STAGE);
      const has = !!st.img;
      empty.hidden = has;
      stage.classList.toggle('has-img', has);
      $('#imgZoomWrap', root).hidden = !has;
      $('#imgClear', root).hidden = !has;
      if (!has) return;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(st.img, ...geom(IMG_STAGE));
    }
    function setImage(src, { fresh }) {
      const im = new Image();
      im.onload = () => {
        st.img = im; st.zoom = 1; zoomEl.value = 1; st.ox = 0;
        // 縦長の画像は顔が入りやすいよう上寄せで開始
        st.oy = fresh ? 1e6 : 0;
        st.changed = fresh;
        draw();
      };
      im.onerror = () => toast('画像を読み込めませんでした');
      im.src = src;
    }
    function loadFile(file) {
      if (!file || !/^image\//.test(file.type)) { toast('画像ファイルを選んでください'); return; }
      const reader = new FileReader();
      reader.onload = () => setImage(reader.result, { fresh: true });
      reader.readAsDataURL(file);
    }
    if (st.src) setImage(st.src, { fresh: false }); else draw();

    stage.closest('form').addEventListener('click', e => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      if (a.dataset.act === 'pick-img') fileEl.click();
      if (a.dataset.act === 'clear-img') { st.img = null; st.changed = true; draw(); }
    });
    stage.addEventListener('click', () => { if (!st.img) fileEl.click(); });
    fileEl.addEventListener('change', () => { loadFile(fileEl.files[0]); fileEl.value = ''; });
    zoomEl.addEventListener('input', () => { st.zoom = +zoomEl.value; st.changed = true; draw(); });

    // ドラッグで位置調整
    let drag = null;
    stage.addEventListener('pointerdown', e => {
      if (!st.img) return;
      drag = { x: e.clientX, y: e.clientY, ox: st.ox, oy: st.oy, k: IMG_STAGE / stage.clientWidth };
      stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) return;
      st.ox = drag.ox + (e.clientX - drag.x) * drag.k;
      st.oy = drag.oy + (e.clientY - drag.y) * drag.k;
      st.changed = true; draw();
    });
    const endDrag = () => { drag = null; stage.classList.remove('dragging'); };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', e => {
      if (!st.img) return;
      e.preventDefault();
      st.zoom = Math.max(1, Math.min(4, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
      zoomEl.value = st.zoom; st.changed = true; draw();
    }, { passive: false });

    // ドラッグ＆ドロップ
    stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('over'));
    stage.addEventListener('drop', e => {
      e.preventDefault(); stage.classList.remove('over');
      loadFile(e.dataTransfer.files[0]);
    });

    // Ctrl+V で貼り付け（モーダルが開いている間だけ）
    const onPaste = e => {
      const item = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      loadFile(item.getAsFile());
    };
    document.addEventListener('paste', onPaste);
    modalCleanup = () => document.removeEventListener('paste', onPaste);

    return {
      result() {
        if (!st.img) return '';
        if (!st.changed) return st.src;
        const out = document.createElement('canvas');
        out.width = out.height = IMG_OUT;
        const o = out.getContext('2d');
        o.fillStyle = '#20242f'; o.fillRect(0, 0, IMG_OUT, IMG_OUT); // 透過PNGの背景
        o.imageSmoothingQuality = 'high';
        o.drawImage(st.img, ...geom(IMG_OUT));
        return out.toDataURL('image/jpeg', 0.86);
      }
    };
  }

  // ---------- コンボルートの入力パレット ----------
  const DIRS = ['2', '3', '6', '4', 'J', '垂直J', '前J', '後J'];
  // このキャラのコンボで使われているパーツ（多い順）
  function learnedParts(c, g, except) {
    const split = new RegExp(`\\s*(?:${sepSource(g)}|\\n)\\s*`);
    const count = new Map();
    state.entries.filter(e => e.charId === c.id && e.type === 'combo' && e !== except).forEach(e => {
      [e.recipe, ...(e.finishers || []).map(x => x.route)].forEach(r =>
        String(r || '').split(split).map(s => s.trim()).filter(Boolean).forEach(p => count.set(p, (count.get(p) || 0) + 1)));
    });
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 40);
  }
  function setupRoutePalette(form, box, c, g, entry) {
    let target = form.elements.recipe;        // 最後に触ったルート欄に入力する
    let dir = '', prefix = '', openMove = null;
    const joiners = joinersOf(g);
    const SEP = sepSource(g);
    const ROUTE_END = new RegExp(`(?:${SEP}|\\n)\\s*$`);
    const LAST_PART = new RegExp(`^(.*?)(?:\\s*(?:${SEP}|\\n)\\s*)?((?:(?!${SEP}|\\n).)*)$`, 's');
    form.addEventListener('focusin', ev => {
      if (ev.target.matches('.route-input')) { target = ev.target; markTarget(); }
    });
    const markTarget = () => {
      form.querySelectorAll('.route-input').forEach(el => el.classList.toggle('pal-target', el === target));
      const lbl = box.querySelector('.pal-to');
      if (lbl) lbl.textContent = target === form.elements.recipe ? 'レシピ' : '締め';
    };
    const parts = learnedParts(c, g, entry);
    const moves = c.moves || [];
    const strs = (g && g.strengths) || [];
    const btns = (g && g.buttons) || [];
    const chip = (label, attrs, on) => `<button type="button" class="pchip ${on ? 'on' : ''}" ${attrs}>${esc(label)}</button>`;
    const paint = () => {
      const mv = openMove && moves.find(m => m.id === openMove);
      box.innerHTML = `
        <div class="pal-row pal-ops"><span class="pal-lbl">入力先：<b class="pal-to"></b></span>
          ${chip('↶ 1つ戻す', 'data-pal="undo"')}
          ${btns.length ? chip('(CR)', 'data-pal="prefix" data-v="(CR)"', prefix === '(CR)') : ''}
          <small class="muted">${prefix ? `次のパーツの前に「${esc(prefix)}」を付けます` : `パーツを続けて押すと「${esc(joiners[0].sym)}」が自動で入ります`}</small>
        </div>
        <div class="pal-row"><span class="pal-lbl">つなぎ</span>${joiners.map((j, i) =>
          `<button type="button" class="pchip join j${Math.min(i, 4)}" data-pal="join" data-v="${esc(j.sym)}"><b>${esc(j.sym)}</b>${j.name ? ` ${esc(j.name)}` : ''}</button>`).join('')}</div>
        ${parts.length ? `<div class="pal-row"><span class="pal-lbl">よく使う</span>${parts.map(p => chip(p, `data-pal="part" data-v="${esc(p)}"`)).join('')}</div>` : ''}
        ${moves.length ? `<div class="pal-row"><span class="pal-lbl">技リスト</span>${moves.map(m =>
          chip(m.short || m.name, `data-pal="move" data-id="${m.id}" title="${esc(m.name)} ${esc(m.cmd)}"`, m.id === openMove)).join('')}</div>
          ${mv ? `<div class="pal-row pal-sub"><span class="pal-lbl">${esc(mv.short || mv.name)}の強度</span>${
            strs.filter(s => mv.strengths.includes(s)).map(s => chip(s, `data-pal="str" data-v="${esc(s)}"`)).join('')}</div>` : ''}` : ''}
        ${btns.length ? `<div class="pal-row"><span class="pal-lbl">通常技</span>
          ${DIRS.map(d => chip(d, `data-pal="dir" data-v="${esc(d)}"`, dir === d)).join('')}<span class="pal-gap"></span>
          ${btns.map(b => chip(dir + b, `data-pal="btn" data-v="${esc(b)}"`)).join('')}</div>` : ''}
        ${!parts.length && !moves.length && !btns.length ? '<small class="hint">ここにはこのキャラの既存コンボの部品・技リスト・ボタンが並びます。</small>' : ''}`;
      markTarget();
    };
    const insert = part => {
      const el = target;
      const cur = el.value.replace(/[ \t]+$/, '');
      const sep = !cur || ROUTE_END.test(cur) ? '' : joiners[0].sym;
      el.value = cur + sep + prefix + part;
      prefix = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // つなぎ記号を末尾に置く（すでに記号で終わっていれば差し替え）
    const putJoiner = sym => {
      const el = target;
      const cur = el.value.replace(/\s+$/, '').replace(new RegExp(`\\s*(?:${SEP})$`), '');
      if (!cur) return;
      el.value = cur + sym;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    box.addEventListener('mousedown', ev => { if (ev.target.closest('.pchip')) ev.preventDefault(); }); // 入力欄のフォーカスを奪わない
    box.addEventListener('click', ev => {
      const b = ev.target.closest('[data-pal]'); if (!b) return;
      const k = b.dataset.pal, v = b.dataset.v;
      if (k === 'part') insert(v);
      else if (k === 'move') {
        const m = moves.find(x => x.id === b.dataset.id);
        const avail = strs.filter(s => m.strengths.includes(s));
        if (avail.length) openMove = openMove === m.id ? null : m.id;
        else { insert(m.short || m.name); openMove = null; }
      } else if (k === 'str') {
        const m = moves.find(x => x.id === openMove);
        insert(v + (m.short || m.name)); openMove = null;
      } else if (k === 'dir') dir = dir === v ? '' : v;
      else if (k === 'btn') { insert(dir + v); dir = ''; }
      else if (k === 'join') putJoiner(v);
      else if (k === 'prefix') prefix = prefix === v ? '' : v;
      else if (k === 'undo') {
        // 末尾が記号ならその記号だけ、そうでなければ最後のパーツ（と直前の記号）を消す
        const ps = target.value.replace(/\s+$/, '');
        const endSep = ps.match(new RegExp(`\\s*(?:${SEP})$`));
        if (endSep) target.value = ps.slice(0, endSep.index);
        else { const m = ps.match(LAST_PART); target.value = m ? m[1] : ''; }
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      paint();
    });
    paint();
  }

  function openEntryEditor(charId, type, entry) {
    const e = entry || { type, title: '', recipe: '', damage: '', meter: '', body: '', tags: [], links: [] };
    const forGame = isGameKey(charId);
    openModal(`<form class="editor" id="entryForm">
      <h2>${entry ? 'メモを編集' : 'メモを追加'}${forGame ? ` <span class="muted">${TYPE_LABEL[SYS]}</span>` : ''}</h2>
      ${forGame ? `<input type="hidden" name="type" value="${SYS}">` : `<div class="seg">${Object.entries(TYPES).map(([k, v]) =>
        `<label class="t-${k}"><input type="radio" name="type" value="${k}" ${e.type === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>`}
      <label class="field"><span>タイトル（任意・空欄ならカードを小さく表示）</span><input name="title" value="${esc(e.title)}" placeholder="${forGame ? '例：覚醒の仕様 / 3コストの立ち回り' : '例：画面端 / カウンターヒット時'}"></label>
      <div class="combo-only">
        <label class="field"><span>レシピ<small class="muted">（締め分岐がある場合は共通部分まで）</small></span><textarea name="recipe" rows="2" class="mono route-input" placeholder="例：2MK → DR 5MP → 5HP → 236HP">${esc(e.recipe)}</textarea></label>
        <div class="palette" id="routePalette"></div>
        <div class="row2">
          <label class="field"><span>ダメージ</span><input name="damage" value="${esc(e.damage)}" placeholder="例：2400"></label>
          <label class="field"><span>ゲージ消費</span><input name="meter" value="${esc(e.meter)}" placeholder="例：D2 / SA1"></label>
        </div>
        <div class="field"><span>締め分岐（共通ルートのあとの締めが複数あるとき）</span>
          <div id="finRows" class="fin-rows"></div>
          <button type="button" class="btn ghost sm" data-act="add-fin">＋ 締めを追加</button>
        </div>
      </div>
      <div class="field"><span>ラインの色</span>
        <div class="swatches">
          <label class="swatch sw-default" title="標準（種類の色）"><input type="radio" name="color" value="" ${!COLORS[e.color] ? 'checked' : ''}><span>標準</span></label>
          ${Object.entries(COLORS).map(([k, c]) =>
            `<label class="swatch" title="${c.name}" style="--c:${c.v}"><input type="radio" name="color" value="${k}" ${e.color === k ? 'checked' : ''}><span></span></label>`).join('')}
        </div>
      </div>
      <div class="field"><span>メモ</span>${RICH_BAR}<textarea name="body" rows="6" class="rich" placeholder="状況、注意点、フレームなど">${esc(e.body)}</textarea></div>
      <div class="field"><span>タグ（候補を押すか、スペース区切りで入力）</span>
        <input name="tags" value="${esc(e.tags.join(' '))}" placeholder="確反 画面端 対空">
        <div class="suggest" id="etagPick"></div>
      </div>
      <div class="field"><span>リンク（YouTube・Webサイト）</span>
        <div id="linkRows" class="link-rows"></div>
        <button type="button" class="btn ghost sm" data-act="add-link">＋ リンクを追加</button>
        <small class="hint">YouTubeは「共有」→「開始位置」を付けたURLにすると、その秒数から再生されます。</small>
      </div>
      <footer class="modal-foot">
        ${entry ? `<button type="button" class="btn ghost danger" data-act="delete-entry">削除</button>
          <button type="button" class="btn ghost" data-act="dup-entry" title="保存済みの内容をコピーして新しいメモを作ります">複製</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="close">キャンセル</button>
        <button type="submit" class="btn primary">保存</button></footer>
    </form>`, root => {
      const form = $('#entryForm', root);
      const rows = $('#linkRows', root);
      const finRows = $('#finRows', root);
      setupRich(form);
      const addFin = (x = {}) => {
        const d = document.createElement('div');
        d.className = 'fin-row';
        d.innerHTML = `<input class="f-route mono route-input" placeholder="締め（例：SA3）" value="${esc(x.route)}">
          <input class="f-dmg" placeholder="ダメージ" value="${esc(x.damage)}">
          <input class="f-meter" placeholder="ゲージ" value="${esc(x.meter)}">
          <input class="f-note" placeholder="ひとこと（任意）" value="${esc(x.note)}">
          <button type="button" class="icon-btn" data-act="rm-fin" aria-label="この締めを削除">✕</button>`;
        finRows.appendChild(d);
        return d;
      };
      (e.finishers || []).forEach(x => addFin(x));
      const addRow = (l = {}) => {
        const d = document.createElement('div');
        d.className = 'link-row';
        d.innerHTML = `<input class="l-url" type="text" inputmode="url" placeholder="https://www.youtube.com/watch?v=..." value="${esc(l.url)}">
          <input class="l-label" placeholder="ラベル（任意）" value="${esc(l.label)}">
          <button type="button" class="icon-btn" data-act="rm-link" aria-label="このリンクを削除">✕</button>`;
        rows.appendChild(d);
        return d;
      };
      (e.links.length ? e.links : [{}]).forEach(l => addRow(l));
      const ch = charById(charId);
      const game = gameOfOwner(charId);
      tagPicker(form.elements.tags, $('#etagPick', root), game ? [...tagDict(game, 'entry')] : []);
      const sync = () => form.classList.toggle('is-combo', !forGame && form.elements.type.value === 'combo');
      form.addEventListener('change', sync); sync();
      if (ch) setupRoutePalette(form, $('#routePalette', root), ch, game, entry);

      form.addEventListener('click', ev => {
        const a = ev.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'add-link') addRow().querySelector('input').focus();
        if (a.dataset.act === 'rm-link') a.closest('.link-row').remove();
        if (a.dataset.act === 'add-fin') addFin().querySelector('input').focus();
        if (a.dataset.act === 'rm-fin') a.closest('.fin-row').remove();
        if (a.dataset.act === 'dup-entry') {
          const copy = JSON.parse(JSON.stringify(entry));
          Object.assign(copy, { id: uid(), title: entry.title ? entry.title + '（コピー）' : '', pinned: false, order: entry.order + 0.5, updatedAt: Date.now() });
          copy.finishers.forEach(x => { x.id = uid(); });
          state.entries.push(copy);
          // order を整数に振り直す（並び順はそのまま）
          sortEntries(state.entries.filter(x => x.charId === copy.charId && x.type === copy.type)).forEach((x, i) => { x.order = i; });
          save(); closeModal(); render();
          toast('複製しました（保存前の変更はコピーされません）');
          openEntryEditor(charId, copy.type, copy);
          return;
        }
        if (a.dataset.act === 'delete-entry' && confirm('このメモを削除しますか？元に戻せません。')) {
          state.entries = state.entries.filter(x => x.id !== entry.id);
          save(); closeModal(); render(); toast('削除しました');
        }
      });

      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const f = new FormData(form);
        const t = f.get('type');
        const recipe = t === 'combo' ? String(f.get('recipe')).trim() : '';
        const body = String(f.get('body')).trimEnd();
        const title = String(f.get('title')).trim(); // タイトルは任意
        const hasFin = t === 'combo' && [...finRows.querySelectorAll('.fin-row input')].some(i => i.value.trim());
        if (!title && !recipe && !body.trim() && !hasFin) { toast('タイトル・レシピ・メモのどれかを入力してください'); return; }
        const links = [...rows.querySelectorAll('.link-row')]
          .map(r => ({ url: normUrl(r.querySelector('.l-url').value), label: r.querySelector('.l-label').value.trim() }))
          .filter(l => l.url);
        const finishers = t === 'combo' ? [...finRows.querySelectorAll('.fin-row')].map(r => ({
          id: uid(), route: r.querySelector('.f-route').value.trim(), damage: r.querySelector('.f-dmg').value.trim(),
          meter: r.querySelector('.f-meter').value.trim(), note: r.querySelector('.f-note').value.trim()
        })).filter(x => x.route || x.damage || x.meter || x.note) : [];
        const data = {
          type: t, title, recipe, finishers,
          damage: t === 'combo' ? String(f.get('damage')).trim() : '',
          meter: t === 'combo' ? String(f.get('meter')).trim() : '',
          body, tags: parseTags(f.get('tags')), links, color: COLORS[f.get('color')] ? f.get('color') : '', updatedAt: Date.now()
        };
        learnTags(game, 'entry', data.tags);
        if (entry) {
          if (entry.type !== data.type) data.order = topOrder(charId, data.type);
          Object.assign(entry, data);
        } else state.entries.push({ id: uid(), charId, pinned: false, order: topOrder(charId, data.type), ...data });
        save(); closeModal();
        const r = route();
        if (r.view === 'c' && (TYPES[r.tab] ? r.tab : FIRST_TAB) !== t) go(`#/c/${charId}/${t}`); else render();
        toast('保存しました');
      });
    });
  }

  // ---------- イベント ----------
  main.addEventListener('click', ev => {
    const a = ev.target.closest('[data-act]'); if (!a) return;
    const r = route();
    const act = a.dataset.act;
    if (act === 'menu') return toggleSidebar(true);
    if (act === 'add-game') return openGameEditor(null);
    if (act === 'tag-manager') {
      const g = r.view === 'c' ? gameById((charById(r.id) || {}).gameId) : gameById(r.id);
      return g && openTagManager(g, r.view === 'c' || r.tab === SYS ? 'entry' : 'char');
    }
    if (act === 'battles') {
      const g = r.view === 'c' ? gameById((charById(r.id) || {}).gameId) : gameById(r.id);
      if (g) { ui.battleGame = g.id; saveUi(); openBattleManager(g); }
      return;
    }
    if (act === 'rename-game') return openGameEditor(gameById(r.id));
    if (act === 'delete-game') return deleteGame(gameById(r.id));
    if (act === 'add-char') return openCharEditor(r.id, null);
    if (act === 'edit-char') return openCharEditor(null, charById(r.id));
    if (act === 'add-move') return openMoveEditor(charById(r.id), null);
    if (act === 'paste-moves') return openMovePaste(charById(r.id));
    if (act === 'edit-move') { const c = charById(r.id); const m = c && c.moves.find(x => x.id === a.dataset.id); if (m) openMoveEditor(c, m); return; }
    if (act === 'add-entry') return openEntryEditor(r.view === 'g' ? gameKey(r.id) : r.id, a.dataset.type, null);
    if (act === 'edit-entry') { const e = state.entries.find(x => x.id === a.dataset.id); if (e) openEntryEditor(e.charId, e.type, e); return; }
    if (act === 'pin') { const e = state.entries.find(x => x.id === a.dataset.id); if (e) { e.pinned = !e.pinned; save(); r.view === 'g' && r.tab !== SYS ? renderGameBody(gameById(r.id)) : render(); } return; }
    if (act === 'tag') { charView.tag = a.dataset.tag; render(); return; }
    if (act === 'color') { const k = a.dataset.color; charView.color = charView.color === k ? '' : k; render(); return; }
    if (act === 'ctag') {
      const t = a.dataset.tag;
      if (!t) gameView.tags = [];
      else gameView.tags = gameView.tags.includes(t) ? gameView.tags.filter(x => x !== t) : [...gameView.tags, t];
      renderGameBody(gameById(r.id)); return;
    }
    if (act === 'play') {
      const box = a.closest('.yt');
      const params = new URLSearchParams({ autoplay: '1', rel: '0' });
      if (+box.dataset.start) params.set('start', box.dataset.start);
      const f = document.createElement('iframe');
      f.src = `https://www.youtube-nocookie.com/embed/${box.dataset.yt}?${params}`;
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.className = 'yt-frame';
      a.replaceWith(f);
    }
  });

  function toggleSidebar(open) { document.body.classList.toggle('side-open', open); }
  $('#scrim').addEventListener('click', () => toggleSidebar(false));
  $('#gameList').addEventListener('click', () => toggleSidebar(false));
  $('#addGameBtn').addEventListener('click', () => { toggleSidebar(false); openGameEditor(null); });

  // バックアップ
  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `fgnotes-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('書き出しました');
  });
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async ev => {
    const file = ev.target.files[0]; ev.target.value = '';
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!d || !Array.isArray(d.games)) throw new Error('FG Notesのデータではありません');
      const n = normalize(d);
      if (!confirm(`読み込むデータ：ゲーム ${n.games.length} / キャラ ${n.characters.length} / メモ ${n.entries.length}\n現在のデータはすべて置き換えられます。よろしいですか？`)) return;
      state = n; save(); toggleSidebar(false); location.hash = ''; render(); toast('読み込みました');
    } catch (e) { toast('読み込みに失敗しました: ' + e.message); }
  });

  // ショートカット: / で検索
  document.addEventListener('keydown', e => {
    if (e.key === '/' && modal.hidden && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      const s = $('#gameSearch') || $('#charSearch'); if (s) { e.preventDefault(); s.focus(); }
    }
  });

  // ---------- 戦績（バックルズブートキャンプの対戦履歴から取り込み） ----------
  // バックルの対戦履歴ページでブックマークレットを押すと、画面に表示中の対戦結果を読み取り、
  // このアプリのタブに postMessage で送ってくる。通信の解析や自動巡回はしない（画面に見えている内容だけ）。
  const BUCKLER_ORIGIN = 'https://www.streetfighter.com';
  const normName = s => String(s || '').normalize('NFKC').replace(/[\s・.．·]/g, '').toLowerCase();
  // 対戦履歴のキャラ名 → このアプリのキャラ（名前が同じか、「戦績」画面で対応づけたもの）
  function battleCharId(g, name) {
    const map = g.battleAlias || {};
    if (map[name] && charById(map[name])) return map[name];
    const n = normName(name);
    const c = state.characters.find(x => x.gameId === g.id && normName(x.name) === n);
    return c ? c.id : null;
  }
  const battlesOfGame = gid => state.battles.filter(b => b.gameId === gid);
  const battlesVs = (g, c) => battlesOfGame(g.id).filter(b => battleCharId(g, b.oppChar) === c.id);
  function wl(list) {
    const w = list.filter(b => b.win).length, n = list.length;
    return { w, l: n - w, n, rate: n ? Math.round((w / n) * 100) : 0 };
  }
  const wlOf = (w, n) => ({ w, l: n - w, n, rate: n ? Math.round((w / n) * 100) : 0 });

  // PLAY「キャラクター別対戦数」は英語表記なので、対戦履歴と同じ日本語名にそろえる
  const SF6_JA = {
    'RYU': 'リュウ', 'KEN': 'ケン', 'CHUN-LI': '春麗', 'GUILE': 'ガイル', 'ZANGIEF': 'ザンギエフ', 'DHALSIM': 'ダルシム',
    'E.HONDA': 'エドモンド本田', 'BLANKA': 'ブランカ', 'CAMMY': 'キャミィ', 'DEE JAY': 'ディージェイ', 'JURI': 'ジュリ',
    'KIMBERLY': 'キンバリー', 'JAMIE': 'ジェイミー', 'LUKE': 'ルーク', 'MANON': 'マノン', 'MARISA': 'マリーザ', 'JP': 'JP',
    'LILY': 'リリー', 'RASHID': 'ラシード', 'A.K.I.': 'A.K.I.', 'ED': 'エド', 'GOUKI': '豪鬼', 'AKUMA': '豪鬼', 'VEGA': 'ベガ',
    'M.BISON': 'ベガ', 'TERRY': 'テリー', 'MAI': '舞', 'ELENA': 'エレナ', 'SAGAT': 'サガット', 'C.VIPER': 'C.ヴァイパー',
    'ALEX': 'アレックス', 'INGRID': 'イングリッド'
  };
  const jaName = s => SF6_JA[String(s || '').trim().toUpperCase()] || String(s || '').trim();

  // ---- 集計範囲（直近の対戦 / 全Act合計 / Act別） ----
  const summariesOf = gid => state.actStats.filter(s => s.gameId === gid);
  const actOrder = a => (a === '累計' ? -1 : parseInt(String(a).replace(/\D/g, ''), 10) || 0);
  const actsOf = gid => [...new Set(summariesOf(gid).map(s => s.act).filter(a => a !== '累計'))].sort((a, b) => actOrder(b) - actOrder(a));
  function scopeOf(g) {
    const s = (ui.battleScope || {})[g.id];
    const has = summariesOf(g.id).length;
    if (s === 'recent' || (s && s.startsWith('act:') && actsOf(g.id).includes(s.slice(4))) || (s === 'all' && has)) return s;
    return has ? 'all' : 'recent';
  }
  const scopeLabel = s => (s === 'recent' ? '直近の対戦' : s === 'all' ? '全Act合計' : s.slice(4));
  function scopeOptions(g) {
    const opts = [];
    if (summariesOf(g.id).length) opts.push('all', ...actsOf(g.id).map(a => 'act:' + a));
    if (battlesOfGame(g.id).length || !opts.length) opts.push('recent');
    return opts;
  }
  // 範囲に入る集計を選ぶ。同じAct・同じ使用キャラで「すべて」と個別モードが両方あれば「すべて」だけ使う（二重に数えない）
  function pickSummaries(g, scope) {
    let list = summariesOf(g.id);
    if (scope === 'all') list = list.some(s => s.act === '累計') ? list.filter(s => s.act === '累計') : list;
    else if (scope.startsWith('act:')) list = list.filter(s => s.act === scope.slice(4));
    else return [];
    const groups = new Map();
    list.forEach(s => { const k = s.act + '|' + s.myChar; (groups.get(k) || groups.set(k, []).get(k)).push(s); });
    return [...groups.values()].flatMap(gr => (gr.some(s => s.mode === 'すべて') ? gr.filter(s => s.mode === 'すべて') : gr));
  }
  // キャラ c に対する戦績（範囲に応じて）
  function statVs(g, c, scope = scopeOf(g)) {
    if (scope === 'recent') return wl(battlesVs(g, c));
    let w = 0, n = 0;
    pickSummaries(g, scope).forEach(s => s.rows.forEach(r => { if (battleCharId(g, r.oppChar) === c.id) { w += r.w; n += r.n; } }));
    return wlOf(w, n);
  }
  function statTotal(g, scope = scopeOf(g)) {
    if (scope === 'recent') return wl(battlesOfGame(g.id));
    let w = 0, n = 0;
    pickSummaries(g, scope).forEach(s => { w += s.total.w; n += s.total.n; });
    return wlOf(w, n);
  }
  function importSummary(x) {
    const g = battleGame();
    if (!g || !x || typeof x !== 'object' || !Array.isArray(x.rows)) return { added: 0, dup: 0 };
    const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
    const act = clip(x.act, 20), mode = clip(x.mode, 20), myChar = jaName(clip(x.myChar, 40));
    if (!act) return { added: 0, dup: 0 };
    let total = null;
    const rows = [];
    x.rows.slice(0, 100).forEach(r => {
      const name = clip(r && r.name, 40), n = Math.max(0, Math.min(100000, parseInt(r && r.n, 10) || 0));
      const rate = Math.max(0, Math.min(100, parseFloat(r && r.rate) || 0));
      const row = { n, w: Math.round((n * rate) / 100), rate };
      if (/^ALL$/i.test(name)) total = row;
      else if (n && name && !/^RANDOM$/i.test(name)) rows.push({ oppChar: jaName(name), ...row });
    });
    if (!total) total = { n: rows.reduce((a, r) => a + r.n, 0), w: rows.reduce((a, r) => a + r.w, 0) };
    const key = [g.id, act, mode, myChar].join('|');
    const replaced = state.actStats.some(s => s.key === key);
    state.actStats = state.actStats.filter(s => s.key !== key);
    state.actStats.push({ key, gameId: g.id, act, mode, myChar, total: { n: total.n, w: total.w }, rows, importedAt: Date.now() });
    save();
    return { added: 1, dup: 0, replaced, g, act };
  }
  const rateClass = s => (s.n < 3 ? 'r-few' : s.rate >= 60 ? 'r-good' : s.rate <= 40 ? 'r-bad' : 'r-even');
  const byNewest = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);

  // ブックマークレット本体（バックルの対戦履歴ページで実行される）。// コメントは使わない（1行に詰めるため）
  const BOOKMARKLET_SRC = `(()=>{
    const APP=%APP%, ORIGIN=new URL(APP).origin;
    const q=(r,s)=>r.querySelector('[class*="'+s+'"]'), txt=e=>e?e.textContent.trim():'';
    const say=m=>{let d=document.getElementById('fgn-msg');if(!d){d=document.createElement('div');d.id='fgn-msg';d.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;background:#14161d;color:#fff;border:2px solid #3dc9e8;border-radius:10px;padding:12px 18px;font:bold 15px sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)';document.body.appendChild(d);}d.textContent=m;clearTimeout(d._t);d._t=setTimeout(()=>d.remove(),6000);};
    const send=(payload,label,done)=>{const w=window.open(APP+'#/import','fgnotes');if(!w){say('ポップアップがブロックされました。このサイトのポップアップを許可してください');return;}say(label+'を送信中…');let n=0;const t=setInterval(()=>{if(++n>60){clearInterval(t);say('FG Notesから応答がありません。もう一度押してください');return;}try{w.postMessage(payload,ORIGIN);}catch(e){}},250);const h=e=>{if(e.origin!==ORIGIN||!e.data||e.data.type!=='fgnotes-ack')return;clearInterval(t);removeEventListener('message',h);say('FG Notes：'+done(e.data));};addEventListener('message',h);};
    if(location.origin!=='${BUCKLER_ORIGIN}'){say('バックルズブートキャンプのページで押してください');return;}
    if(/\\/play/.test(location.pathname)){
      const art=document.querySelector('article[class*="winning_rate_winning_rate"]');
      if(!art){say('PLAYの「キャラクター別対戦数」タブを開いてから押してください');return;}
      const sel=re=>{const s=[...document.querySelectorAll('select')].find(x=>[...x.options].some(o=>re.test(o.text)));return s?s.options[s.selectedIndex].text:'';};
      const act=sel(/^Act:|累計/).replace(/^Act:\\s*/,'Act'),mode=sel(/^モード:/).replace(/^モード:\\s*/,'');
      const rows=[...art.querySelectorAll('ul > li')].filter(li=>q(li,'winning_rate_rate')).map(li=>({name:txt(li.querySelector('p[class*="winning_rate_name"]')),n:parseInt(txt(q(li,'winning_rate_rate')),10)||0,rate:parseFloat(txt(li.querySelector('[class*="winning_rate_number"] span')))||0}));
      const myChar=txt(q(art,'winning_rate_select_character'));
      if(!act||!rows.length){say('このページに読み取れる集計がありませんでした');return;}
      send({type:'fgnotes-summary',v:1,summary:{act,mode,myChar,rows}},act+'（'+mode+'・'+myChar+'）の集計',d=>act+'の集計を'+(d.replaced?'更新':'追加')+'しました');
      return;
    }
    if(!/\\/battlelog/.test(location.pathname)){say('「対戦履歴」か、PLAYの「キャラクター別対戦数」のページで押してください');return;}
    const nameEl=[...document.querySelectorAll('span[class*="status_name"]')].find(e=>!e.children.length), me=txt(nameEl);
    const MODES=['すべて','ランクマッチ','カジュアルマッチ','ルームマッチ','バトルハブマッチ'];
    const mode=[...document.querySelectorAll('[class*="battlelog_nav_active"]')].map(txt).find(t=>MODES.includes(t))||'';
    const side=(row,n)=>{const box=q(row,'battle_data_player'+n),nm=row.querySelector('[class*="battle_data_name_p'+n+'"] [class*="battle_data_name__"]'),img=box&&box.querySelector('[class*="battle_data_character"] img[alt]');return{name:txt(nm),char:img?img.getAttribute('alt').trim():'',mr:txt(box&&q(box,'battle_data_lp')),win:!!(box&&/battle_data_win/.test(box.className))};};
    const battles=[...document.querySelectorAll('[class*="battle_data_inner_log"]')].map(row=>{const a=side(row,1),b=side(row,2);const m1=a.name===me&&b.name!==me,m2=b.name===me&&a.name!==me;if(!me||!(m1||m2))return null;const s=m1?a:b,o=m1?b:a;return{at:txt(q(row,'battle_data_date')),win:s.win,myChar:s.char,myMr:s.mr,oppChar:o.char,oppMr:o.mr,mode};}).filter(x=>x&&x.at&&x.oppChar);
    if(!battles.length){say('このページに読み取れる対戦がありませんでした');return;}
    send({type:'fgnotes-battles',v:1,battles},battles.length+'件',d=>d.added+'件を追加（'+d.dup+'件は取り込み済み）');
  })()`;
  const bookmarkletHref = () => 'javascript:' + encodeURIComponent(
    BOOKMARKLET_SRC.replace('%APP%', JSON.stringify(location.origin + location.pathname)).replace(/\n\s*/g, ''));

  // 取り込む先のゲーム（前回と同じ → 名前がスト6らしいもの → 先頭）
  function battleGame() {
    return gameById(ui.battleGame) || state.games.find(g => /ストリートファイター|スト6|sf6|street ?fighter/i.test(g.name)) || state.games[0];
  }
  function importBattles(list) {
    const g = battleGame();
    if (!g) return { added: 0, dup: 0 };
    const keys = new Set(state.battles.map(b => b.key));
    const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
    let added = 0, dup = 0;
    list.slice(0, 500).forEach(x => {
      if (!x || typeof x !== 'object') return;
      const b = {
        at: clip(x.at, 20), win: x.win === true, myChar: clip(x.myChar, 40), myMr: clip(x.myMr, 20),
        oppChar: clip(x.oppChar, 40), oppMr: clip(x.oppMr, 20), mode: clip(x.mode, 20)
      };
      if (!/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/.test(b.at) || !b.oppChar) return;
      // 同じ試合の判定: 日時・キャラ・勝敗・両者のMR/LP がすべて同じ
      b.key = [b.at, b.myChar, b.oppChar, b.win ? 1 : 0, b.myMr, b.oppMr].join('|');
      if (keys.has(b.key)) { dup++; return; }
      keys.add(b.key);
      state.battles.push({ ...b, gameId: g.id, importedAt: Date.now() });
      added++;
    });
    if (added) save();
    return { added, dup, g };
  }
  // 対戦履歴・集計のどちらにも出てくる名前のうち、キャラが見つからないもの
  const unknownNames = g => [...new Set([...battlesOfGame(g.id).map(b => b.oppChar), ...summariesOf(g.id).flatMap(s => s.rows.map(r => r.oppChar))])]
    .filter(n => !battleCharId(g, n));
  addEventListener('message', e => {
    if (e.origin !== BUCKLER_ORIGIN || !e.data) return;
    let r;
    if (e.data.type === 'fgnotes-battles' && Array.isArray(e.data.battles)) {
      r = importBattles(e.data.battles);
      toast(`戦績を${r.added}件取り込みました${r.dup ? `（${r.dup}件は取り込み済み）` : ''}`);
    } else if (e.data.type === 'fgnotes-summary' && e.data.summary) {
      r = importSummary(e.data.summary);
      if (r.g) { ui.battleScope = { ...(ui.battleScope || {}), [r.g.id]: 'act:' + r.act }; if (r.act === '累計') ui.battleScope[r.g.id] = 'all'; saveUi(); }
      toast(r.added ? `${r.act}の集計を${r.replaced ? '更新しました' : '取り込みました'}` : '集計を読み取れませんでした');
    } else return;
    try { e.source.postMessage({ type: 'fgnotes-ack', added: r.added, dup: r.dup, replaced: !!r.replaced }, e.origin); } catch (err) { /* noop */ }
    const unknown = r.g ? unknownNames(r.g) : [];
    if (r.g && modal.hidden && (unknown.length || route().view !== 'g')) { go('#/g/' + r.g.id); if (unknown.length) openBattleManager(r.g); }
    else render();
  });

  // 戦績の管理画面（ゲームごと）
  function openBattleManager(g) {
    const scope = scopeOf(g);
    const list = battlesOfGame(g.id).sort(byNewest);
    const sums = summariesOf(g.id).sort((a, b) => actOrder(b.act) - actOrder(a.act) || a.mode.localeCompare(b.mode, 'ja'));
    const total = statTotal(g, scope);
    const unknown = unknownNames(g);
    const chars = charsOf(g.id);
    const rows = chars.map(c => ({ c, s: statVs(g, c, scope) })).filter(x => x.s.n).sort((a, b) => a.s.rate - b.s.rate || b.s.n - a.s.n);
    const mine = scope === 'recent' ? [...new Set(list.map(b => b.myChar))] : [...new Set(pickSummaries(g, scope).map(s => s.myChar))];
    const countOf = n => list.filter(b => b.oppChar === n).length + summariesOf(g.id).reduce((a, s) => a + s.rows.filter(r => r.oppChar === n).reduce((x, r) => x + r.n, 0), 0);
    const empty = !list.length && !sums.length;
    openModal(`<div class="editor battle-mgr">
      <h2>戦績 <span class="muted">${esc(g.name)}</span></h2>
      ${empty ? '<p class="muted">まだ戦績がありません。下の手順で取り込めます。</p>' : `
      <label class="bm-scope">集計範囲
        <select id="bmScope">${scopeOptions(g).map(o => `<option value="${esc(o)}" ${o === scope ? 'selected' : ''}>${esc(scopeLabel(o))}</option>`).join('')}</select></label>
      <p class="bm-total"><b>${total.n}</b>戦 <b class="r-good">${total.w}</b>勝 <b class="r-bad">${total.l}</b>敗　勝率 <b>${total.rate}%</b>
        <small class="muted">${scope === 'recent' && list.length ? `${esc(list[list.length - 1].at)} 〜 ${esc(list[0].at)}` : ''}${mine.length ? `　使用：${esc(mine.join('・'))}` : ''}</small></p>`}
      ${unknown.length ? `<div class="bm-unknown"><b>このアプリにまだいないキャラが ${unknown.length} 人います</b>
        <p class="hint">まとめてキャラとして追加すると、そのキャラの戦績も表示されます。名前の表記が違うだけのキャラ（例：「E.本田」と「エドモンド本田」）は、下の一覧で個別に選んでください。</p>
        <button type="button" class="btn ghost sm" data-bm="addall">${unknown.length}人をまとめてキャラとして追加</button>
        <details ${unknown.length <= 4 ? 'open' : ''}><summary class="muted">個別に選ぶ</summary>
        ${unknown.map(n => `<label class="bm-map"><span>${esc(n)} <small class="muted">${countOf(n)}戦</small></span>
          <select data-alias="${esc(n)}"><option value="">選択…</option>${chars.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}<option value="__new">＋「${esc(n)}」をキャラとして追加</option></select></label>`).join('')}
        </details>
      </div>` : ''}
      ${rows.length ? `<h3 class="bm-h">キャラ別（勝率の低い順）</h3><div class="bm-table">${rows.map(({ c, s }) =>
        `<a class="bm-row" href="#/c/${c.id}"><span class="bm-name">${esc(c.name)}</span><span class="bm-bar"><i class="${rateClass(s)}" style="width:${s.rate}%"></i></span><span class="bm-num ${rateClass(s)}">${s.rate}%</span><span class="muted bm-wl">${s.w}勝${s.l}敗</span></a>`).join('')}</div>` : ''}
      ${sums.length || list.length ? `<h3 class="bm-h">取り込んだデータ</h3><div class="bm-src">
        ${sums.map(s => `<div class="bm-src-row"><span><b>${esc(s.act)}</b> ${esc(s.mode)}・${esc(s.myChar)}</span><span class="muted">${s.total.n}戦 ${wlOf(s.total.w, s.total.n).rate}%</span>
          <button type="button" class="icon-btn" data-bm-del="${esc(s.key)}" aria-label="この集計を削除">✕</button></div>`).join('')}
        ${list.length ? `<div class="bm-src-row"><span><b>直近の対戦</b> ${list.length}試合</span><span class="muted">${esc(list[list.length - 1].at.slice(0, 10))}〜</span>
          <button type="button" class="icon-btn" data-bm="clear" aria-label="直近の対戦をすべて削除">✕</button></div>` : ''}
      </div>` : ''}
      <h3 class="bm-h">戦績の取り込み方（PC）</h3>
      <ol class="bm-steps">
        <li>下のボタンを、ブラウザの<b>ブックマークバーにドラッグ</b>して登録します（最初の1回だけ。以前登録した人も登録し直してください）。<br>
          <a class="btn ghost sm bm-let" href="${esc(bookmarkletHref())}" onclick="return false" title="ブックマークバーにドラッグしてください">⚔ FG Notesに取り込む</a></li>
        <li><b>Actごとの集計</b>：バックルの PROFILE →「PLAY」→「キャラクター別対戦数」を開き、Act・モード・使用キャラを選んでから押します。「累計」も取り込めます。</li>
        <li><b>直近の対戦</b>：「BATTLE LOG」（対戦履歴）を開いて押します。2ページ目以降も、ページを開くたびに押してください。</li>
      </ol>
      <p class="hint">同じAct・モード・使用キャラの集計を取り込み直すと、新しい数字に置き換わります。対戦履歴の重複は二重に数えません。画面に表示されている内容だけを読み取り、対戦相手のプレイヤー名は保存しません。</p>
      <footer class="modal-foot">
        <span class="spacer"></span>
        <button type="button" class="btn primary" data-act="close">閉じる</button>
      </footer></div>`, root => {
      root.addEventListener('change', ev => {
        if (ev.target.id === 'bmScope') {
          ui.battleScope = { ...(ui.battleScope || {}), [g.id]: ev.target.value }; saveUi();
          render(); openBattleManager(g); return;
        }
        const s = ev.target.closest('select[data-alias]'); if (!s || !s.value) return;
        const name = s.dataset.alias;
        let id = s.value;
        if (id === '__new') {
          const c = { id: uid(), gameId: g.id, name, memo: '', image: '', tags: [], moves: [], order: Math.max(0, ...state.characters.filter(x => x.gameId === g.id).map(x => x.order || 0)) + 1 };
          state.characters.push(c); id = c.id;
        }
        g.battleAlias = { ...(g.battleAlias || {}), [name]: id };
        save(); render(); openBattleManager(g);
      });
      root.addEventListener('click', ev => {
        if (ev.target.closest('[data-bm="addall"]')) {
          let order = Math.max(0, ...state.characters.filter(x => x.gameId === g.id).map(x => x.order || 0));
          unknown.forEach(name => state.characters.push({ id: uid(), gameId: g.id, name, memo: '', image: '', tags: [], moves: [], order: ++order }));
          save(); render(); openBattleManager(g); toast(`${unknown.length}人を追加しました`);
          return;
        }
        const del = ev.target.closest('[data-bm-del]');
        if (del) {
          const s = state.actStats.find(x => x.key === del.dataset.bmDel);
          if (!s || !confirm(`${s.act}（${s.mode}・${s.myChar}）の集計を削除しますか？\n（バックルからもう一度取り込めます）`)) return;
          state.actStats = state.actStats.filter(x => x !== s);
          save(); render(); openBattleManager(g); toast('集計を削除しました');
          return;
        }
        if (!ev.target.closest('[data-bm="clear"]')) return;
        if (!confirm(`「${g.name}」の直近の対戦 ${list.length} 件をすべて削除しますか？元に戻せません。\n（対戦履歴に残っている分は、もう一度取り込めます）`)) return;
        state.battles = state.battles.filter(b => b.gameId !== g.id);
        save(); render(); openBattleManager(g); toast('直近の対戦を削除しました');
      });
    });
  }
  // キャラページ上部の戦績表示（数字は選んだ集計範囲、●は直近の対戦）
  function charBattleHtml(c, g) {
    if (!g) return '';
    const scope = scopeOf(g);
    const s = statVs(g, c, scope);
    const list = battlesVs(g, c).sort(byNewest);
    if (!s.n && !list.length) return '';
    const recent = list.slice(0, 10);
    return `<div class="char-battle" data-act="battles" title="押すと戦績の一覧を表示">
      <span class="cb-main"><span class="muted">戦績（${esc(scopeLabel(scope))}）</span> ${s.n ? `<b>${s.w}</b>勝 <b>${s.l}</b>敗 <b class="${rateClass(s)}">${s.rate}%</b>` : '<span class="muted">対戦なし</span>'}</span>
      ${recent.length ? `<span class="cb-recent" title="直近${recent.length}戦（左が新しい）">${recent.map(b => `<i class="${b.win ? 'w' : 'l'}"></i>`).join('')}</span>
      <span class="muted cb-sub">最終 ${esc(list[0].at)}</span>` : ''}
    </div>`;
  }

  // ---------- クラウド同期（Supabase） ----------
  // データ全体を1行（notes テーブル、ユーザーごと）に保存する。
  // 変更はまずこの端末に保存し、つながっていればクラウドへ送る。別の端末で更新されていれば取り込む。
  // 両方で変更があった場合だけ、どちらを残すか選んでもらう。
  const AUTH_MSG = {
    'Invalid login credentials': 'メールアドレスかパスワードが違います',
    'Email not confirmed': 'メールの確認がまだです。届いたメールのリンクを押してからログインしてください',
    'User already registered': 'このメールアドレスは登録済みです。ログインしてください',
    'Signups not allowed for this instance': '新規登録は締め切られています',
    'Password should be at least 6 characters.': 'パスワードは6文字以上にしてください'
  };
  async function sbFetch(path, opts = {}, withUser = true) {
    const headers = { apikey: SB_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (withUser) {
      const t = await accessToken();
      if (!t) throw Object.assign(new Error('ログインが必要です'), { status: 401 });
      headers.Authorization = 'Bearer ' + t;
    }
    let res;
    try { res = await fetch(SB_URL + path, { ...opts, headers }); }
    catch (e) { throw Object.assign(new Error('通信できませんでした（電波の届かない場所かもしれません）'), { offline: true }); }
    const text = await res.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { /* noop */ }
    if (!res.ok) {
      const m = String((body && (body.msg || body.message || body.error_description || body.error)) || `通信エラー（${res.status}）`);
      throw Object.assign(new Error(AUTH_MSG[m] || m), { status: res.status });
    }
    return body;
  }
  function setAuth(r) {
    auth = r && r.access_token ? {
      access_token: r.access_token, refresh_token: r.refresh_token,
      expires_at: r.expires_at || Math.floor(Date.now() / 1000) + (r.expires_in || 3600),
      email: (r.user && r.user.email) || (auth && auth.email) || '', uid: (r.user && r.user.id) || (auth && auth.uid) || ''
    } : null;
    try { auth ? localStorage.setItem(AUTH_KEY, JSON.stringify(auth)) : localStorage.removeItem(AUTH_KEY); } catch (e) { /* noop */ }
  }
  async function accessToken() {
    if (!auth) return null;
    if (Date.now() / 1000 < auth.expires_at - 60) return auth.access_token;
    try {
      setAuth(await sbFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: auth.refresh_token }) }, false));
      return auth && auth.access_token;
    } catch (e) {
      if (e.status === 400 || e.status === 401) { setAuth(null); paintSync(); } // ログインの期限切れ（通信エラーならそのまま）
      throw e;
    }
  }
  const rowPath = sel => `/rest/v1/notes?user_id=eq.${encodeURIComponent(auth.uid)}&select=${sel}`;
  async function remoteAt() { const r = await sbFetch(rowPath('updated_at')); return r && r[0] ? r[0].updated_at : null; }
  async function remoteGet() { const r = await sbFetch(rowPath('data,updated_at')); return r && r[0] ? r[0] : null; }
  async function remotePut() {
    const r = await sbFetch('/rest/v1/notes?on_conflict=user_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ user_id: auth.uid, data: state, updated_at: new Date().toISOString() })
    });
    return r[0].updated_at;
  }
  const countsOf = d => `ゲーム ${(d.games || []).length} / キャラ ${(d.characters || []).length} / メモ ${(d.entries || []).length}`;
  function applyRemote(row) {
    try { localStorage.setItem('fgnotes.backup', localStorage.getItem(KEY) || ''); } catch (e) { /* 容量不足なら控えは省略 */ }
    state = normalize(row.data || {});
    persist();
    sync.base = row.updated_at; sync.dirty = false;
  }

  let syncing = null, syncAgain = false;
  function syncNow() {
    if (!sbReady() || !auth) return Promise.resolve();
    if (syncing) { syncAgain = true; return syncing; }
    clearTimeout(pushTimer);
    syncing = doSync().finally(() => {
      syncing = null;
      if (syncAgain) { syncAgain = false; syncNow(); }
    });
    return syncing;
  }
  async function doSync() {
    if (!navigator.onLine) return setSync('offline');
    setSync('busy');
    try {
      const at = await remoteAt();
      if (!at) {                                        // クラウドが空 → この端末のデータを送る
        sync.base = await remotePut(); sync.dirty = false;
      } else if (at === sync.base) {                    // クラウドは前回のまま
        if (sync.dirty) { sync.base = await remotePut(); sync.dirty = false; }
      } else if (sync.base && !sync.dirty) {            // 別の端末で更新された → 取り込む
        if (!modal.hidden) { saveSync(); return setSync('later'); } // 編集中は閉じてから
        applyRemote(await remoteGet());
        render(); toast('別の端末の変更を取り込みました');
      } else {                                          // 初めての接続、または両方で変更あり
        saveSync(); setSync('conflict');
        return askConflict(await remoteGet());
      }
      sync.at = Date.now(); saveSync(); setSync('ok');
    } catch (e) {
      saveSync();
      if (e.offline) setSync('offline'); else setSync('error', e.message); // 圏外は静かに待つ（つながったら再送）
    }
  }
  function askConflict(row) {
    if (!row) return syncNow();
    if (!modal.hidden && !$('#conflictForm')) return; // 編集中なら次の機会に
    const first = !sync.base;
    openModal(`<form class="editor" id="conflictForm">
      <h2>${first ? 'クラウドのデータとつなぐ' : '両方の端末で変更があります'}</h2>
      <p>${first ? 'クラウドにはすでにデータがあります。どちらのデータを使いますか？'
        : '前回の同期のあと、この端末と別の端末の両方で変更がありました。どちらを残しますか？'}</p>
      <div class="pick-src">
        <div><b>クラウド</b><small>${esc(countsOf(row.data || {}))}<br>最終更新 ${esc(new Date(row.updated_at).toLocaleString('ja-JP'))}</small></div>
        <div><b>この端末</b><small>${esc(countsOf(state))}</small></div>
      </div>
      <p class="hint">選ばなかった方のデータは消えます。迷ったら、先に「データを書き出し」でこの端末のデータを保存しておくと安心です。</p>
      <footer class="modal-foot pick-foot">
        <button type="button" class="btn ghost" data-act="close">あとで</button>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-pick="local">この端末のデータでクラウドを上書き</button>
        <button type="button" class="btn primary" data-pick="remote">クラウドのデータを使う</button>
      </footer></form>`, root => {
      $('#conflictForm', root).addEventListener('click', async ev => {
        const b = ev.target.closest('[data-pick]'); if (!b) return;
        closeModal();
        try {
          setSync('busy');
          if (b.dataset.pick === 'remote') { applyRemote(await remoteGet() || row); render(); toast('クラウドのデータを読み込みました'); }
          else { sync.base = await remotePut(); sync.dirty = false; toast('クラウドに保存しました'); }
          sync.at = Date.now(); saveSync(); setSync('ok');
        } catch (e) { setSync('error', e.message); }
      });
    });
  }

  function setSync(s, msg = '') { syncState = { s, msg }; paintSync(); if (s === 'error') toast('同期できませんでした: ' + msg); }
  function paintSync() {
    const b = $('#syncBtn');
    if (!b) return;
    b.hidden = !sbReady();
    if (!sbReady()) return;
    const hm = t => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    const s = syncState.s;
    const label = !auth ? 'ログインして同期'
      : s === 'busy' ? '同期中…'
      : s === 'error' ? '同期エラー（押して確認）'
      : s === 'conflict' ? '確認が必要です'
      : !navigator.onLine || s === 'offline' ? (sync.dirty ? 'オフライン（未送信あり）' : 'オフライン')
      : sync.dirty ? '未送信の変更あり'
      : sync.at ? `同期済み ${hm(sync.at)}` : '同期';
    b.textContent = '☁ ' + label;
    b.dataset.state = !auth ? 'out' : s === 'error' || s === 'conflict' ? 'warn' : sync.dirty || s === 'offline' ? 'pending' : 'ok';
  }

  function openSyncPanel() {
    if (!auth) {
      openModal(`<form class="editor" id="loginForm">
        <h2>ログインして同期</h2>
        <p class="muted">PCとスマホで同じアカウントにログインすると、データが自動で同期されます。</p>
        <label class="field"><span>メールアドレス</span><input name="email" type="email" autocomplete="username" required></label>
        <label class="field"><span>パスワード（6文字以上）</span><input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
        <p class="hint">初めての場合は「新規登録」を押すと確認メールが届きます。メールのリンクを押したあと、ここに戻って「ログイン」してください。</p>
        <footer class="modal-foot">
          <button type="button" class="btn ghost" data-act="close">キャンセル</button>
          <span class="spacer"></span>
          <button type="submit" class="btn ghost" name="mode" value="signup">新規登録</button>
          <button type="submit" class="btn primary" name="mode" value="login">ログイン</button>
        </footer></form>`, root => {
        const form = $('#loginForm', root);
        form.addEventListener('submit', async ev => {
          ev.preventDefault();
          const email = form.elements.email.value.trim(), password = form.elements.password.value;
          const signup = ev.submitter && ev.submitter.value === 'signup';
          const btns = form.querySelectorAll('button[type=submit]');
          btns.forEach(x => { x.disabled = true; });
          try {
            if (signup) {
              const back = encodeURIComponent(location.origin + location.pathname);
              const r = await sbFetch(`/auth/v1/signup?redirect_to=${back}`, { method: 'POST', body: JSON.stringify({ email, password }) }, false);
              if (!r || !r.access_token) { toast('確認メールを送りました。メールのリンクを押してからログインしてください'); return; }
              setAuth(r);
            } else {
              setAuth(await sbFetch('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, false));
            }
            sync.base = null; saveSync(); // 新しくつなぐ → クラウドと突き合わせ
            closeModal(); paintSync(); toast('ログインしました');
            syncNow();
          } catch (e) {
            toast(e.message);
          } finally { btns.forEach(x => { x.disabled = false; }); }
        });
      });
      return;
    }
    const s = syncState;
    openModal(`<div class="editor">
      <h2>同期</h2>
      <p><span class="muted">ログイン中：</span>${esc(auth.email)}</p>
      <p><span class="muted">最終同期：</span>${sync.at ? esc(new Date(sync.at).toLocaleString('ja-JP')) : 'まだ'}${sync.dirty ? '（未送信の変更あり）' : ''}</p>
      ${s.s === 'error' ? `<p class="sync-err">エラー：${esc(s.msg)}</p>` : ''}
      <p class="hint">編集すると数秒後に自動で送信されます。アプリを開いたときや画面に戻ったときに、別の端末の変更を取り込みます。</p>
      <footer class="modal-foot">
        <button type="button" class="btn ghost danger" data-sync="logout">ログアウト</button>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="close">閉じる</button>
        <button type="button" class="btn primary" data-sync="now">今すぐ同期</button>
      </footer></div>`, root => {
      root.addEventListener('click', async ev => {
        const b = ev.target.closest('[data-sync]'); if (!b) return;
        if (b.dataset.sync === 'now') { closeModal(); await syncNow(); if (syncState.s === 'ok') toast('同期しました'); }
        if (b.dataset.sync === 'logout') {
          if (sync.dirty && !confirm('まだクラウドに送っていない変更があります。ログアウトしますか？\n（この端末のデータは残ります）')) return;
          setAuth(null); sync = { base: null, dirty: false, at: 0 }; saveSync();
          closeModal(); setSync('idle'); toast('ログアウトしました（この端末のデータは残ります）');
        }
      });
    });
  }
  $('#syncBtn').addEventListener('click', () => { toggleSidebar(false); openSyncPanel(); });
  addEventListener('online', () => syncNow());
  addEventListener('offline', () => paintSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });

  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  window.addEventListener('hashchange', () => { render(); main.scrollTop = 0; });
  render();
  paintSync();
  syncNow();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // 新しい版が入ったら自動で読み込み直す（初回インストール時と、編集画面を開いているときは除く）
    if (navigator.serviceWorker.controller) {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        if (!modal.hidden) { toast('新しい版があります。編集を閉じたあとに再読み込みしてください'); return; }
        reloaded = true; location.reload();
      });
    }
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
