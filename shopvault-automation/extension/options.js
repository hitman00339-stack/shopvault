const DEFAULT_BACKEND_URL = 'https://shopvault-backend-ul0n.onrender.com';

const form = document.getElementById('optionsForm');
const amazonDomainEl = document.getElementById('amazonDomain');
const sourceAccountEl = document.getElementById('sourceAccount');
const baseUrlEl = document.getElementById('shopvaultBaseUrl');
const resetUrlBtn = document.getElementById('resetUrlBtn');
const urlErrorEl = document.getElementById('urlError');
const extApiKeyEl = document.getElementById('extApiKey');
const receiverLocationEl = document.getElementById('receiverLocation');
const intervalEl = document.getElementById('intervalMinutes');
const statusEl = document.getElementById('status');

function normalizeBackendUrl(raw) {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/\S+/i.test(cleaned)) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
    return cleaned.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function showUrlError(msg) {
  if (!urlErrorEl) return;
  if (!msg) {
    urlErrorEl.hidden = true;
    urlErrorEl.textContent = '';
    return;
  }
  urlErrorEl.textContent = msg;
  urlErrorEl.hidden = false;
}

function clampInterval(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 30;
  return Math.min(240, Math.max(5, Math.round(n)));
}

async function restore() {
  const store = await chrome.storage.local.get('config');
  const cfg = store?.config || {};
  amazonDomainEl.value =
    cfg.amazonDomain === 'www.amazon.com' ? 'www.amazon.com' : 'www.amazon.in';
  if (sourceAccountEl) {
    const sa = String(cfg.sourceAccount || 'auto').toLowerCase();
    sourceAccountEl.value = ['rajat', 'vikas', 'satyendra', 'auto'].includes(sa) ? sa : 'auto';
  }
  const storedUrl = normalizeBackendUrl(cfg.shopvaultBaseUrl || cfg.backendUrl || '');
  baseUrlEl.value = storedUrl || DEFAULT_BACKEND_URL;
  showUrlError('');
  extApiKeyEl.value = cfg.extApiKey || cfg.apiKey || '';
  receiverLocationEl.value = cfg.receiverLocation || '';
  intervalEl.value = String(clampInterval(cfg.intervalMinutes ?? 30));
}

if (resetUrlBtn) {
  resetUrlBtn.addEventListener('click', () => {
    baseUrlEl.value = DEFAULT_BACKEND_URL;
    showUrlError('');
    statusEl.textContent = 'Reset to default Render backend URL. Click Save Settings to persist.';
  });
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showUrlError('');
  const rawBaseUrl = baseUrlEl.value.trim();
  const baseUrl = normalizeBackendUrl(rawBaseUrl);
  const extApiKey = extApiKeyEl.value.trim();

  if (!baseUrl) {
    showUrlError('Backend URL must be a valid https:// URL without trailing slash (e.g. ' + DEFAULT_BACKEND_URL + ').');
    statusEl.textContent = '';
    return;
  }
  if (!extApiKey) {
    statusEl.textContent = 'EXT_API_KEY is required.';
    return;
  }
  baseUrlEl.value = baseUrl;

  const config = {
    amazonDomain:
      amazonDomainEl.value === 'www.amazon.com'
        ? 'www.amazon.com'
        : 'www.amazon.in',
    sourceAccount: sourceAccountEl ? sourceAccountEl.value : 'auto',
    shopvaultBaseUrl: baseUrl,
    backendUrl: baseUrl,
    extApiKey,
    receiverLocation: receiverLocationEl.value.trim(),
    intervalMinutes: clampInterval(intervalEl.value),
  };

  intervalEl.value = String(config.intervalMinutes);
  await chrome.storage.local.set({ config });

  chrome.runtime.sendMessage({ type: 'CONFIG_SAVED' }, () => {
    statusEl.textContent = `Saved. Sync scheduled every ${config.intervalMinutes} min.`;
    setTimeout(() => {
      statusEl.textContent = '';
    }, 4000);
  });
});

void restore();
