function mountNumericalColumns({ prefix, selector, scope, toolbar, watch, nativeLayout, notify, localButtons = false }) {
  const cache = new Map();
  const grids = new WeakMap();
  const originalSlots = new WeakMap();
  const widthPreviews = new WeakMap();
  const widthLimit = width => Math.min(1800, Math.max(36, Math.round(Number(width))));
  const ordered = (indices, order) => [...indices].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const textOf = node => node?.textContent.replace(/\s+/g, ' ').trim() || '';
  const normalize = name => name.replace(/\b\d[\d,.]*\b/g, '#');

  function preference(key) {
    if (!cache.has(key)) {
      try { cache.set(key, JSON.parse(localStorage.getItem(prefix + key)) || {}); }
      catch { cache.set(key, {}); }
    }
    return cache.get(key);
  }
  function storePreference(key, value) {
    cache.set(key, value);
    try {
      if (Object.keys(value).length) localStorage.setItem(prefix + key, JSON.stringify(value));
      else localStorage.removeItem(prefix + key);
    } catch { /* 浏览器限制存储时，当前页面仍可使用。 */ }
  }

  // 按起始列记录原始网格，跨行跨度仅在所属行组内延续。
  function readRows(table) {
    const rows = [];
    let occupied = [], section, columns = 0;
    for (const row of table.rows) {
      if (section !== row.parentElement) {
        section = row.parentElement;
        occupied = [];
      }
      const cells = [...row.cells];
      if (cells.every(cell => originalSlots.has(cell))) {
        cells.sort((a, b) => originalSlots.get(a) - originalSlots.get(b));
      }
      let start = 0;
      const entries = cells.map(cell => {
        while (occupied[start] > 0) start++;
        const indices = Array.from({length:cell.colSpan}, (_, i) => start + i);
        for (const index of indices) occupied[index] = cell.rowSpan || section.rows.length;
        originalSlots.set(cell, start);
        start += cell.colSpan;
        return {cell, indices};
      });
      columns = Math.max(columns, start, occupied.length);
      occupied = occupied.map(count => count - 1);
      rows.push({row, entries});
    }
    return {rows, columns};
  }

  function tableContext(table, rows, native) {
    const surface = table.closest('dialog,.modal');
    let heading = table.dataset.tableTitle || textOf(table.caption), fallback = '';
    for (let node = table; !heading && node && !node.matches('main,aside,dialog,.modal,#modOther'); node = node.parentElement) {
      for (let previous = node.previousElementSibling; previous; previous = previous.previousElementSibling) {
        if (previous.matches('table,.tw:has(table)')) break;
        const label = previous.matches('h2,h3,h4') ? previous : previous.matches('.gtitle') ? previous.querySelector('h2,h3') : null;
        if (label) { heading = textOf(label); break; }
      }
      if (!fallback && node.matches('details')) fallback = textOf(node.querySelector(':scope > summary'));
    }
    const names = rows.filter(({entries}) => entries.length && entries.every(({cell}) => cell.tagName === 'TH'))
      .slice(0, 2).flatMap(({entries}) => entries.map(({cell}) => textOf(cell)));
    const title = heading || fallback || names.filter(Boolean).slice(0, 3).join(' · ') || '参数表';
    return {title, signature: JSON.stringify([...scope(table), surface?.id || surface?.className, table.dataset.workingTable || table.id, normalize(title), names.map(normalize), native])};
  }

  function tableModels() {
    const seen = new Map();
    const models = [];
    for (const table of document.querySelectorAll(selector)) {
      if (table.closest('.pricing-appearance-preview')) continue;
      const {rows, columns} = readRows(table);
      if (!columns) continue;
      const native = !!nativeLayout && !!table.querySelector('[data-home-move]');
      const {title, signature} = tableContext(table, rows, native);
      const number = (seen.get(signature) || 0) + 1;
      seen.set(signature, number);
      const key = signature + '/' + number;
      if (!table.checkVisibility({ visibilityProperty: true }) || !table.getClientRects().length ||
          table.closest('details:not([open])') && !table.closest('summary')) continue;
      const existing = grids.get(table);
      const natural = Array.from({length:columns}, (_, index) => index);
      const headers = rows.flatMap(({entries}) => entries.length > 1 && entries.every(({cell}) => cell.tagName === 'TH' && cell.scope !== 'row') ? entries : []);
      const names = natural.map(index => {
        const label = textOf(headers.find(entry => entry.indices.length === 1 && entry.indices[0] === index)?.cell);
        const group = headers.find(entry => entry.indices.length > 1 && entry.indices.length < columns && entry.indices.includes(index));
        if (label) return group ? textOf(group.cell) + ' · ' + label : label;
        return columns === 2 ? ['字段','数值'][index] : '第 ' + (index + 1) + ' 列';
      });
      const spans = rows.flatMap(({entries}) => entries.map(entry => entry.indices)).filter(indices => indices.length > 1 && indices.length < columns);
      const model = {table, rows, key, title, natural, headers, names, spans, native, originalWidth:existing?.originalWidth ?? table.style.width};
      grids.set(table, model);
      models.push(model);
    }
    return models;
  }

  function canUseOrder(model, order) {
    return order.length === model.natural.length && new Set(order).size === order.length
      && order.every(index => model.natural.includes(index))
      && model.spans.every(span => {
        const positions = span.map(index => order.indexOf(index));
        return Math.max(...positions) - Math.min(...positions) + 1 === span.length;
      });
  }

  function orderOf(model) {
    const order = preference(model.key).order;
    return Array.isArray(order) && canUseOrder(model, order) ? order : model.natural;
  }

  function measuredWidths(model) {
    const widths = {};
    for (const {entries} of model.rows) {
      for (const {cell, indices} of entries) {
        const index = indices[0];
        if (indices.length === 1 && !widths[index]) widths[index] = Math.round(cell.getBoundingClientRect().width);
      }
      if (Object.keys(widths).length === model.natural.length) break;
    }
    const average = model.table.getBoundingClientRect().width / model.natural.length;
    return Object.fromEntries(model.natural.map(index => [index, widthLimit(widths[index] || average || 100)]));
  }

  function applyWidths(model, widths) {
    const table = model.table;
    let group = table.querySelector(':scope > [data-pricing-widths]');
    if (!widths) {
      group?.remove();
      if (table.hasAttribute('data-pricing-sized')) {
        table.style.width = model.originalWidth;
        table.removeAttribute('data-pricing-sized');
        if (!table.parentElement.querySelector(':scope > table[data-pricing-sized]')) delete table.parentElement.dataset.pricingScroll;
      }
      return;
    }
    if (!group) {
      group = document.createElement('colgroup');
      group.dataset.pricingWidths = '';
      if (table.caption) table.caption.after(group);
      else table.prepend(group);
    }
    const order = orderOf(model);
    while (group.children.length < order.length) group.append(document.createElement('col'));
    while (group.children.length > order.length) group.lastElementChild.remove();
    let total = 0;
    order.forEach((source, index) => {
      const width = widthLimit(widths[source]) || 100;
      group.children[index].style.width = width + 'px';
      total += width;
    });
    table.dataset.pricingSized = '';
    table.parentElement.dataset.pricingScroll = '';
    table.style.width = total + 'px';
  }

  function applyOrder(model, order) {
    const rank = new Map(order.map((column, position) => [column, position]));
    for (const {row, entries} of model.rows) {
      const positionOf = entry => Math.min(...entry.indices.map(index => rank.get(index)));
      const cells = [...entries].sort((a, b) => positionOf(a) - positionOf(b)).map(entry => entry.cell);
      let next = row.firstElementChild;
      for (const cell of cells) {
        if (cell !== next) row.insertBefore(cell, next);
        next = cell.nextElementSibling;
      }
    }
  }

  function applyTable(model) {
    if (model.native) return;
    const order = orderOf(model);
    if (order !== model.natural || model.table.hasAttribute('data-pricing-ordered')) {
      applyOrder(model, order);
      model.table.toggleAttribute('data-pricing-ordered', order !== model.natural);
    }
    applyWidths(model, widthPreviews.get(model.table) || preference(model.key).widths);
    for (const {cell, indices} of model.headers) {
      cell.dataset.pricingHeader = '';
      if (indices.length === 1 && !cell.querySelector(':scope > [data-pricing-resize]')) {
        const grip = document.createElement('span');
        grip.dataset.pricingResize = '';
        grip.title = '拖动调整列宽';
        grip.setAttribute('aria-hidden', 'true');
        cell.append(grip);
      }
      if (!cell.querySelector(':scope > [data-pricing-drag]')) {
        const handle = document.createElement('span');
        handle.dataset.pricingDrag = '';
        handle.draggable = true;
        handle.title = '拖动调整列顺序';
        handle.setAttribute('aria-hidden', 'true');
        cell.append(handle);
      }
    }
  }

  function headerFrom(target) {
    const cell = target.closest('[data-pricing-header]');
    const model = cell && grids.get(cell.closest('table'));
    const header = model?.headers.find(entry => entry.cell === cell);
    return header && {model, ...header};
  }

  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.target.matches('[data-pricing-resize]')) return;
    const grip = event.target;
    const {model,indices:[index]} = headerFrom(grip);
    const initial = measuredWidths(model);
    const start = event.clientX;
    const widths = {...initial};
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    function move(e) {
      if (e.pointerId !== event.pointerId) return;
      widths[index] = widthLimit(initial[index] + e.clientX - start);
      widthPreviews.set(model.table, widths);
      applyWidths(model, widths);
    }
    function end(e) {
      if (e.pointerId !== event.pointerId) return;
      for (const [name, handler] of [['pointermove',move],['pointerup',end],['pointercancel',end]]) {
        grip.removeEventListener(name, handler);
      }
      if (e.type === 'pointerup' && model.table.isConnected && e.clientX !== start) {
        move(e);
        storePreference(model.key, {...preference(model.key), widths});
      } else applyWidths(model, preference(model.key).widths);
      widthPreviews.delete(model.table);
    }
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  });

  function rearrange(model, subset, anchor, after) {
    const current = orderOf(model);
    const keep = current.filter(index => !subset.includes(index));
    const position = keep.indexOf(anchor) + Number(after);
    const next = [...keep.slice(0,position), ...ordered(subset,current), ...keep.slice(position)];
    if (!canUseOrder(model, next)) return false;
    storePreference(model.key, {...preference(model.key), order:next});
    applyTable(model);
    return true;
  }

  let dragged, dropHighlight;
  function clearHighlight() {
    dropHighlight?.removeAttribute('data-pricing-drop');
    dropHighlight = null;
  }
  document.addEventListener('dragstart', event => {
    if (!event.target.matches('[data-pricing-drag]')) return;
    dragged = headerFrom(event.target);
    event.dataTransfer.setData('text/plain', textOf(dragged.cell));
    event.dataTransfer.effectAllowed = 'move';
  });
  function dropTarget(event) {
    if (!dragged) return null;
    const target = headerFrom(event.target);
    if (!target || target.model.table !== dragged.model.table || target.indices.some(index => dragged.indices.includes(index))) return null;
    const rect = target.cell.getBoundingClientRect(), after = event.clientX > rect.left + rect.width / 2;
    const indices = ordered(target.indices, orderOf(target.model));
    return {...target, after, anchor:after ? indices.at(-1) : indices[0]};
  }
  document.addEventListener('dragover', event => {
    clearHighlight();
    const target = dropTarget(event);
    if (!target) return;
    event.preventDefault();
    target.cell.dataset.pricingDrop = target.after ? 'after' : 'before';
    dropHighlight = target.cell;
  });
  document.addEventListener('drop', event => {
    const target = dropTarget(event);
    if (!target) return;
    event.preventDefault();
    if (!rearrange(target.model, dragged.indices, target.anchor, target.after)) notify('请在组内换列，或拖动分组表头移动整组。');
    clearHighlight();
    dragged = null;
  });
  document.addEventListener('dragend', () => { dragged = null; clearHighlight(); });

  const settings = document.createElement('dialog');
  settings.className = 'pricing-settings pricing-columns';
  settings.setAttribute('aria-label','表格列设置');
  settings.innerHTML = '<header><h2>表格列设置</h2><form method="dialog"><button>完成</button></form></header><label>表格 <select aria-label="选择表格"></select></label><p class="hint">拖动表头的把手换列，拖动表头右边缘调宽。也可以在这里输入宽度或点击箭头。</p><div class="pricing-columns-list"></div><footer><button type="button" data-pricing-reset>恢复此表默认</button><span role="status"></span></footer>';
  document.body.append(settings);
  const picker = settings.querySelector('select'), list = settings.querySelector('.pricing-columns-list');
  const status = settings.querySelector('[role=status]');
  let available = [];

  function populateColumns() {
    const model = available[Number(picker.value)];
    list.replaceChildren();
    status.textContent = '';
    if (!model) return;
    settings.querySelector('[data-pricing-reset]').disabled = false;
    const nativeKeys = model.native ? model.headers.map(({cell}) => cell.dataset.homeHeading) : null;
    const order = model.native ? model.natural.filter(index => nativeKeys[index]) : orderOf(model);
    const widths = preference(model.key).widths || measuredWidths(model);
    function addRow(label, subset, index) {
      const row = document.createElement('div');
      row.className = 'pricing-column-option';
      const name = document.createElement('span');
      name.textContent = label;
      row.append(name);
      if (index !== undefined) {
        const field = document.createElement('input');
        field.type = 'number'; field.min = 36; field.max = 1800; field.step = 1;
        field.value = widths[index];
        field.setAttribute('aria-label',label+'列宽（像素）');
        field.onchange = () => {
          const width = widthLimit(field.valueAsNumber);
          if (!Number.isFinite(width)) { field.value = widths[index]; return; }
          if (model.native) {
            nativeLayout.setWidth(nativeKeys[index],width);
            field.value = nativeLayout.get().widths[nativeKeys[index]];
            return;
          }
          field.value = widths[index] = width;
          storePreference(model.key, {...preference(model.key), widths});
          applyWidths(model, widths);
        };
        row.append(field);
      } else row.append(document.createElement('span'));
      for (const direction of [-1,1]) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = direction < 0 ? '←' : '→';
        button.setAttribute('aria-label',(direction < 0 ? '左移' : '右移')+label);
        const edge = direction < 0 ? subset[0] : subset.at(-1);
        const neighbor = order[order.indexOf(edge) + direction];
        button.disabled = neighbor === undefined;
        button.onclick = () => {
          if (model.native) {
            const next = order.map(i => nativeKeys[i]);
            const at = order.indexOf(index), to = at + direction;
            [next[at], next[to]] = [next[to], next[at]];
            nativeLayout.setOrder(next);
            available[Number(picker.value)] = refresh().find(entry => entry.native) || model;
            populateColumns();
            return;
          }
          const group = model.spans.find(span => span.includes(neighbor) && span.every(i => !subset.includes(i)));
          const adjacent = group ? ordered(group, order) : [neighbor];
          const edge = direction < 0 ? adjacent[0] : adjacent.at(-1);
          if (rearrange(model,subset,edge,direction > 0)) {
            populateColumns();
            [...list.children].find(el => el.firstChild.textContent === label)
              ?.querySelector('button:not(:disabled)')?.focus();
          } else status.textContent = '此操作会拆开合并表头，请移动整组。';
        };
        row.append(button);
      }
      list.append(row);
    }
    for (const index of order) addRow(model.names[index],[index],index);
    const used = new Set();
    for (const {cell,indices} of model.headers) {
      if (indices.length < 2 || indices.length === order.length || used.has(indices.join(','))) continue;
      used.add(indices.join(','));
      addRow(textOf(cell)+'（整组）',ordered(indices,order));
    }
  }

  function refresh() {
    const models = tableModels();
    for (const model of models) {
      applyTable(model);
      const surface = model.table.closest('dialog,.modal');
      const header = surface?.querySelector('header,.box > .top');
      if (header && !header.querySelector('[data-pricing-column-settings]')) header.append(makeSettingsButton());
      if (localButtons && !model.table.parentElement.previousElementSibling?.matches('[data-numerical-table-tools]')) {
        const tools = document.createElement('div');
        tools.dataset.numericalTableTools = '';
        tools.append(makeSettingsButton(model.table));
        model.table.parentElement.before(tools);
      }
    }
    return models;
  }

  function openSettings(table) {
    const modal = [...document.querySelectorAll('dialog[open],.modal.on')].filter(el => el !== settings).at(-1);
    available = refresh().filter(model => modal ? modal.contains(model.table) : !model.table.closest('dialog,.modal'));
    picker.replaceChildren(...available.map(({title}, index) => new Option((index + 1)+'. '+title,index)));
    const targetIndex = available.findIndex(model => model.table === table);
    if (targetIndex >= 0) picker.value = String(targetIndex);
    settings.querySelector('[data-pricing-reset]').disabled = !available.length;
    if (available.length) populateColumns();
    else { list.textContent = '当前视图没有可调整的表格。'; status.textContent = ''; }
    settings.showModal();
  }
  picker.onchange = populateColumns;
  settings.querySelector('[data-pricing-reset]').onclick = () => {
    const model = available[Number(picker.value)];
    if (!model) return;
    if (model.native) {
      nativeLayout.reset();
      available[Number(picker.value)] = refresh().find(entry=>entry.native) || model;
    } else {
      storePreference(model.key,{});
      applyTable(model);
    }
    populateColumns();
    status.textContent = '已恢复默认列布局。';
  };

  function makeSettingsButton(table) {
    const action = document.createElement('button');
    action.type = 'button'; action.textContent = '列设置'; action.dataset.pricingColumnSettings = '';
    action.onclick = () => openSettings(table);
    return action;
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector(toolbar)?.prepend(makeSettingsButton());
    let afterFrame;
    const queue = () => {
      if (afterFrame) return;
      afterFrame = requestAnimationFrame(() => {
        afterFrame = 0;
        refresh();
        observer.takeRecords();
      });
    };
    const observer = new MutationObserver(records => {
      const relevant = records.some(record => {
        const target = record.target;
        if (target.closest?.('.pricing-settings')) return false;
        if (record.type === 'attributes') return target.matches(watch);
        if (target.matches?.('table,thead,tbody,tfoot,tr')) return true;
        return [...record.addedNodes].some(node => node instanceof Element && (node.matches('table') || node.querySelector('table')));
      });
      if (relevant) queue();
    });
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','class','data-cr-removed','data-pricing-removed']});
    document.addEventListener('toggle',queue,true);
    document.addEventListener('click',event=> {
      if (event.target.closest('#modNav,#clothBar,#otherBar,#tabs')) queue();
    });
    window.addEventListener('hashchange', queue);
    document.addEventListener('contextmenu', event => {
      const header = headerFrom(event.target);
      if (!header || event.defaultPrevented || settings.open) return;
      event.preventDefault();
      event.stopPropagation();
      openSettings(header.model.table);
    }, true);
    document.addEventListener('keydown',event=> {
      if (event.altKey && event.shiftKey && event.code === 'KeyL' && !settings.open) {
        event.preventDefault();
        openSettings();
      }
    });
    queue();
  });
}
