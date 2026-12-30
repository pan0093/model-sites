(() => {
  'use strict';
  const embedded = document.currentScript?.hasAttribute('data-furniture-review');
  const growth = document.currentScript?.hasAttribute('data-growth-review');
  const version = growth ? '成长线规划工作区' : embedded ? '资源定价工作区' : 'v0.1';
  function reviewPage() {
    if (growth) {
      const active = document.querySelector('#tabs [aria-current="page"]');
      return { page:'成长线规划 · ' + (active?.textContent.trim() || '工作区'), pageId:active?.hash.slice(1) || '' };
    }
    if (embedded) {
      const active = document.querySelector('#modNav [data-mod].on');
      const sub = document.querySelector('#otherBar [data-oview].on,#clothBar .on');
      const tab = sub?.getClientRects().length ? sub : null;
      return { page:'资源定价 · ' + [active?.textContent.trim() || '工作区', tab?.textContent.trim()].filter(Boolean).join(' · '),
        pageId:[active?.dataset.mod, tab?.dataset.oview || tab?.id].filter(Boolean).join('/') };
    }
    const id = location.pathname.match(/\/prototypes\/([^/]+)/)?.[1];
    return { page:{career:'职业页', furniture:'家具页', 'sim-config':'按天模拟'}[id] || document.title, pageId:id || '' };
  }
  const prefix = growth ? 'partopia:growth-career:note:' : embedded ? 'partopia:furniture-review:note:' : 'numerical-web-ui:note:';
  const memory = new Map();
  let target;
  let draft;
  let picking = false;
  let highlight;
  if (!embedded && !growth) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = new URL('review.css', document.currentScript.src).href;
    document.head.append(sheet);
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'nu-review';
  dialog.setAttribute('aria-labelledby', 'nu-review-title');
  dialog.innerHTML = `<header><h2 id="nu-review-title">本轮批注</h2><button type="button" data-close aria-label="关闭批注窗口">关闭</button></header>
    <div data-main></div><p data-status role="status"></p><footer></footer>`;
  const bar = document.createElement('div');
  bar.className = 'nu-pickbar';
  bar.hidden = true;
  bar.innerHTML = '<span>点选想修改的区域</span><button type="button">取消</button>';
  const outline = document.createElement('div');
  outline.className = 'nu-outline';
  outline.hidden = true;
  document.body.append(dialog, bar, outline);
  const main = dialog.querySelector('[data-main]');
  const footer = dialog.querySelector('footer');
  const status = dialog.querySelector('[data-status]');
  const title = dialog.querySelector('h2');
  const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const compact = text => String(text || '').replace(/\s+/g, ' ').trim();
  function action(label, callback, primary = false) {
    const button = element('button', label);
    button.type = 'button';
    if (primary) button.className = 'nu-primary';
    button.addEventListener('click', callback);
    return button;
  }
  function savedNotes() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const note = JSON.parse(localStorage.getItem(key));
          if (note?.id && typeof note.body === 'string') memory.set(note.id, note);
        } catch { /* 跳过本浏览器无法读取的旧记录。 */ }
      }
    } catch { /* 私密浏览仍可临时标注并复制。 */ }
    return [...memory.values()].sort((a, b) => a.created.localeCompare(b.created));
  }
  function panel(heading) {
    title.textContent = heading;
    main.replaceChildren();
    footer.replaceChildren();
    status.textContent = '';
    if (!dialog.open) dialog.showModal();
  }
  function format(notes) {
    return notes.map((n, i) => (i + 1) + '. 【' + [n.version, n.page, n.region].join(' / ') + '】'
      + (n.context ? '\n   画面：' + n.context : '') + '\n   意见：' + n.body).join('\n\n');
  }
  async function copyNotes(notes) {
    const text = format(notes);
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = '已复制，可粘贴到当前对话。';
    } catch {
      panel('复制批注');
      const field = document.createElement('textarea');
      field.readOnly = true;
      field.setAttribute('aria-label', '待复制的批注');
      field.value = text;
      main.append(field);
      footer.append(action('返回', showNotes));
      field.select();
      status.textContent = '请按 Ctrl+C 或使用系统复制菜单。';
    }
  }
  function showNotes() {
    const notes = savedNotes();
    panel('本轮批注' + (notes.length ? ' · ' + notes.length : ''));
    if (!notes.length) main.append(element('p', '点选商品、图表或控件，写下希望调整的地方。'));
    for (const n of notes) {
      const card = document.createElement('article');
      card.append(element('small', [n.version, n.page, n.region].join(' / ')), element('p', n.body));
      if (n.context) card.append(element('small', n.context));
      card.append(action('编辑', () => editNote(n)));
      main.append(card);
    }
    if (notes.length) footer.append(action('复制本轮批注', () => copyNotes(notes)));
    footer.append(action('点选位置', pick, true));
  }
  function editNote(note) {
    panel(note.id ? '编辑批注' : '添加批注');
    draft = { ...note };
    main.append(element('strong', [draft.page, draft.region].join(' / ')));
    if (draft.context) main.append(element('p', draft.context));
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', '修改意见');
    field.placeholder = '这里希望怎么改？';
    field.value = draft.body || '';
    main.append(field);
    const save = () => {
      const body = field.value.trim();
      if (!body) { field.focus(); return; }
      const n = { ...draft, id: draft.id || (crypto.randomUUID?.() || Date.now() + '-' + Math.random()),
        created: draft.created || new Date().toISOString(), body };
      memory.set(n.id, n);
      let persisted = true;
      try { localStorage.setItem(prefix + n.id, JSON.stringify(n)); } catch { persisted = false; }
      showNotes();
      status.textContent = persisted ? '已保存到此浏览器。' : '仅暂存在此页，请先复制本轮批注。';
    };
    footer.append(action('返回列表', showNotes), action('保存批注', save, true));
    field.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    });
    field.focus();
  }
  function inspect(el) {
    if (!(el instanceof Element) || el.closest('dialog.nu-review,.nu-pickbar,[data-open-review]')) return null;
    if (embedded && !el.closest('#modOther,#otherBar,#clothBar,#modClothing,#modNav,dialog[open]')) return null;
    if (growth && !el.closest('section.page.on,dialog[open]')) return null;
    const node = el.closest('[data-note],button,a,input,select,th,tr,figure,h1,h2,h3,section,article,main');
    if (!node || !document.body.contains(node)) return null;
    return node;
  }
  function paint(node) {
    highlight = node;
    outline.hidden = !node;
    if (!node) return;
    const r = node.getBoundingClientRect();
    Object.assign(outline.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  function stopPicking() {
    picking = false;
    bar.hidden = true;
    paint(null);
    document.body.classList.remove('nu-picking');
  }
  function pick() {
    dialog.close();
    const surface = document.querySelector('dialog[open]:not(.nu-review)') || document.body;
    surface.append(bar, outline);
    picking = true;
    bar.hidden = false;
    document.body.classList.add('nu-picking');
    bar.querySelector('button').focus();
  }
  function open() {
    stopPicking();
    if (savedNotes().length) showNotes(); else pick();
  }
  document.addEventListener('pointermove', e => { if (picking) paint(inspect(e.target)); }, true);
  document.addEventListener('focusin', e => { if (picking) paint(inspect(e.target)); }, true);
  window.addEventListener('scroll', () => { if (picking && highlight) paint(highlight); }, true);
  document.addEventListener('click', e => {
    if (e.target.closest?.('[data-open-review]')) {
      e.preventDefault(); e.stopImmediatePropagation(); open(); return;
    }
    if (!picking) return;
    target = inspect(e.target);
    if (!target) { if(embedded && !e.target.closest('.nu-pickbar')) stopPicking(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    const region = target.closest('[data-note]')?.getAttribute('data-note') || target.getAttribute('aria-label')
      || compact(target.innerText).slice(0, 28) || '页面区域';
    const caption = compact(target.getAttribute('aria-label') || target.innerText).slice(0, 80);
    stopPicking();
    const sectionId = target.closest('[data-section]')?.dataset.section || '';
    editNote({ ...reviewPage(), sectionId, version, region, context: caption === region ? '' : caption });
  }, true);
  document.addEventListener('keydown', e => {
    if (picking && e.key === 'Escape') { e.preventDefault(); stopPicking(); }
  }, true);
  bar.querySelector('button').onclick = stopPicking;
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  for (const surface of embedded || growth ? [] : document.querySelectorAll('dialog:not(.nu-review)')) {
    const header = surface.querySelector('header');
    if (!header) continue;
    const entry = element('button', '标注');
    entry.type = 'button';
    entry.className = 'btn sm accent';
    entry.dataset.openReview = '';
    header.insertBefore(entry, header.querySelector('button'));
    surface.addEventListener('close', stopPicking);
  }
  if (!embedded && !document.querySelector('[data-open-review]')) {
    const entry = element('button', '标注');
    entry.dataset.openReview = '';
    entry.className = 'nu-fallback';
    document.body.append(entry);
  }
})();
