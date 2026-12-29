(() => {
  'use strict';

  const STORAGE_ENTRIES_KEY = 'mst_entries_v1';
  const STORAGE_SETTINGS_KEY = 'mst_settings_v1';

  const THEME_META_COLORS = {
    light: '#2563eb',
    dark: '#0f172a',
    forest: '#1f6f4a',
    midnight: '#080d1a',
    sunset: '#d95f36'
  };

  const DEFAULT_SETTINGS = {
    theme: 'auto-system',
    currency: '₹',
    monthlyGoal: 0,
    compact: false
  };

  // ===== Helpers =====
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function toCents(amount) {
    return Math.round(Number(amount) * 100);
  }

  function fromCents(cents) {
    return cents / 100;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function isValidDateKey(val) {
    if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
    const dt = parseDateKey(val);
    return toDateKey(dt) === val;
  }

  function getLocale(currency) {
    return currency === '₹' ? 'en-IN' : 'en-US';
  }

  function formatMoney(amount, currency = state.settings.currency, signed = false) {
    const abs = Math.abs(amount);
    const hasFraction = Math.round(abs * 100) % 100 !== 0;
    const formatted = new Intl.NumberFormat(getLocale(currency), {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2
    }).format(abs);
    if (amount < 0) return `−${currency}${formatted}`;
    if (signed && amount > 0) return `+${currency}${formatted}`;
    return `${currency}${formatted}`;
  }

  function formatCompactMoney(amount, currency = state.settings.currency) {
    const abs = Math.abs(amount);
    let label;
    if (abs >= 10000000) {
      label = `${(abs / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
    } else if (abs >= 100000 && currency === '₹') {
      label = `${(abs / 100000).toFixed(1).replace(/\.0$/, '')}L`;
    } else if (abs >= 10000) {
      label = `${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    } else {
      const hasFraction = Math.round(abs * 100) % 100 !== 0;
      label = abs.toFixed(hasFraction ? 1 : 0);
    }
    if (amount < 0) return `−${currency}${label}`;
    if (amount > 0) return `+${currency}${label}`;
    return `${currency}0`;
  }

  function formatReadableDate(dateKey, includeWeekday = true) {
    const dt = parseDateKey(dateKey);
    const options = includeWeekday
      ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
      : { day: 'numeric', month: 'short', year: 'numeric' };
    return dt.toLocaleDateString('en-IN', options);
  }

  function formatMonthYear(year, monthIndex) {
    return new Date(year, monthIndex, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric'
    });
  }

  function getMonthKey(dateKey) {
    return dateKey.slice(0, 7);
  }

  function csvCell(value) {
    let str = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  }

  // ===== Storage =====
  function loadEntries() {
    try {
      const raw = localStorage.getItem(STORAGE_ENTRIES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(validateEntry) : [];
    } catch {
      return [];
    }
  }

  function saveEntries() {
    try {
      localStorage.setItem(STORAGE_ENTRIES_KEY, JSON.stringify(state.entries));
    } catch {
      showToast('Could not save data: browser storage is full or blocked.');
    }
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return {
        theme: typeof parsed.theme === 'string' ? parsed.theme : DEFAULT_SETTINGS.theme,
        currency: ['₹', '$', '€', '£'].includes(parsed.currency) ? parsed.currency : DEFAULT_SETTINGS.currency,
        monthlyGoal: Number.isFinite(Number(parsed.monthlyGoal)) && Number(parsed.monthlyGoal) >= 0
          ? Number(parsed.monthlyGoal)
          : 0,
        compact: Boolean(parsed.compact)
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
    } catch {
      showToast('Could not save settings.');
    }
  }

  function validateEntry(item) {
    return (
      item &&
      typeof item === 'object' &&
      isValidDateKey(item.date) &&
      (item.type === 'saving' || item.type === 'expense') &&
      Number.isFinite(Number(item.amount)) &&
      Number(item.amount) > 0 &&
      typeof item.description === 'string'
    );
  }

  // ===== State =====
  const today = new Date();
  const todayKey = toDateKey(today);

  const state = {
    entries: loadEntries(),
    settings: loadSettings(),
    viewYear: today.getFullYear(),
    viewMonth: today.getMonth(),
    selectedDate: todayKey,
    entryType: 'saving',
    editingId: null,
    lastDeleted: null
  };

  // ===== DOM Elements =====
  const el = {
    themeColorMeta: document.getElementById('themeColorMeta'),
    offlineBadge: document.getElementById('offlineBadge'),
    compactToggleBtn: document.getElementById('compactToggleBtn'),
    themeSelect: document.getElementById('themeSelect'),
    settingsBtn: document.getElementById('settingsBtn'),

    allTimeTotal: document.getElementById('allTimeTotal'),
    tillDateLabel: document.getElementById('tillDateLabel'),
    savingDaysBadge: document.getElementById('savingDaysBadge'),
    monthLabelSaved: document.getElementById('monthLabelSaved'),
    monthSaved: document.getElementById('monthSaved'),
    monthLabelSpent: document.getElementById('monthLabelSpent'),
    monthSpent: document.getElementById('monthSpent'),
    editGoalBtn: document.getElementById('editGoalBtn'),
    goalText: document.getElementById('goalText'),
    goalProgressBar: document.getElementById('goalProgressBar'),

    prevMonthBtn: document.getElementById('prevMonthBtn'),
    nextMonthBtn: document.getElementById('nextMonthBtn'),
    monthYearHeading: document.getElementById('monthYearHeading'),
    todayBtn: document.getElementById('todayBtn'),
    calendarGrid: document.getElementById('calendarGrid'),

    selectedDateHeading: document.getElementById('selectedDateHeading'),
    selectedDayNet: document.getElementById('selectedDayNet'),
    tabSaving: document.getElementById('tabSaving'),
    tabExpense: document.getElementById('tabExpense'),
    entryForm: document.getElementById('entryForm'),
    entryAmount: document.getElementById('entryAmount'),
    entryDescription: document.getElementById('entryDescription'),
    descLabel: document.getElementById('descLabel'),
    formError: document.getElementById('formError'),
    submitEntryBtn: document.getElementById('submitEntryBtn'),
    cancelEditBtn: document.getElementById('cancelEditBtn'),
    dayEntryCount: document.getElementById('dayEntryCount'),
    dayEntriesList: document.getElementById('dayEntriesList'),

    ledgerCount: document.getElementById('ledgerCount'),
    searchInput: document.getElementById('searchInput'),
    filterType: document.getElementById('filterType'),
    filterScope: document.getElementById('filterScope'),
    ledgerList: document.getElementById('ledgerList'),

    settingsModal: document.getElementById('settingsModal'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    currencySelect: document.getElementById('currencySelect'),
    monthlyGoalInput: document.getElementById('monthlyGoalInput'),
    saveSettingsBtn: document.getElementById('saveSettingsBtn'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importJsonInput: document.getElementById('importJsonInput'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
    clearAllBtn: document.getElementById('clearAllBtn'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage'),
    toastUndoBtn: document.getElementById('toastUndoBtn')
  };

  // ===== Theme Management =====
  const mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function resolveTheme(mode) {
    if (mode === 'auto-system') {
      return mediaDark && mediaDark.matches ? 'dark' : 'light';
    }
    if (mode === 'auto-time') {
      const hour = new Date().getHours();
      return hour >= 6 && hour < 18 ? 'light' : 'dark';
    }
    return THEME_META_COLORS[mode] ? mode : 'light';
  }

  function applyTheme(mode) {
    const resolved = resolveTheme(mode);
    document.documentElement.dataset.theme = resolved;
    el.themeColorMeta.setAttribute('content', THEME_META_COLORS[resolved] || '#2563eb');
    el.themeSelect.value = mode;
  }

  if (mediaDark) {
    const onSchemeChange = () => {
      if (state.settings.theme === 'auto-system') {
        applyTheme('auto-system');
      }
    };
    if (typeof mediaDark.addEventListener === 'function') {
      mediaDark.addEventListener('change', onSchemeChange);
    } else if (typeof mediaDark.addListener === 'function') {
      mediaDark.addListener(onSchemeChange);
    }
  }

  // Re-evaluate time-based auto theme every minute
  setInterval(() => {
    if (state.settings.theme === 'auto-time') {
      applyTheme('auto-time');
    }
  }, 60000);

  // ===== Compact Mode =====
  function applyCompactMode(enabled) {
    document.documentElement.classList.toggle('is-compact', enabled);
    el.compactToggleBtn.setAttribute('aria-pressed', String(enabled));
    el.compactToggleBtn.textContent = enabled ? 'Full View' : 'Compact';
  }

  // ===== Calculations =====
  function getDisplayedMonthKey() {
    return `${state.viewYear}-${String(state.viewMonth + 1).padStart(2, '0')}`;
  }

  function computeAggregates() {
    const monthKey = getDisplayedMonthKey();
    let allTimeCents = 0;
    let tillSelectedCents = 0;
    let monthSavedCents = 0;
    let monthSpentCents = 0;
    const savingDaysInMonth = new Set();
    const byDate = new Map();

    for (const entry of state.entries) {
      const cents = toCents(entry.amount);
      const signed = entry.type === 'saving' ? cents : -cents;
      allTimeCents += signed;

      if (entry.date <= state.selectedDate) {
        tillSelectedCents += signed;
      }

      if (getMonthKey(entry.date) === monthKey) {
        if (entry.type === 'saving') {
          monthSavedCents += cents;
          savingDaysInMonth.add(entry.date);
        } else {
          monthSpentCents += cents;
        }
      }

      if (!byDate.has(entry.date)) {
        byDate.set(entry.date, { netCents: 0, hasSaving: false, hasExpense: false, items: [] });
      }
      const bucket = byDate.get(entry.date);
      bucket.netCents += signed;
      if (entry.type === 'saving') bucket.hasSaving = true;
      else bucket.hasExpense = true;
      bucket.items.push(entry);
    }

    return {
      allTime: fromCents(allTimeCents),
      tillSelected: fromCents(tillSelectedCents),
      monthSaved: fromCents(monthSavedCents),
      monthSpent: fromCents(monthSpentCents),
      monthNet: fromCents(monthSavedCents - monthSpentCents),
      savingDaysCount: savingDaysInMonth.size,
      byDate
    };
  }

  // ===== Rendering =====
  function renderCurrencyLabels() {
    document.querySelectorAll('.currency-label').forEach((node) => {
      node.textContent = state.settings.currency;
    });
  }

  function renderSummary(agg) {
    el.allTimeTotal.textContent = formatMoney(agg.allTime);
    el.allTimeTotal.classList.toggle('text-expense', agg.allTime < 0);

    const shortSelected = formatReadableDate(state.selectedDate, false);
    el.tillDateLabel.textContent = `Till ${shortSelected}: ${formatMoney(agg.tillSelected)}`;

    const monthShort = new Date(state.viewYear, state.viewMonth, 1).toLocaleDateString('en-IN', { month: 'short' });
    el.savingDaysBadge.textContent =
      agg.savingDaysCount === 1
        ? `1 saving day in ${monthShort}`
        : `${agg.savingDaysCount} saving days in ${monthShort}`;

    el.monthLabelSaved.textContent = `Saved (${monthShort})`;
    el.monthLabelSpent.textContent = `Spent (${monthShort})`;
    el.monthSaved.textContent = formatMoney(agg.monthSaved);
    el.monthSpent.textContent = formatMoney(agg.monthSpent);

    const goal = state.settings.monthlyGoal;
    if (goal > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((agg.monthNet / goal) * 100)));
      el.goalText.textContent = `${formatMoney(agg.monthNet)} / ${formatMoney(goal)} (${pct}%)`;
      el.goalProgressBar.style.width = `${pct}%`;
      el.goalProgressBar.style.background = agg.monthNet >= 0 ? 'var(--saving)' : 'var(--expense)';
    } else {
      el.goalText.textContent = 'No goal set';
      el.goalProgressBar.style.width = '0%';
    }
  }

  function renderCalendar(agg) {
    el.monthYearHeading.textContent = formatMonthYear(state.viewYear, state.viewMonth);
    el.calendarGrid.innerHTML = '';

    const firstDayIndex = new Date(state.viewYear, state.viewMonth, 1).getDay();
    const daysInMonth = new Date(state.viewYear, state.viewMonth + 1, 0).getDate();

    const fragment = document.createDocumentFragment();

    for (let i = 0; i < firstDayIndex; i += 1) {
      const empty = document.createElement('div');
      empty.className = 'day-cell is-empty';
      empty.setAttribute('aria-hidden', 'true');
      fragment.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${state.viewYear}-${String(state.viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const bucket = agg.byDate.get(dateKey);

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell';
      if (dateKey === todayKey) cell.classList.add('is-today');
      if (dateKey === state.selectedDate) cell.classList.add('is-selected');
      cell.dataset.date = dateKey;

      let ariaLabel = formatReadableDate(dateKey, true);
      if (bucket) {
        const netVal = fromCents(bucket.netCents);
        ariaLabel += `, Net ${formatMoney(netVal, state.settings.currency, true)}`;
        cell.title = `${formatReadableDate(dateKey, false)} · Net: ${formatMoney(netVal, state.settings.currency, true)}`;
      }
      cell.setAttribute('aria-label', ariaLabel);
      cell.setAttribute('aria-pressed', String(dateKey === state.selectedDate));

      const top = document.createElement('div');
      top.className = 'day-top';

      const num = document.createElement('span');
      num.className = 'day-number';
      num.textContent = String(day);
      top.appendChild(num);

      if (bucket) {
        const dots = document.createElement('span');
        dots.className = 'day-dots';
        if (bucket.hasSaving) {
          const d = document.createElement('span');
          d.className = 'dot saving';
          dots.appendChild(d);
        }
        if (bucket.hasExpense) {
          const d = document.createElement('span');
          d.className = 'dot expense';
          dots.appendChild(d);
        }
        top.appendChild(dots);
      }
      cell.appendChild(top);

      if (bucket) {
        const netVal = fromCents(bucket.netCents);
        const netEl = document.createElement('span');
        netEl.className = `day-net ${netVal > 0 ? 'pos' : netVal < 0 ? 'neg' : 'zero'}`;
        netEl.textContent = formatCompactMoney(netVal);
        cell.appendChild(netEl);
      }

      cell.addEventListener('click', () => {
        if (state.selectedDate !== dateKey) {
          exitEditMode();
          state.selectedDate = dateKey;
          renderAll();
        }
        el.entryAmount.focus({ preventScroll: true });
      });

      fragment.appendChild(cell);
    }

    el.calendarGrid.appendChild(fragment);
  }

  function buildEntryRow(entry, showDate) {
    const li = document.createElement('li');
    li.className = 'entry-item';

    const main = document.createElement('div');
    main.className = 'entry-main';

    const desc = document.createElement('div');
    desc.className = 'entry-desc';
    desc.textContent = entry.description;
    desc.title = entry.description;
    main.appendChild(desc);

    const sub = document.createElement('div');
    sub.className = 'entry-sub';
    sub.textContent = showDate
      ? `${formatReadableDate(entry.date, false)} · ${entry.type === 'saving' ? 'Saving' : 'Expense'}`
      : entry.type === 'saving'
        ? 'Saving'
        : 'Expense';
    main.appendChild(sub);

    const right = document.createElement('div');
    right.className = 'entry-right';

    const amt = document.createElement('span');
    amt.className = `entry-amount ${entry.type}`;
    amt.textContent = entry.type === 'saving'
      ? `+${formatMoney(entry.amount)}`
      : `−${formatMoney(entry.amount)}`;
    right.appendChild(amt);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'mini-btn';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEdit(entry));
    right.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-btn del';
    delBtn.textContent = 'Del';
    delBtn.addEventListener('click', () => deleteEntry(entry.id));
    right.appendChild(delBtn);

    li.appendChild(main);
    li.appendChild(right);
    return li;
  }

  function renderDayPanel(agg) {
    el.selectedDateHeading.textContent = formatReadableDate(state.selectedDate, true);
    const bucket = agg.byDate.get(state.selectedDate);
    const dayNet = bucket ? fromCents(bucket.netCents) : 0;

    el.selectedDayNet.textContent = formatMoney(dayNet, state.settings.currency, true);
    el.selectedDayNet.className = `day-net-pill ${dayNet > 0 ? 'pos' : dayNet < 0 ? 'neg' : ''}`;

    const items = bucket
      ? [...bucket.items].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      : [];

    el.dayEntryCount.textContent = items.length === 1 ? '1 entry' : `${items.length} entries`;
    el.dayEntriesList.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = 'No entries recorded for this date yet.';
      el.dayEntriesList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach((entry) => fragment.appendChild(buildEntryRow(entry, false)));
    el.dayEntriesList.appendChild(fragment);
  }

  function renderLedger() {
    const query = el.searchInput.value.trim().toLowerCase();
    const typeFilter = el.filterType.value;
    const scope = el.filterScope.value;
    const monthKey = getDisplayedMonthKey();

    const filtered = state.entries
      .filter((entry) => {
        if (scope === 'month' && getMonthKey(entry.date) !== monthKey) return false;
        if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
        if (query && !entry.description.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || 0) - (a.createdAt || 0);
      });

    el.ledgerCount.textContent = filtered.length === 1 ? '1 record' : `${filtered.length} records`;
    el.ledgerList.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = 'No matching transactions found.';
      el.ledgerList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    filtered.forEach((entry) => fragment.appendChild(buildEntryRow(entry, true)));
    el.ledgerList.appendChild(fragment);
  }

  function renderFormMode() {
    const isSaving = state.entryType === 'saving';
    el.tabSaving.classList.toggle('is-active', isSaving);
    el.tabSaving.setAttribute('aria-selected', String(isSaving));
    el.tabExpense.classList.toggle('is-active', !isSaving);
    el.tabExpense.setAttribute('aria-selected', String(!isSaving));

    el.descLabel.textContent = isSaving ? 'Note (optional)' : 'Used for (required)';
    el.entryDescription.placeholder = isSaving
      ? 'e.g., Allowance, Freelance, Bonus'
      : 'e.g., Books, Bus pass, Snacks';

    if (state.editingId) {
      el.submitEntryBtn.textContent = 'Update Entry';
      el.cancelEditBtn.hidden = false;
    } else {
      el.submitEntryBtn.textContent = isSaving ? 'Save Amount' : 'Deduct Expense';
      el.cancelEditBtn.hidden = true;
    }

    el.submitEntryBtn.classList.toggle('btn-primary', isSaving);
    el.submitEntryBtn.classList.toggle('btn-expense-submit', !isSaving);
  }

  function renderAll() {
    renderCurrencyLabels();
    const agg = computeAggregates();
    renderSummary(agg);
    renderCalendar(agg);
    renderDayPanel(agg);
    renderLedger();
    renderFormMode();
  }

  // ===== CRUD Actions =====
  function showFormError(msg) {
    el.formError.textContent = msg;
    el.formError.hidden = false;
  }

  function clearFormError() {
    el.formError.textContent = '';
    el.formError.hidden = true;
  }

  function startEdit(entry) {
    state.editingId = entry.id;
    state.selectedDate = entry.date;
    const dt = parseDateKey(entry.date);
    state.viewYear = dt.getFullYear();
    state.viewMonth = dt.getMonth();
    state.entryType = entry.type;

    el.entryAmount.value = String(entry.amount);
    el.entryDescription.value = entry.description;
    clearFormError();
    renderAll();
    el.entryAmount.focus();
  }

  function exitEditMode() {
    state.editingId = null;
    el.entryAmount.value = '';
    el.entryDescription.value = '';
    clearFormError();
    renderFormMode();
  }

  function deleteEntry(id) {
    const idx = state.entries.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const [removed] = state.entries.splice(idx, 1);
    if (state.editingId === id) {
      exitEditMode();
    }
    state.lastDeleted = { entry: removed, index: idx };
    saveEntries();
    renderAll();
    showToast(`Deleted "${removed.description}".`, true);
  }

  function undoDelete() {
    if (!state.lastDeleted) return;
    const { entry, index } = state.lastDeleted;
    state.lastDeleted = null;
    const safeIdx = Math.min(Math.max(0, index), state.entries.length);
    state.entries.splice(safeIdx, 0, entry);
    saveEntries();
    renderAll();
    hideToast();
  }

  // ===== Toast =====
  let toastTimer = null;

  function showToast(message, allowUndo = false) {
    clearTimeout(toastTimer);
    el.toastMessage.textContent = message;
    el.toastUndoBtn.hidden = !allowUndo;
    el.toast.hidden = false;
    toastTimer = setTimeout(() => {
      hideToast();
      state.lastDeleted = null;
    }, allowUndo ? 6000 : 3200);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    el.toast.hidden = true;
  }

  // ===== File Exports & Import =====
  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJson() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      entries: state.entries
    };
    triggerDownload(
      JSON.stringify(payload, null, 2),
      `savings-backup-${todayKey}.json`,
      'application/json'
    );
    showToast('JSON backup downloaded.');
  }

  function exportCsv() {
    const header = ['Date', 'Type', 'Amount', 'Description'].join(',');
    const rows = [...state.entries]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => [
        csvCell(entry.date),
        csvCell(entry.type),
        String(entry.amount),
        csvCell(entry.description)
      ].join(','));
    triggerDownload([header, ...rows].join('\n'), `savings-ledger-${todayKey}.csv`, 'text/csv;charset=utf-8');
    showToast('CSV ledger downloaded.');
  }

  async function importJson(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawEntries = Array.isArray(parsed) ? parsed : parsed.entries;
      if (!Array.isArray(rawEntries)) {
        showToast('Invalid backup file format.');
        return;
      }

      const existingIds = new Set(state.entries.map((e) => e.id));
      let added = 0;
      let skipped = 0;

      for (const item of rawEntries) {
        if (!validateEntry(item)) {
          skipped += 1;
          continue;
        }
        const id = typeof item.id === 'string' && item.id ? item.id : generateId();
        if (existingIds.has(id)) {
          skipped += 1;
          continue;
        }
        state.entries.push({
          id,
          date: item.date,
          type: item.type,
          amount: fromCents(toCents(item.amount)),
          description: item.description.trim().slice(0, 120) || (item.type === 'saving' ? 'Saving' : 'Expense'),
          createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now()
        });
        existingIds.add(id);
        added += 1;
      }

      saveEntries();
      renderAll();
      showToast(`Imported ${added} entries${skipped ? ` (${skipped} skipped)` : ''}.`);
    } catch {
      showToast('Could not read JSON backup file.');
    }
  }

  // ===== Event Listeners =====
  el.themeSelect.addEventListener('change', () => {
    state.settings.theme = el.themeSelect.value;
    saveSettings();
    applyTheme(state.settings.theme);
  });

  el.compactToggleBtn.addEventListener('click', () => {
    state.settings.compact = !state.settings.compact;
    saveSettings();
    applyCompactMode(state.settings.compact);
  });

  el.prevMonthBtn.addEventListener('click', () => {
    state.viewMonth -= 1;
    if (state.viewMonth < 0) {
      state.viewMonth = 11;
      state.viewYear -= 1;
    }
    renderAll();
  });

  el.nextMonthBtn.addEventListener('click', () => {
    state.viewMonth += 1;
    if (state.viewMonth > 11) {
      state.viewMonth = 0;
      state.viewYear += 1;
    }
    renderAll();
  });

  el.todayBtn.addEventListener('click', () => {
    const now = new Date();
    exitEditMode();
    state.viewYear = now.getFullYear();
    state.viewMonth = now.getMonth();
    state.selectedDate = toDateKey(now);
    renderAll();
  });

  [el.tabSaving, el.tabExpense].forEach((tab) => {
    tab.addEventListener('click', () => {
      state.entryType = tab.dataset.type;
      clearFormError();
      renderFormMode();
    });
  });

  document.querySelectorAll('.preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const add = Number(chip.dataset.preset);
      const current = Number(el.entryAmount.value);
      const base = Number.isFinite(current) && current > 0 ? current : 0;
      el.entryAmount.value = String(fromCents(toCents(base + add)));
      clearFormError();
      el.entryAmount.focus();
    });
  });

  el.entryForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearFormError();

    const amountNum = Number(el.entryAmount.value.trim());
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1000000000) {
      showFormError('Enter a valid amount greater than 0.');
      el.entryAmount.focus();
      return;
    }

    const cleanAmount = fromCents(toCents(amountNum));
    let description = el.entryDescription.value.trim();

    if (state.entryType === 'expense' && !description) {
      showFormError('Please enter what this expense was used for.');
      el.entryDescription.focus();
      return;
    }

    if (state.entryType === 'saving' && !description) {
      description = 'Saving';
    }

    if (state.editingId) {
      const target = state.entries.find((e) => e.id === state.editingId);
      if (target) {
        target.type = state.entryType;
        target.amount = cleanAmount;
        target.description = description;
        saveEntries();
        exitEditMode();
        renderAll();
        showToast('Entry updated.');
        return;
      }
    }

    state.entries.push({
      id: generateId(),
      date: state.selectedDate,
      type: state.entryType,
      amount: cleanAmount,
      description,
      createdAt: Date.now()
    });

    saveEntries();
    el.entryAmount.value = '';
    el.entryDescription.value = '';
    renderAll();
    showToast(
      state.entryType === 'saving'
        ? `Added ${formatMoney(cleanAmount)} saving.`
        : `Deducted ${formatMoney(cleanAmount)} expense.`
    );
  });

  el.cancelEditBtn.addEventListener('click', exitEditMode);

  el.searchInput.addEventListener('input', renderLedger);
  el.filterType.addEventListener('change', renderLedger);
  el.filterScope.addEventListener('change', renderLedger);

  // Settings modal
  function openSettings() {
    el.currencySelect.value = state.settings.currency;
    el.monthlyGoalInput.value = state.settings.monthlyGoal > 0 ? String(state.settings.monthlyGoal) : '';
    resetConfirmBtn();
    el.settingsModal.showModal();
  }

  el.settingsBtn.addEventListener('click', openSettings);
  el.editGoalBtn.addEventListener('click', openSettings);
  el.closeSettingsBtn.addEventListener('click', () => el.settingsModal.close());

  el.settingsModal.addEventListener('click', (event) => {
    if (event.target === el.settingsModal) {
      el.settingsModal.close();
    }
  });

  el.saveSettingsBtn.addEventListener('click', () => {
    state.settings.currency = el.currencySelect.value;
    const rawGoal = Number(el.monthlyGoalInput.value.trim());
    state.settings.monthlyGoal = Number.isFinite(rawGoal) && rawGoal > 0 ? fromCents(toCents(rawGoal)) : 0;
    saveSettings();
    renderAll();
    el.settingsModal.close();
    showToast('Settings saved.');
  });

  el.exportJsonBtn.addEventListener('click', exportJson);
  el.exportCsvBtn.addEventListener('click', exportCsv);
  el.importJsonBtn.addEventListener('click', () => el.importJsonInput.click());
  el.importJsonInput.addEventListener('change', async () => {
    const file = el.importJsonInput.files && el.importJsonInput.files[0];
    if (file) {
      await importJson(file);
    }
    el.importJsonInput.value = '';
  });

  // Two-step Reset All confirmation
  let confirmClearTimer = null;
  function resetConfirmBtn() {
    clearTimeout(confirmClearTimer);
    el.clearAllBtn.classList.remove('is-confirming');
    el.clearAllBtn.textContent = 'Reset All Data';
  }

  el.clearAllBtn.addEventListener('click', () => {
    if (!el.clearAllBtn.classList.contains('is-confirming')) {
      el.clearAllBtn.classList.add('is-confirming');
      el.clearAllBtn.textContent = 'Click again to delete all entries';
      confirmClearTimer = setTimeout(resetConfirmBtn, 5000);
      return;
    }
    state.entries = [];
    exitEditMode();
    saveEntries();
    renderAll();
    resetConfirmBtn();
    el.settingsModal.close();
    showToast('All entries cleared.');
  });

  el.toastUndoBtn.addEventListener('click', undoDelete);

  // Offline status indicator
  function updateOnlineStatus() {
    el.offlineBadge.hidden = navigator.onLine;
  }
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);

  // Service worker registration (works on HTTPS / localhost)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // ===== Initialize =====
  applyTheme(state.settings.theme);
  applyCompactMode(state.settings.compact);
  updateOnlineStatus();
  renderAll();
})();
