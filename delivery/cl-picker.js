/* 资源核查 · 检查最新配置（差异 CL 勾选应用）
   原生 JS 非模块组件：window.mountChanges({ host, check, apply, latest }) -> { setLatest(n) } */
(function (global) {
  'use strict';

  var FOLD_FILES = 3; /* 超过此数的文件走展开 */
  var seq = 0;

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function num(v) {
    return typeof v === 'number' && isFinite(v) ? v : null;
  }

  function clText(v) {
    var n = num(v);
    return n === null ? '—' : String(n);
  }

  function text(v) {
    var s = v == null ? '' : String(v);
    return s === '' ? '—' : s;
  }

  function mountChanges(options) {
    var o = options || {};
    var host = o.host;
    if (!host || !host.appendChild) throw new Error('mountChanges 缺少 host');

    var checkFn = typeof o.check === 'function' ? o.check : null;
    var applyFn = typeof o.apply === 'function' ? o.apply : null;
    var latest = num(o.latest);
    var uid = 'clp' + ++seq;

    var changes = [];
    var picked = Object.create(null);
    var checking = false;
    var applying = false;

    /* ---- 首屏行：只放按钮与最新 CL ---- */
    var bar = el('div', 'clp-bar');
    var checkBtn = el('button', 'btn btn-primary clp-check', '检查最新配置');
    checkBtn.type = 'button';
    checkBtn.setAttribute('aria-haspopup', 'dialog');

    var latestBox = el('span', 'clp-latest');
    latestBox.appendChild(el('span', 'clp-latest-k', '最新 CL'));
    var latestVal = el('b', 'clp-latest-v', clText(latest));
    latestBox.appendChild(latestVal);

    bar.appendChild(checkBtn);
    bar.appendChild(latestBox);
    host.appendChild(bar);

    /* ---- 弹窗 ---- */
    var dlg = el('dialog', 'clp-dlg');
    dlg.setAttribute('data-note', '勾选要更新到网站的 CL');
    dlg.setAttribute('aria-labelledby', uid + '-title');

    var head = el('header', 'clp-h');
    var title = el('strong', 'clp-title', '差异 CL');
    title.id = uid + '-title';
    var headLatest = el('span', 'clp-h-latest', clText(latest));
    var closeX = el('button', 'btn btn-xs clp-x', '×');
    closeX.type = 'button';
    closeX.setAttribute('aria-label', '关闭');
    head.appendChild(title);
    head.appendChild(headLatest);
    head.appendChild(closeX);

    var ops = el('div', 'clp-ops');
    var allBtn = el('button', 'btn btn-xs', '全选');
    allBtn.type = 'button';
    var noneBtn = el('button', 'btn btn-xs', '全不选');
    noneBtn.type = 'button';
    var count = el('span', 'clp-count', '已选 0 / 共 0');
    count.setAttribute('aria-live', 'polite');
    ops.appendChild(allBtn);
    ops.appendChild(noneBtn);
    ops.appendChild(count);

    var body = el('div', 'clp-body');
    var table = el('table', 'clp-t');
    var thead = el('thead');
    var hr = el('tr');
    [['CL', 'clp-c-pick'], ['提交人', ''], ['时间', ''], ['描述', 'clp-c-desc'], ['文件', 'clp-c-files']]
      .forEach(function (c) {
        var th = el('th', c[1], c[0]);
        th.scope = 'col';
        hr.appendChild(th);
      });
    thead.appendChild(hr);
    var tbody = el('tbody');
    table.appendChild(thead);
    table.appendChild(tbody);
    var state = el('p', 'clp-state', '');
    body.appendChild(table);
    body.appendChild(state);

    var err = el('p', 'clp-err');
    err.hidden = true;
    err.setAttribute('role', 'alert');

    var foot = el('footer', 'clp-f');
    var cancelBtn = el('button', 'btn', '取消');
    cancelBtn.type = 'button';
    var applyBtn = el('button', 'btn btn-primary', '应用');
    applyBtn.type = 'button';
    applyBtn.title = '刷新物件、服装和途径整合表，只重算核查预览，不更新看板';
    applyBtn.disabled = true;
    foot.appendChild(cancelBtn);
    foot.appendChild(applyBtn);

    dlg.appendChild(head);
    dlg.appendChild(ops);
    dlg.appendChild(body);
    dlg.appendChild(err);
    dlg.appendChild(foot);
    document.body.appendChild(dlg);

    /* ---- 渲染 ---- */
    function pickedIds() {
      var ids = [];
      for (var i = 0; i < changes.length; i++) {
        var cl = num(changes[i] && changes[i].cl);
        if (cl !== null && picked[cl]) ids.push(cl);
      }
      return ids;
    }

    function syncFoot() {
      var n = pickedIds().length;
      count.textContent = '已选 ' + n + ' / 共 ' + changes.length;
      applyBtn.disabled = applying || n === 0;
      allBtn.disabled = applying || changes.length === 0;
      noneBtn.disabled = applying || n === 0;
      Array.prototype.forEach.call(tbody.querySelectorAll('input[type=checkbox]'), function (box) {
        box.disabled = applying;
      });
    }

    function filesCell(files) {
      var td = el('td', 'clp-c-files');
      var list = Array.isArray(files) ? files : [];
      if (!list.length) {
        td.appendChild(el('span', 'clp-dash', '—'));
        return td;
      }
      if (list.length <= FOLD_FILES) {
        var ul = el('ul', 'clp-files-list');
        list.forEach(function (f) { ul.appendChild(el('li', null, String(f))); });
        td.appendChild(ul);
        return td;
      }
      var det = el('details', 'clp-files');
      det.appendChild(el('summary', null, list.length + ' 个文件'));
      var ul2 = el('ul', 'clp-files-list');
      list.forEach(function (f) { ul2.appendChild(el('li', null, String(f))); });
      det.appendChild(ul2);
      td.appendChild(det);
      return td;
    }

    function renderList() {
      tbody.textContent = '';
      changes.forEach(function (c) {
        var cl = num(c && c.cl);
        var tr = el('tr');

        var tdPick = el('td', 'clp-c-pick');
        var label = el('label', 'clp-pick');
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = cl !== null && !!picked[cl];
        box.disabled = cl === null;
        label.appendChild(box);
        label.appendChild(el('span', 'clp-cl', clText(cl)));
        tdPick.appendChild(label);
        box.addEventListener('change', function () {
          if (cl === null) return;
          if (box.checked) picked[cl] = true; else delete picked[cl];
          syncFoot();
        });

        tr.appendChild(tdPick);
        tr.appendChild(el('td', 'clp-c-user', text(c && c.user)));
        tr.appendChild(el('td', 'clp-c-time', text(c && c.time)));
        var full=text(c && c.description);
        var desc=el('td','clp-c-desc',full.split(/\r?\n|@AutoMerge|@Miigo/)[0].trim());
        desc.title=full;
        tr.appendChild(desc);
        tr.appendChild(filesCell(c && c.files));
        tbody.appendChild(tr);
      });

      var empty = changes.length === 0;
      table.hidden = empty;
      state.hidden = !empty;
      if (empty) state.textContent = '无差异 CL';
      syncFoot();
    }

    function showError(message) {
      if (message) {
        err.textContent = message;
        err.hidden = false;
      } else {
        err.textContent = '';
        err.hidden = true;
      }
    }

    function openDialog() {
      if (!dlg.open) {
        if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      }
      var first = tbody.querySelector('input[type=checkbox]:not(:disabled)');
      (first || closeX).focus();
    }

    function closeDialog() {
      if (applying) return;
      if (dlg.open) {
        if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
      }
      checkBtn.focus();
    }

    function setLatest(n) {
      latest = num(n);
      latestVal.textContent = clText(latest);
      headLatest.textContent = clText(latest);
    }

    /* ---- 交互 ---- */
    checkBtn.addEventListener('click', function () {
      if (checking || applying) return;
      checking = true;
      checkBtn.disabled = true;
      checkBtn.textContent = '检查中…';
      bar.setAttribute('aria-busy', 'true');
      showError('');

      var run = checkFn ? Promise.resolve().then(checkFn)
        : Promise.reject(new Error('未提供 check'));

      run.then(function (res) {
        var data = res || {};
        changes = Array.isArray(data.changes) ? data.changes.slice() : [];
        var seen = Object.create(null);
        changes.forEach(function (c) {
          var cl = num(c && c.cl);
          if (cl !== null) seen[cl] = true;
        });
        Object.keys(picked).forEach(function (k) {
          if (!seen[k]) delete picked[k];
        });
        if (num(data.latest) !== null) setLatest(data.latest);
        renderList();
        openDialog();
      }, function (e) {
        changes = [];
        renderList();
        openDialog();
        showError((e && e.message) || '检查失败');
      }).then(function () {
        checking = false;
        checkBtn.disabled = false;
        checkBtn.textContent = '检查最新配置';
        bar.removeAttribute('aria-busy');
      });
    });

    allBtn.addEventListener('click', function () {
      if (applying) return;
      changes.forEach(function (c) {
        var cl = num(c && c.cl);
        if (cl !== null) picked[cl] = true;
      });
      Array.prototype.forEach.call(tbody.querySelectorAll('input[type=checkbox]'), function (box) {
        if (!box.disabled) box.checked = true;
      });
      syncFoot();
    });

    noneBtn.addEventListener('click', function () {
      if (applying) return;
      picked = Object.create(null);
      Array.prototype.forEach.call(tbody.querySelectorAll('input[type=checkbox]'), function (box) {
        box.checked = false;
      });
      syncFoot();
    });

    applyBtn.addEventListener('click', function () {
      if (applying || checking) return;
      var ids = pickedIds();
      if (!ids.length) return;
      applying = true;
      applyBtn.textContent = '更新核查与规划中…';
      dlg.setAttribute('aria-busy', 'true');
      showError('');
      syncFoot();

      var run = applyFn ? Promise.resolve().then(function () { return applyFn(ids); })
        : Promise.reject(new Error('未提供 apply'));

      run.then(function () {
        applying = false;
        applyBtn.textContent = '应用';
        dlg.removeAttribute('aria-busy');
        syncFoot();
        closeDialog();
      }, function (e) {
        applying = false;
        applyBtn.textContent = '应用';
        dlg.removeAttribute('aria-busy');
        syncFoot();
        showError((e && e.message) || '应用失败');
        applyBtn.focus();
      });
    });

    cancelBtn.addEventListener('click', closeDialog);
    closeX.addEventListener('click', closeDialog);
    dlg.addEventListener('cancel', function (e) {
      if (applying) e.preventDefault();
    });

    return { setLatest: setLatest };
  }

  global.mountChanges = mountChanges;
})(window);
