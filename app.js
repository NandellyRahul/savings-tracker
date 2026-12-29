(() => {
  'use strict';

  const STORAGE_ENTRIES_KEY = 'mst_entries_v1';
  const STORAGE_SETTINGS_KEY = 'mst_settings_v1';

  const THEME_META_COLORS = {
    light: '#16a34a',
    dark: '#0f172a',
    forest: '#1f6f4a',
    midnight: '#080d1a',
    sunset: '#d95f36'
  };

  const DEFAULT_SETTINGS = {
    theme: 'auto-system',
    currency: '₹',
    compact: false
  };

  // ===== Date & Formatting Helpers =====
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getTodayKey() {
    return toDateKey(new Date());
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function isValidDateKey(val) {
    if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
    const dt = parseDateKey(val);
    return toDateKey(dt) === val;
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

  function formatTimestamp(ms) {
    if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) {
      return 'Time not recorded';
    }
    return new Date(Number(ms)).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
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

  function sanitizeAmountInput(input) {
    const start = input.selectionStart;
    const before = input.value;
    const sanitize = (str) => {
      const cleaned = str.replace(/[^0-9.]/g, '');
      const dotIndex = cleaned.indexOf('.');
      if (dotIndex === -1) return cleaned;
      const intPart = cleaned.slice(0, dotIndex);
      const decPart = cleaned.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2);
      return `${intPart}.${decPart}`;
    };

    const after = sanitize(before);
    if (after !== before) {
      input.value = after;
      if (typeof start === 'number') {
        const newPos = sanitize(before.slice(0, start)).length;
        input.setSelectionRange(newPos, newPos);
      }
    }
  }

  function normalizeType(rawType) {
    if (rawType === 'credit' || rawType === 'saving') return 'credit';
    if (rawType === 'debit' || rawType === 'expense') return 'debit';
    return null;
  }

  function normalizeMode(rawMode) {
    if (rawMode === 'online' || rawMode === 'cash') return rawMode;
    return 'untagged';
  }

  function normalizeEntry(item) {
    if (!item || typeof item !== 'object') return null;
    if (!isValidDateKey(item.date)) return null;
    const type = normalizeType(item.type);
    const amountNum = Number(item.amount);
    if (!type || !Number.isFinite(amountNum) || amountNum <= 0) return null;

    const descriptionRaw = typeof item.description === 'string' ? item.description.trim() : '';
    const mode = normalizeMode(item.mode);
    const createdAt = Number.isFinite(Number(item.createdAt)) && Number(item.createdAt) > 0
      ? Number(item.createdAt)
      : null;
    const updatedAt = Number.isFinite(Number(item.updatedAt)) && Number(item.updatedAt) > 0
      ? Number(item.updatedAt)
      : null;

    return {
      id: typeof item.id === 'string' && item.id ? item.id : generateId(),
      date: item.date,
      type,
      mode,
      amount: fromCents(toCents(amountNum)),
      description: descriptionRaw.slice(0, 120) || (type === 'credit' ? 'Credit' : 'Debit'),
      createdAt,
      updatedAt
    };
  }

  function labelForType(type) {
    return type === 'credit' ? 'Credit' : 'Debit';
  }

  function labelForMode(mode) {
    if (mode === 'online') return 'Online';
    if (mode === 'cash') return 'Cash';
    return 'Untagged';
  }

  // ===== Storage =====
  function loadEntries() {
    try {
      const raw = localStorage.getItem(STORAGE_ENTRIES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeEntry).filter(Boolean);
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

  // ===== State =====
  const bootNow = new Date();
  let lastKnownToday = toDateKey(bootNow);

  const state = {
    entries: loadEntries(),
    settings: loadSettings(),
    viewYear: bootNow.getFullYear(),
    viewMonth: bootNow.getMonth(),
    selectedDate: lastKnownToday,
    entryType: 'credit',
    entryMode: 'online',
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
    onlineBalanceChip: document.getElementById('onlineBalanceChip'),
    cashBalanceChip: document.getElementById('cashBalanceChip'),
    untaggedBalanceChip: document.getElementById('untaggedBalanceChip'),
    tillDateLabel: document.getElementById('tillDateLabel'),
    activeDaysBadge: document.getElementById('activeDaysBadge'),
    monthLabelCredit: document.getElementById('monthLabelCredit'),
    monthCredit: document.getElementById('monthCredit'),
    monthLabelDebit: document.getElementById('monthLabelDebit'),
    monthDebit: document.getElementById('monthDebit'),

    prevMonthBtn: document.getElementById('prevMonthBtn'),
    nextMonthBtn: document.getElementById('nextMonthBtn'),
    monthYearHeading: document.getElementById('monthYearHeading'),
    todayBtn: document.getElementById('todayBtn'),
    calendarGrid: document.getElementById('calendarGrid'),

    selectedDateMeta: document.getElementById('selectedDateMeta'),
    selectedDateHeading: document.getElementById('selectedDateHeading'),
    selectedDayNet: document.getElementById('selectedDayNet'),
    pastDateNotice: document.getElementById('pastDateNotice'),
    entryFormWrap: document.getElementById('entryFormWrap'),
    tabCredit: document.getElementById('tabCredit'),
    tabDebit: document.getElementById('tabDebit'),
    modeOnlineBtn: document.getElementById('modeOnlineBtn'),
    modeCashBtn: document.getElementById('modeCashBtn'),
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
    filterMode: document.getElementById('filterMode'),
    filterScope: document.getElementById('filterScope'),
    ledgerList: document.getElementById('ledgerList'),

    settingsModal: document.getElementById('settingsModal'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    currencySelect: document.getElementById('currencySelect'),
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
    el.themeColorMeta.setAttribute('content', THEME_META_COLORS[resolved] || '#16a34a');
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

  function checkDayRollover() {
    const currentToday = getTodayKey();
    if (currentToday !== lastKnownToday) {
      lastKnownToday = currentToday;
      exitEditMode();
      renderAll();
    }
  }

  setInterval(() => {
    if (state.settings.theme === 'auto-time') {
      applyTheme('auto-time');
    }
    checkDayRollover();
  }, 30000);

  window.addEventListener('focus', checkDayRollover);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkDayRollover();
  });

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
    let onlineCents = 0;
    let cashCents = 0;
    let untaggedCents = 0;
    let hasUntagged = false;
    let tillSelectedCents = 0;
    let monthCreditCents = 0;
    let monthDebitCents = 0;
    const activeDaysInMonth = new Set();
    const byDate = new Map();

    for (const entry of state.entries) {
      const cents = toCents(entry.amount);
      const signed = entry.type === 'credit' ? cents : -cents;
      allTimeCents += signed;

      if (entry.mode === 'online') onlineCents += signed;
      else if (entry.mode === 'cash') cashCents += signed;
      else {
        untaggedCents += signed;
        hasUntagged = true;
      }

      if (entry.date <= state.selectedDate) {
        tillSelectedCents += signed;
      }

      if (getMonthKey(entry.date) === monthKey) {
        activeDaysInMonth.add(entry.date);
        if (entry.type === 'credit') {
          monthCreditCents += cents;
        } else {
          monthDebitCents += cents;
        }
      }

      if (!byDate.has(entry.date)) {
        byDate.set(entry.date, { netCents: 0, hasCredit: false, hasDebit: false, items: [] });
      }
      const bucket = byDate.get(entry.date);
      bucket.netCents += signed;
      if (entry.type === 'credit') bucket.hasCredit = true;
      else bucket.hasDebit = true;
      bucket.items.push(entry);
    }

    return {
      allTime: fromCents(allTimeCents),
      online: fromCents(onlineCents),
      cash: fromCents(cashCents),
      untagged: fromCents(untaggedCents),
      hasUntagged,
      tillSelected: fromCents(tillSelectedCents),
      monthCredit: fromCents(monthCreditCents),
      monthDebit: fromCents(monthDebitCents),
      activeDaysCount: activeDaysInMonth.size,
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
    el.allTimeTotal.classList.toggle('text-debit', agg.allTime < 0);

    el.onlineBalanceChip.textContent = `Online: ${formatMoney(agg.online)}`;
    el.cashBalanceChip.textContent = `Cash: ${formatMoney(agg.cash)}`;
    el.untaggedBalanceChip.hidden = !agg.hasUntagged;
    if (agg.hasUntagged) {
      el.untaggedBalanceChip.textContent = `Untagged: ${formatMoney(agg.untagged)}`;
    }

    const shortSelected = formatReadableDate(state.selectedDate, false);
    el.tillDateLabel.textContent = `Till ${shortSelected}: ${formatMoney(agg.tillSelected)}`;

    const monthShort = new Date(state.viewYear, state.viewMonth, 1).toLocaleDateString('en-IN', { month: 'short' });
    el.activeDaysBadge.textContent =
      agg.activeDaysCount === 1
        ? `1 active day in ${monthShort}`
        : `${agg.activeDaysCount} active days in ${monthShort}`;

    el.monthLabelCredit.textContent = `Credited (${monthShort})`;
    el.monthLabelDebit.textContent = `Debited (${monthShort})`;
    el.monthCredit.textContent = formatMoney(agg.monthCredit);
    el.monthDebit.textContent = formatMoney(agg.monthDebit);
  }

  function renderCalendar(agg) {
    const currentToday = getTodayKey();
    const now = new Date();
    const isCurrentMonthOrLater =
      state.viewYear > now.getFullYear() ||
      (state.viewYear === now.getFullYear() && state.viewMonth >= now.getMonth());

    el.monthYearHeading.textContent = formatMonthYear(state.viewYear, state.viewMonth);
    el.nextMonthBtn.disabled = isCurrentMonthOrLater;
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
      const isToday = dateKey === currentToday;
      const isFuture = dateKey > currentToday;
      const isPast = dateKey < currentToday;
      const bucket = agg.byDate.get(dateKey);

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell';
      if (isToday) cell.classList.add('is-today');
      else if (isPast) cell.classList.add('is-past');
      else if (isFuture) cell.classList.add('is-future');

      if (!isFuture && dateKey === state.selectedDate) {
        cell.classList.add('is-selected');
      }

      cell.dataset.date = dateKey;

      let ariaLabel = formatReadableDate(dateKey, true);
      if (isFuture) {
        cell.disabled = true;
        cell.setAttribute('aria-disabled', 'true');
        ariaLabel += ' (upcoming date, locked)';
        cell.title = 'Upcoming dates cannot be selected';
      } else {
        if (isToday) ariaLabel += ' (today, editable)';
        else ariaLabel += ' (past date, view only)';
        if (bucket) {
          const netVal = fromCents(bucket.netCents);
          ariaLabel += `, Net ${formatMoney(netVal, state.settings.currency, true)}`;
          cell.title = `${formatReadableDate(dateKey, false)} · Net: ${formatMoney(netVal, state.settings.currency, true)}${isPast ? ' (view only)' : ''}`;
        }
        cell.setAttribute('aria-pressed', String(dateKey === state.selectedDate));
      }
      cell.setAttribute('aria-label', ariaLabel);

      const top = document.createElement('div');
      top.className = 'day-top';

      const num = document.createElement('span');
      num.className = 'day-number';
      num.textContent = String(day);
      top.appendChild(num);

      if (bucket && !isFuture) {
        const dots = document.createElement('span');
        dots.className = 'day-dots';
        if (bucket.hasCredit) {
          const d = document.createElement('span');
          d.className = 'dot credit';
          dots.appendChild(d);
        }
        if (bucket.hasDebit) {
          const d = document.createElement('span');
          d.className = 'dot debit';
          dots.appendChild(d);
        }
        top.appendChild(dots);
      }
      cell.appendChild(top);

      if (bucket && !isFuture) {
        const netVal = fromCents(bucket.netCents);
        const netEl = document.createElement('span');
        netEl.className = `day-net ${netVal > 0 ? 'pos' : netVal < 0 ? 'neg' : 'zero'}`;
        netEl.textContent = formatCompactMoney(netVal);
        cell.appendChild(netEl);
      }

      if (!isFuture) {
        cell.addEventListener('click', () => {
          if (dateKey > getTodayKey()) return;
          if (state.selectedDate !== dateKey) {
            exitEditMode();
            state.selectedDate = dateKey;
            renderAll();
          }
          if (dateKey === getTodayKey()) {
            el.entryAmount.focus({ preventScroll: true });
          }
        });
      }

      fragment.appendChild(cell);
    }

    el.calendarGrid.appendChild(fragment);
  }

  function buildEntryRow(entry, showDate) {
    const isEditable = entry.date === getTodayKey();
    const li = document.createElement('li');
    li.className = 'entry-item';

    const main = document.createElement('div');
    main.className = 'entry-main';

    const desc = document.createElement('div');
    desc.className = 'entry-desc';
    desc.textContent = entry.description;
    desc.title = entry.description;
    main.appendChild(desc);

    const metaLine = document.createElement('div');
    metaLine.className = 'entry-meta-line';

    const typePill = document.createElement('span');
    typePill.className = `pill ${entry.type}`;
    typePill.textContent = labelForType(entry.type);
    metaLine.appendChild(typePill);

    const modePill = document.createElement('span');
    modePill.className = `pill ${entry.mode}`;
    modePill.textContent = labelForMode(entry.mode);
    metaLine.appendChild(modePill);

    if (showDate) {
      const dateSpan = document.createElement('span');
      dateSpan.textContent = formatReadableDate(entry.date, false);
      metaLine.appendChild(dateSpan);
    }
    main.appendChild(metaLine);

    const timeLine = document.createElement('div');
    timeLine.className = 'entry-time';
    const createdLabel = formatTimestamp(entry.createdAt);
    timeLine.textContent = entry.updatedAt
      ? `${createdLabel} (edited ${formatTimestamp(entry.updatedAt)})`
      : createdLabel;
    main.appendChild(timeLine);

    const right = document.createElement('div');
    right.className = 'entry-right';

    const amt = document.createElement('span');
    amt.className = `entry-amount ${entry.type}`;
    amt.textContent = entry.type === 'credit'
      ? `+${formatMoney(entry.amount)}`
      : `−${formatMoney(entry.amount)}`;
    right.appendChild(amt);

    if (isEditable) {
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
    }

    li.appendChild(main);
    li.appendChild(right);
    return li;
  }

  function renderDayPanel(agg) {
    const isTodaySelected = state.selectedDate === getTodayKey();
    el.selectedDateMeta.textContent = isTodaySelected ? "Today (Editable)" : 'Past Date (Read-Only)';
    el.selectedDateHeading.textContent = formatReadableDate(state.selectedDate, true);

    el.entryFormWrap.hidden = !isTodaySelected;
    el.pastDateNotice.hidden = isTodaySelected;

    const bucket = agg.byDate.get(state.selectedDate);
    const dayNet = bucket ? fromCents(bucket.netCents) : 0;

    el.selectedDayNet.textContent = formatMoney(dayNet, state.settings.currency, true);
    el.selectedDayNet.className = `day-net-pill ${dayNet > 0 ? 'pos' : dayNet < 0 ? 'neg' : ''}`;

    const items = bucket
      ? [...bucket.items].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      : [];

    el.dayEntryCount.textContent = items.length === 1 ? '1 transaction' : `${items.length} transactions`;
    el.dayEntriesList.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = isTodaySelected
        ? 'No transactions recorded for today yet.'
        : 'No transactions were made on this date.';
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
    const modeFilter = el.filterMode.value;
    const scope = el.filterScope.value;
    const monthKey = getDisplayedMonthKey();

    const filtered = state.entries
      .filter((entry) => {
        if (scope === 'month' && getMonthKey(entry.date) !== monthKey) return false;
        if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
        if (modeFilter !== 'all' && entry.mode !== modeFilter) return false;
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
    const isCredit = state.entryType === 'credit';
    el.tabCredit.classList.toggle('is-active', isCredit);
    el.tabCredit.setAttribute('aria-selected', String(isCredit));
    el.tabDebit.classList.toggle('is-active', !isCredit);
    el.tabDebit.setAttribute('aria-selected', String(!isCredit));

    const isOnline = state.entryMode === 'online';
    el.modeOnlineBtn.classList.toggle('is-active', isOnline);
    el.modeOnlineBtn.setAttribute('aria-pressed', String(isOnline));
    el.modeCashBtn.classList.toggle('is-active', !isOnline);
    el.modeCashBtn.setAttribute('aria-pressed', String(!isOnline));

    el.descLabel.textContent = isCredit ? 'Note (optional)' : 'Used for (required)';
    el.entryDescription.placeholder = isCredit
      ? 'e.g., Allowance, Freelance, Refund'
      : 'e.g., Groceries, Bus pass, Snacks';

    if (state.editingId) {
      el.submitEntryBtn.textContent = 'Update Transaction';
      el.cancelEditBtn.hidden = false;
    } else {
      el.submitEntryBtn.textContent = isCredit ? 'Add Credit' : 'Add Debit';
      el.cancelEditBtn.hidden = true;
    }

    el.submitEntryBtn.classList.toggle('btn-primary', isCredit);
    el.submitEntryBtn.classList.toggle('btn-debit-submit', !isCredit);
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
    if (entry.date !== getTodayKey()) {
      showToast('Past transactions cannot be edited.');
      return;
    }
    state.editingId = entry.id;
    state.selectedDate = entry.date;
    const dt = parseDateKey(entry.date);
    state.viewYear = dt.getFullYear();
    state.viewMonth = dt.getMonth();
    state.entryType = entry.type;
    state.entryMode = entry.mode === 'cash' ? 'cash' : 'online';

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
    if (state.entries[idx].date !== getTodayKey()) {
      showToast('Past transactions cannot be modified.');
      return;
    }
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
      app: 'GallaPette',
      version: 2,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      entries: state.entries
    };
    triggerDownload(
      JSON.stringify(payload, null, 2),
      `gallapette-backup-${getTodayKey()}.json`,
      'application/json'
    );
    showToast('JSON backup downloaded.');
  }

  function exportCsv() {
    const header = ['Date', 'Timestamp', 'Type', 'Mode', 'Amount', 'Description'].join(',');
    const rows = [...state.entries]
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return (a.createdAt || 0) - (b.createdAt || 0);
      })
      .map((entry) => [
        csvCell(entry.date),
        csvCell(formatTimestamp(entry.createdAt)),
        csvCell(labelForType(entry.type)),
        csvCell(labelForMode(entry.mode)),
        String(entry.amount),
        csvCell(entry.description)
      ].join(','));
    triggerDownload([header, ...rows].join('\n'), `gallapette-ledger-${getTodayKey()}.csv`, 'text/csv;charset=utf-8');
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

      for (const raw of rawEntries) {
        const entry = normalizeEntry(raw);
        if (!entry) {
          skipped += 1;
          continue;
        }
        if (existingIds.has(entry.id)) {
          skipped += 1;
          continue;
        }
        state.entries.push(entry);
        existingIds.add(entry.id);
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
    const now = new Date();
    if (
      state.viewYear > now.getFullYear() ||
      (state.viewYear === now.getFullYear() && state.viewMonth >= now.getMonth())
    ) {
      return;
    }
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

  [el.tabCredit, el.tabDebit].forEach((tab) => {
    tab.addEventListener('click', () => {
      state.entryType = tab.dataset.type;
      clearFormError();
      renderFormMode();
    });
  });

  [el.modeOnlineBtn, el.modeCashBtn].forEach((btn) => {
    btn.addEventListener('click', () => {
      state.entryMode = btn.dataset.mode;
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

  el.entryAmount.addEventListener('input', () => {
    sanitizeAmountInput(el.entryAmount);
    clearFormError();
  });

  el.entryForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearFormError();

    const currentToday = getTodayKey();
    if (state.selectedDate !== currentToday) {
      showFormError('Transactions can only be added or edited on today’s date.');
      renderAll();
      return;
    }

    const amountNum = Number(el.entryAmount.value.trim());
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1000000000) {
      showFormError('Enter a valid amount greater than 0.');
      el.entryAmount.focus();
      return;
    }

    const cleanAmount = fromCents(toCents(amountNum));
    let description = el.entryDescription.value.trim();

    if (state.entryType === 'debit' && !description) {
      showFormError('Please enter what this debit was used for.');
      el.entryDescription.focus();
      return;
    }

    if (state.entryType === 'credit' && !description) {
      description = 'Credit';
    }

    if (state.editingId) {
      const target = state.entries.find((e) => e.id === state.editingId);
      if (!target || target.date !== currentToday) {
        showFormError('Only today’s transactions can be edited.');
        exitEditMode();
        return;
      }
      target.type = state.entryType;
      target.mode = state.entryMode;
      target.amount = cleanAmount;
      target.description = description;
      target.updatedAt = Date.now();
      saveEntries();
      exitEditMode();
      renderAll();
      showToast('Transaction updated.');
      return;
    }

    state.entries.push({
      id: generateId(),
      date: currentToday,
      type: state.entryType,
      mode: state.entryMode,
      amount: cleanAmount,
      description,
      createdAt: Date.now(),
      updatedAt: null
    });

    saveEntries();
    el.entryAmount.value = '';
    el.entryDescription.value = '';
    renderAll();
    showToast(
      `Added ${formatMoney(cleanAmount)} ${labelForType(state.entryType)} (${labelForMode(state.entryMode)}).`
    );
  });

  el.cancelEditBtn.addEventListener('click', exitEditMode);

  el.searchInput.addEventListener('input', renderLedger);
  el.filterType.addEventListener('change', renderLedger);
  el.filterMode.addEventListener('change', renderLedger);
  el.filterScope.addEventListener('change', renderLedger);

  // Settings modal
  function openSettings() {
    el.currencySelect.value = state.settings.currency;
    resetConfirmBtn();
    el.settingsModal.showModal();
  }

  el.settingsBtn.addEventListener('click', openSettings);
  el.closeSettingsBtn.addEventListener('click', () => el.settingsModal.close());

  el.settingsModal.addEventListener('click', (event) => {
    if (event.target === el.settingsModal) {
      el.settingsModal.close();
    }
  });

  el.saveSettingsBtn.addEventListener('click', () => {
    state.settings.currency = el.currencySelect.value;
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
