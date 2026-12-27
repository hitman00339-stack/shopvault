const lastSyncText = document.getElementById('lastSyncText');
const countsText = document.getElementById('countsText');
const arrivingText = document.getElementById('arrivingText');
const errorText = document.getElementById('errorText');
const syncBtn = document.getElementById('syncBtn');
const optionsBtn = document.getElementById('optionsBtn');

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

function renderLastSync(lastSync) {
  if (!lastSync) {
    lastSyncText.textContent = 'Last sync: Never';
    countsText.textContent = 'Orders: 0 · Pushed: 0';
    arrivingText.textContent = 'Arriving today: 0';
    errorText.hidden = true;
    return;
  }

  lastSyncText.textContent = `Last sync: ${formatSyncTime(lastSync.at)}`;
  countsText.textContent = `Orders: ${lastSync.count ?? 0} · Pushed: ${lastSync.pushed ?? 0}`;
  arrivingText.textContent = `Arriving today: ${lastSync.arrivingToday ?? 0}`;

  const errs = Array.isArray(lastSync.errors) ? lastSync.errors : [];
  if (errs.length > 0) {
    errorText.textContent = String(errs[0]);
    errorText.hidden = false;
  } else {
    errorText.hidden = true;
  }
}

async function refreshPopup() {
  const store = await chrome.storage.local.get('lastSync');
  renderLastSync(store?.lastSync || null);
}

syncBtn.addEventListener('click', () => {
  syncBtn.disabled = true;
  syncBtn.textContent = 'Syncing...';
  errorText.hidden = true;

  chrome.runtime.sendMessage({ type: 'SYNC_NOW' }, async (res) => {
    syncBtn.disabled = false;
    syncBtn.textContent = 'Sync Now';
    if (chrome.runtime.lastError) {
      errorText.textContent = chrome.runtime.lastError.message;
      errorText.hidden = false;
      return;
    }
    await refreshPopup();
    if (res && res.ok === false && Array.isArray(res.errors) && res.errors[0]) {
      errorText.textContent = res.errors[0];
      errorText.hidden = false;
    }
  });
});

optionsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

void refreshPopup();
