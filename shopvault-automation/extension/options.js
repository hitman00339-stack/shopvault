const form = document.getElementById('optionsForm');
const amazonDomainEl = document.getElementById('amazonDomain');
const sourceAccountEl = document.getElementById('sourceAccount');
const baseUrlEl = document.getElementById('shopvaultBaseUrl');
const extApiKeyEl = document.getElementById('extApiKey');
const receiverLocationEl = document.getElementById('receiverLocation');
const intervalEl = document.getElementById('intervalMinutes');
const statusEl = document.getElementById('status');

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
  baseUrlEl.value = cfg.shopvaultBaseUrl || '';
  extApiKeyEl.value = cfg.extApiKey || '';
  receiverLocationEl.value = cfg.receiverLocation || '';
  intervalEl.value = String(clampInterval(cfg.intervalMinutes ?? 30));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const baseUrl = baseUrlEl.value.trim().replace(/\/+$/, '');
  const extApiKey = extApiKeyEl.value.trim();

  if (!/^https?:\/\//i.test(baseUrl)) {
    statusEl.textContent = 'Enter a valid http:// or https:// backend URL.';
    return;
  }
  if (!extApiKey) {
    statusEl.textContent = 'EXT_API_KEY is required.';
    return;
  }

  const config = {
    amazonDomain:
      amazonDomainEl.value === 'www.amazon.com'
        ? 'www.amazon.com'
        : 'www.amazon.in',
    sourceAccount: sourceAccountEl ? sourceAccountEl.value : 'auto',
    shopvaultBaseUrl: baseUrl,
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
