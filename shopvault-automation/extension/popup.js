function initPopup() {
  const statusEl = document.getElementById('status');
  const lastSyncText = document.getElementById('lastSyncText');
  const errorText = document.getElementById('errorText');
  const configWarn = document.getElementById('configWarn');
  const configWarnText = document.getElementById('configWarnText');
  const warnOptionsBtn = document.getElementById('warnOptionsBtn');

  const kpiDetected = document.getElementById('kpiDetected');
  const kpiReady = document.getElementById('kpiReady');
  const kpiAdded = document.getElementById('kpiAdded');
  const kpiSkipped = document.getElementById('kpiSkipped');
  const kpiFailed = document.getElementById('kpiFailed');
  const kpiDuplicates = document.getElementById('kpiDuplicates');

  const previewBtn = document.getElementById('previewBtn');
  const syncBtn = document.getElementById('syncBtn');
  const optionsBtn = document.getElementById('optionsBtn');
  const previewActions = document.getElementById('previewActions');
  const confirmPushBtn = document.getElementById('confirmPushBtn');
  const cancelPreviewBtn = document.getElementById('cancelPreviewBtn');
  const retryRow = document.getElementById('retryRow');
  const retryFailedBtn = document.getElementById('retryFailedBtn');

  const listSection = document.getElementById('listSection');
  const listTitle = document.getElementById('listTitle');
  const listCount = document.getElementById('listCount');
  const whySkippedBox = document.getElementById('whySkippedBox');
  const whySkippedSummary = document.getElementById('whySkippedSummary');
  const whySkippedList = document.getElementById('whySkippedList');
  const itemList = document.getElementById('itemList');

  if (!previewBtn || !syncBtn || !optionsBtn || !statusEl) return;

  function formatSyncTime(iso) {
    if (!iso) return 'Never';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return 'Never';
    return dt.toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function showError(msg) {
    const clean = String(msg || '').trim();
    if (!clean) {
      errorText.hidden = true;
      return;
    }
    errorText.textContent = clean;
    errorText.hidden = false;
  }

  function setBusy(busy, labelText) {
    previewBtn.disabled = busy;
    syncBtn.disabled = busy;
    confirmPushBtn.disabled = busy;
    cancelPreviewBtn.disabled = busy;
    retryFailedBtn.disabled = busy;
    if (busy && labelText) {
      statusEl.textContent = labelText;
    }
  }

  function setKpis({ detected, ready, added, skipped, failed, duplicates }) {
    kpiDetected.textContent = String(detected ?? 0);
    kpiReady.textContent = String(ready ?? 0);
    kpiAdded.textContent = String(added ?? 0);
    kpiSkipped.textContent = String(skipped ?? 0);
    kpiFailed.textContent = String(failed ?? 0);
    kpiDuplicates.textContent = String(duplicates ?? 0);
  }

  function renderWhySkipped(skipItems) {
    if (!whySkippedBox || !whySkippedSummary || !whySkippedList) return;
    while (whySkippedList.firstChild) {
      whySkippedList.removeChild(whySkippedList.firstChild);
    }
    const list = Array.isArray(skipItems) ? skipItems : [];
    if (list.length === 0) {
      whySkippedBox.hidden = true;
      return;
    }
    whySkippedSummary.textContent = `Why skipped? (${list.length})`;
    list.slice(0, 60).forEach((raw) => {
      const it = typeof raw === 'string' ? { orderNumber: 'Order', reason: raw, status: 'SKIPPED' } : (raw || {});
      const row = document.createElement('div');
      row.className = 'why-skipped-item';
      const code = String(it.status || 'SKIPPED').trim();
      const reason = String(it.reason || code).trim();
      row.title = reason;
      const badge = document.createElement('span');
      badge.className = 'why-skipped-code';
      badge.textContent = code;
      row.appendChild(badge);
      const label = [
        it.orderNumber ? String(it.orderNumber) : '',
        it.productTitle && it.productTitle !== 'Unknown item' ? String(it.productTitle) : '',
      ].filter(Boolean).join(' — ');
      const detail = reason.startsWith(code) ? reason.slice(code.length).replace(/^:\s*/, '') : reason;
      row.appendChild(document.createTextNode(`${label ? `${label}: ` : ''}${detail || reason}`));
      whySkippedList.appendChild(row);
    });
    whySkippedBox.hidden = false;
  }

  function clearList() {
    while (itemList.firstChild) {
      itemList.removeChild(itemList.firstChild);
    }
    if (whySkippedBox) {
      whySkippedBox.hidden = true;
    }
  }

  function createItemRow(item, kind) {
    const row = document.createElement('div');
    row.className = 'item';
    row.setAttribute('role', 'listitem');

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const imgUrl = String(item.productImageUrl || '').trim();
    if (/^https?:\/\//i.test(imgUrl)) {
      const img = document.createElement('img');
      img.src = imgUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => {
        if (img.parentNode === thumb) {
          thumb.removeChild(img);
          thumb.textContent = 'SV';
        }
      });
      thumb.appendChild(img);
    } else {
      thumb.textContent = 'SV';
    }
    row.appendChild(thumb);

    const body = document.createElement('div');
    body.className = 'item-body';

    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = String(item.productTitle || item.orderNumber || 'Order item');
    body.appendChild(title);

    const metaParts = [];
    if (item.orderNumber) metaParts.push(item.orderNumber);
    if (item.asin) metaParts.push(`ASIN ${item.asin}`);
    if (item.trackingId) metaParts.push(`TRK ${item.trackingId}`);
    if (item.available) metaParts.push(`Qty ${item.available}`);
    if (item.isVine) {
      metaParts.push('₹0 Vine');
    } else if (typeof item.totalAmount === 'number') {
      metaParts.push(`₹${item.totalAmount}`);
    }
    if (item.receiverLocation) metaParts.push(item.receiverLocation);
    if (item.sourceAccountDisplay) metaParts.push(`Acct: ${item.sourceAccountDisplay}`);
    if (item.orderPlacedAt) metaParts.push(`Placed: ${String(item.orderPlacedAt).slice(0, 10)}`);
    if (item.updateOnly) metaParts.push('EXPECTED update');
    if (item.deliveryStatus) metaParts.push(item.deliveryStatus);
    if (item.shipToName) metaParts.push(`Ship to: ${item.shipToName}`);
    if (item.isNirmalAddress) metaParts.push('Nirmal Address');

    const sub = document.createElement('div');
    sub.className = 'item-sub';
    sub.textContent = metaParts.join(' · ') || 'No metadata';
    body.appendChild(sub);

    const reasonText = String(item.reason || item.error || '').trim();
    if (reasonText) {
      const reasonEl = document.createElement('div');
      reasonEl.className = kind === 'fail' ? 'reason reason--fail' : 'reason';
      reasonEl.textContent = reasonText;
      reasonEl.title = reasonText;
      body.appendChild(reasonEl);
    }

    row.appendChild(body);

    const pill = document.createElement('span');
    pill.className =
      kind === 'ready'
        ? 'pill pill--ready'
        : kind === 'dup'
          ? 'pill pill--dup'
          : kind === 'fail'
            ? 'pill pill--fail'
            : 'pill pill--skip';
    pill.textContent =
      kind === 'ready'
        ? 'Ready'
        : kind === 'dup'
          ? 'Dupe'
          : kind === 'fail'
            ? 'Failed'
            : 'Skipped';
    row.appendChild(pill);

    return row;
  }

  function renderState(store) {
    const syncState = store?.syncState || null;
    const pendingBatch = store?.pendingBatch || null;
    const lastSync = store?.lastSync || null;

    if (syncState && syncState.running) {
      if (syncState.retrying || /waking up/i.test(String(syncState.phase || ''))) {
        setBusy(true, String(syncState.phase || 'Server waking up… retrying'));
      } else {
        const progress =
          syncState.total > 0
            ? ` (${syncState.current ?? 0}/${syncState.total})`
            : '';
        const phase = syncState.phase ? ` — ${syncState.phase}` : '';
        setBusy(true, `Running${progress}${phase}…`);
      }
    } else {
      setBusy(false);
      if (pendingBatch) {
        statusEl.textContent = 'Preview ready. Review items and click Confirm & Push.';
      } else if (lastSync) {
        const failedCount = lastSync.failedCount ?? (lastSync.failedItems?.length || 0);
        statusEl.textContent =
          failedCount > 0
            ? `Last run finished with ${failedCount} failed item(s).`
            : 'Ready to scan last 20 days (+ EXPECTED updates).';
      } else {
        statusEl.textContent = 'Ready to scan last 20 days (+ EXPECTED updates).';
      }
    }

    clearList();

    if (pendingBatch) {
      const readyItems = Array.isArray(pendingBatch.readyItems) ? pendingBatch.readyItems : [];
      const dupItems = Array.isArray(pendingBatch.duplicateItems) ? pendingBatch.duplicateItems : [];
      const skipItems = Array.isArray(pendingBatch.skippedItems) ? pendingBatch.skippedItems : [];
      const failItems = Array.isArray(pendingBatch.failedItems) ? pendingBatch.failedItems : [];

      lastSyncText.textContent = `Preview scanned: ${formatSyncTime(pendingBatch.at)} · Arriving today: ${pendingBatch.arrivingToday ?? 0}`;
      setKpis({
        detected: pendingBatch.detectedCount ?? readyItems.length + dupItems.length + skipItems.length,
        ready: readyItems.length,
        added: lastSync?.added ?? 0,
        skipped: skipItems.length,
        failed: failItems.length,
        duplicates: dupItems.length,
      });

      previewActions.hidden = false;
      confirmPushBtn.textContent = `Confirm & Push (${readyItems.length})`;
      confirmPushBtn.disabled = Boolean(syncState?.running) || readyItems.length === 0;
      retryRow.hidden = true;

      const combined = [
        ...readyItems.map((it) => ({ it, kind: 'ready' })),
        ...skipItems.map((it) => ({ it, kind: 'skip' })),
        ...dupItems.map((it) => ({ it, kind: 'dup' })),
        ...failItems.map((it) => ({ it, kind: 'fail' })),
      ];
      renderWhySkipped(skipItems);
      if (combined.length > 0) {
        listTitle.textContent = 'Preview Batch';
        listCount.textContent = `${combined.length} item(s)`;
        const byTracking = new Map();
        const ungrouped = [];
        for (const entry of combined.slice(0, 60)) {
          const trk = String(entry.it?.trackingId || '').trim().toUpperCase();
          if (trk && entry.kind === 'ready') {
            if (!byTracking.has(trk)) byTracking.set(trk, []);
            byTracking.get(trk).push(entry);
          } else {
            ungrouped.push(entry);
          }
        }
        for (const [trk, groupEntries] of byTracking.entries()) {
          if (groupEntries.length > 1) {
            const box = document.createElement('div');
            box.className = 'pkg-group';
            const head = document.createElement('div');
            head.className = 'pkg-group-head';
            head.textContent = `Package ${trk} — ${groupEntries.length} orders`;
            box.appendChild(head);
            groupEntries.forEach(({ it, kind }) => box.appendChild(createItemRow(it, kind)));
            itemList.appendChild(box);
          } else {
            itemList.appendChild(createItemRow(groupEntries[0].it, groupEntries[0].kind));
          }
        }
        ungrouped.forEach(({ it, kind }) => itemList.appendChild(createItemRow(it, kind)));
        listSection.hidden = false;
      } else {
        listSection.hidden = true;
      }
      showError(failItems[0]?.error || '');
      return;
    }

    previewActions.hidden = true;

    if (!lastSync) {
      lastSyncText.textContent = 'Last sync: Never · Arriving today: 0';
      setKpis({ detected: 0, ready: 0, added: 0, skipped: 0, failed: 0, duplicates: 0 });
      retryRow.hidden = true;
      listSection.hidden = true;
      showError('');
      return;
    }

    const failedItems = Array.isArray(lastSync.failedItems) ? lastSync.failedItems : [];
    const skippedItems = Array.isArray(lastSync.skipped) ? lastSync.skipped : [];
    const failedCount = lastSync.failedCount ?? failedItems.length;
    const skippedCount = lastSync.skippedCount ?? skippedItems.length;
    const addedCount = (lastSync.added ?? lastSync.pushed ?? 0) + (lastSync.updated ?? 0);

    lastSyncText.textContent = `Last sync: ${formatSyncTime(lastSync.at)} · Arriving today: ${lastSync.arrivingToday ?? 0}`;
    setKpis({
      detected: lastSync.count ?? 0,
      ready: lastSync.ready ?? 0,
      added: addedCount,
      skipped: skippedCount,
      failed: failedCount,
      duplicates: lastSync.duplicates ?? lastSync.unchanged ?? 0,
    });

    if (failedItems.some((it) => it && it.payload)) {
      const retryableCount = failedItems.filter((it) => it && it.payload).length;
      retryFailedBtn.textContent = `Retry Failed (${retryableCount})`;
      retryRow.hidden = false;
    } else {
      retryRow.hidden = true;
    }

    const notes = [
      ...failedItems.map((it) => ({ it, kind: 'fail' })),
      ...skippedItems.map((it) => ({ it: typeof it === 'string' ? { orderNumber: 'Order', reason: it } : it, kind: 'skip' })),
    ];
    renderWhySkipped(skippedItems);
    if (notes.length > 0) {
      listTitle.textContent = 'Skipped & Failed';
      listCount.textContent = `${notes.length}`;
      notes.slice(0, 40).forEach(({ it, kind }) => itemList.appendChild(createItemRow(it, kind)));
      listSection.hidden = false;
    } else {
      listSection.hidden = true;
    }

    const errs = Array.isArray(lastSync.errors) ? lastSync.errors : [];
    showError(errs[0] || '');
  }

  async function refreshPopup() {
    try {
      const store = await chrome.storage.local.get(['lastSync', 'syncState', 'pendingBatch']);
      renderState(store || {});
    } catch (err) {
      showError(`Could not read sync status: ${err?.message || String(err)}`);
    }
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          const lastErr = chrome.runtime.lastError;
          if (lastErr) {
            resolve({
              ok: false,
              reason: lastErr.message || 'Could not reach background worker.',
            });
            return;
          }
          resolve(response || { ok: false, reason: 'No response from background worker.' });
        });
      } catch (err) {
        resolve({ ok: false, reason: err?.message || 'Failed to send message.' });
      }
    });
  }

  function showConfigWarn(msg) {
    if (!configWarn || !configWarnText) return;
    const clean = String(msg || '').trim();
    if (!clean) {
      configWarn.hidden = true;
      configWarnText.textContent = '';
      return;
    }
    configWarnText.textContent = clean;
    configWarn.hidden = false;
  }

  async function ensureBackendConfiguredBeforeAction() {
    try {
      const store = await chrome.storage.local.get('config');
      const cfg = store?.config || {};
      const url = String(cfg.shopvaultBaseUrl || cfg.backendUrl || '').trim();
      if (!url) {
        showConfigWarn('Backend URL is empty. Open Options to review and save the default ShopVault Backend URL.');
        return false;
      }
      if (!/^https:\/\//i.test(url)) {
        showConfigWarn('Backend URL must start with https://. Open Options to update it.');
        return false;
      }
      showConfigWarn('');
      return true;
    } catch {
      return true;
    }
  }

  async function runAction(type, busyLabel) {
    showError('');
    showConfigWarn('');
    if (type === 'PREVIEW_SYNC' || type === 'SYNC_NOW') {
      const configured = await ensureBackendConfiguredBeforeAction();
      if (!configured) return;
    }
    setBusy(true, busyLabel);
    const res = await sendRuntimeMessage({ type });
    await refreshPopup();
    if (res && res.alreadyRunning) {
      setBusy(true, res.reason || 'Already running. Please wait…');
      return;
    }
    if (!res || res.ok === false) {
      const msg =
        res?.reason ||
        (Array.isArray(res?.errors) && res.errors[0]) ||
        'Action failed.';
      if (/backend url|ext_api_key|options/i.test(msg)) {
        showConfigWarn(msg);
      } else {
        showError(msg);
      }
      return;
    }
    if (res.preview) {
      statusEl.textContent = `Preview ready: ${res.ready ?? 0} ready, ${res.duplicates ?? 0} duplicate, ${res.skipped ?? 0} skipped.`;
    } else {
      statusEl.textContent = `Done — Added/Updated: ${res.pushed ?? 0}, Duplicates: ${res.duplicates ?? 0}, Skipped: ${res.skippedCount ?? 0}, Failed: ${res.failedCount ?? 0}.`;
    }
  }

  previewBtn.addEventListener('click', () => {
    void runAction('PREVIEW_SYNC', 'Scanning orders for preview…');
  });

  syncBtn.addEventListener('click', () => {
    void runAction('SYNC_NOW', 'Scanning & syncing orders…');
  });

  confirmPushBtn.addEventListener('click', () => {
    void runAction('PUSH_PENDING_BATCH', 'Pushing previewed batch…');
  });

  cancelPreviewBtn.addEventListener('click', () => {
    void runAction('CLEAR_PREVIEW', 'Clearing preview…');
  });

  retryFailedBtn.addEventListener('click', () => {
    void runAction('RETRY_FAILED', 'Retrying failed items…');
  });

  optionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  if (warnOptionsBtn) {
    warnOptionsBtn.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
  }

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.lastSync || changes.syncState || changes.pendingBatch) {
        void refreshPopup();
      }
    });
  }

  void refreshPopup();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPopup);
} else {
  initPopup();
}
