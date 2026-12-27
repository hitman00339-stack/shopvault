function initPopup() {
  const statusEl = document.getElementById('status');
  const lastSyncText = document.getElementById('lastSyncText');
  const countsText = document.getElementById('countsText');
  const skippedText = document.getElementById('skippedText');
  const arrivingText = document.getElementById('arrivingText');
  const errorText = document.getElementById('errorText');
  const syncBtn = document.getElementById('syncBtn');
  const optionsBtn = document.getElementById('optionsBtn');

  if (!syncBtn || !optionsBtn || !statusEl) return;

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
    errorText.textContent = String(msg || 'Sync failed.');
    errorText.hidden = false;
  }

  function renderSyncState(syncState) {
    if (syncState && syncState.running) {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Syncing…';
      const progress =
        syncState.total > 0
          ? ` (${syncState.current ?? 0}/${syncState.total} orders)`
          : '';
      const phase = syncState.phase ? ` — ${syncState.phase}` : '';
      statusEl.textContent = `Syncing…${progress}${phase}. May take 1–5 min with 1–2s Amazon delays.`;
      return true;
    }
    syncBtn.disabled = false;
    syncBtn.textContent = 'Sync Now';
    return false;
  }

  function renderLastSync(lastSync) {
    if (!lastSync) {
      lastSyncText.textContent = 'Last sync: Never';
      countsText.textContent = 'Orders: 0 · Pushed: 0';
      skippedText.hidden = true;
      arrivingText.textContent = 'Arriving today: 0';
      errorText.hidden = true;
      return;
    }

    lastSyncText.textContent = `Last sync: ${formatSyncTime(lastSync.at)}`;
    const unchangedPart =
      lastSync.unchanged > 0 ? ` · Unchanged: ${lastSync.unchanged}` : '';
    countsText.textContent = `Orders: ${lastSync.count ?? 0} · Pushed: ${lastSync.pushed ?? 0}${unchangedPart}`;
    arrivingText.textContent = `Arriving today: ${lastSync.arrivingToday ?? 0}`;

    const skipped = Array.isArray(lastSync.skipped) ? lastSync.skipped : [];
    if (skipped.length > 0) {
      const first = skipped[0];
      const summary =
        typeof first === 'string'
          ? first
          : `${first.orderNumber || 'Order'}: ${first.reason || 'Skipped'}`;
      skippedText.textContent = `Skipped (${skipped.length}): ${summary}`;
      skippedText.hidden = false;
    } else {
      skippedText.hidden = true;
    }

    const errs = Array.isArray(lastSync.errors) ? lastSync.errors : [];
    if (errs.length > 0) {
      showError(errs[0]);
    } else {
      errorText.hidden = true;
    }
  }

  async function refreshPopup() {
    try {
      const store = await chrome.storage.local.get(['lastSync', 'syncState']);
      renderLastSync(store?.lastSync || null);
      const isRunning = renderSyncState(store?.syncState || null);
      if (!isRunning) {
        statusEl.textContent = 'Ready to sync orders from 23 Dec 2026 onward.';
      }
    } catch (err) {
      showError(`Could not read sync status: ${err?.message || String(err)}`);
    }
  }

  function sendSyncMessage() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'SYNC_NOW' }, (response) => {
          const lastErr = chrome.runtime.lastError;
          if (lastErr) {
            resolve({
              ok: false,
              reason: lastErr.message || 'Could not reach background service worker.',
            });
            return;
          }
          resolve(response || { ok: false, reason: 'No response from background worker.' });
        });
      } catch (err) {
        resolve({
          ok: false,
          reason: err?.message || 'Failed to send SYNC_NOW message.',
        });
      }
    });
  }

  syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true;
    syncBtn.textContent = 'Syncing…';
    errorText.hidden = true;
    statusEl.textContent =
      'Syncing… This may take 1–5 min due to 1–2s Amazon delays. Keep Chrome open.';

    let keepDisabled = false;
    try {
      const res = await sendSyncMessage();
      if (res && res.alreadyRunning) {
        keepDisabled = true;
        statusEl.textContent =
          res.reason || 'Sync is already running (may take 1–5 min). Please wait…';
        return;
      }

      await refreshPopup();

      if (!res || res.ok === false) {
        const msg =
          res?.reason ||
          (Array.isArray(res?.errors) && res.errors[0]) ||
          'Sync failed.';
        statusEl.textContent = 'Sync finished with an error.';
        showError(msg);
      } else {
        statusEl.textContent = `Done — Orders: ${res.count ?? 0}, Pushed: ${res.pushed ?? 0}${res.unchanged ? `, Unchanged: ${res.unchanged}` : ''}.`;
      }
    } catch (err) {
      const msg = err?.message || String(err);
      statusEl.textContent = 'Sync failed.';
      showError(msg);
    } finally {
      if (!keepDisabled) {
        syncBtn.disabled = false;
        syncBtn.textContent = 'Sync Now';
      }
    }
  });

  optionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.lastSync) {
        renderLastSync(changes.lastSync.newValue || null);
      }
      if (changes.syncState) {
        const running = renderSyncState(changes.syncState.newValue || null);
        if (!running && syncBtn.disabled === false) {
          void refreshPopup();
        }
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
