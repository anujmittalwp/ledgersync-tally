// ============================================================================
// LedgerSync - Live Web Dashboard Logic
// Multi-Company Real-time Tally Synchronization
// ============================================================================

let currentCompany = '';
let companiesList = [];

// DOM References
const companyDropdownToggle = document.getElementById('company-dropdown-toggle');
const companyDropdownMenu = document.getElementById('company-dropdown-menu');
const selectedCompanyName = document.getElementById('selected-company-name');

const kpiSales = document.getElementById('kpi-sales');
const kpiPurchases = document.getElementById('kpi-purchases');
const kpiReceivables = document.getElementById('kpi-receivables');
const kpiPayables = document.getElementById('kpi-payables');
const kpiCashBank = document.getElementById('kpi-cash-bank');

const tableRecentTransactions = document.getElementById('table-recent-transactions');
const listBankAccounts = document.getElementById('list-bank-accounts');
const tablePartiesList = document.getElementById('table-parties-list');
const tableAllVouchers = document.getElementById('table-all-vouchers');
const tableInventoryList = document.getElementById('table-inventory-list');

const btnRefresh = document.getElementById('btn-refresh');
const btnSyncTally = document.getElementById('btn-sync-tally');
const searchParties = document.getElementById('search-parties');

const modalCreateVoucher = document.getElementById('modal-create-voucher');
const btnOpenCreateVoucher = document.getElementById('btn-open-create-voucher');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelModal = document.getElementById('btn-cancel-modal');
const formCreateVoucher = document.getElementById('form-create-voucher');
const modalFeedback = document.getElementById('modal-feedback');

// ============================================================================
// INITIALIZATION & TAB ROUTING
// ============================================================================
async function init() {
  setupNavigation();
  await loadCompanies();
  await refreshCurrentCompanyData();

  // Auto-refresh every 10 seconds
  setInterval(() => {
    if (currentCompany) {
      loadDashboardData(false);
    }
  }, 10000);
}

function setupNavigation() {
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const targetTab = btn.getAttribute('data-tab');
      switchTab(targetTab);
    });
  });
}

function switchTab(tabId) {
  document.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));

  const navLink = document.querySelector(`[data-tab="${tabId}"]`);
  if (navLink) navLink.classList.add('active');

  const pane = document.getElementById(tabId);
  if (pane) pane.classList.add('active');
}

// ============================================================================
// COMPANY SELECTOR
// ============================================================================
async function loadCompanies() {
  try {
    const res = await fetch('/api/v1/companies');
    const data = await res.json();
    companiesList = data.companies || [];

    if (companiesList.length > 0) {
      if (!currentCompany) {
        currentCompany = companiesList[0].name;
      }
      selectedCompanyName.innerText = currentCompany;

      companyDropdownMenu.innerHTML = companiesList
        .map(
          (c) => `
        <div class="company-option ${c.name === currentCompany ? 'selected' : ''}" onclick="selectCompany('${escapeHtml(c.name)}')">
          <span>🏢 ${escapeHtml(c.name)}</span>
          <span class="badge-live">LIVE</span>
        </div>`
        )
        .join('');
    }
  } catch (err) {
    console.error('Failed to load companies:', err);
  }
}

companyDropdownToggle?.addEventListener('click', (e) => {
  e.stopPropagation();
  companyDropdownMenu.classList.toggle('show');
});

document.addEventListener('click', (e) => {
  if (!companyDropdownToggle?.contains(e.target) && !companyDropdownMenu?.contains(e.target)) {
    companyDropdownMenu?.classList.remove('show');
  }
});

window.selectCompany = async (compName) => {
  console.log(`Switching active company to: "${compName}"`);
  currentCompany = compName;
  selectedCompanyName.innerText = compName;
  companyDropdownMenu?.classList.remove('show');
  await loadCompanies();
  await refreshCurrentCompanyData();
};

async function refreshCurrentCompanyData() {
  if (!currentCompany) return;
  await Promise.all([
    loadDashboardData(true),
    loadParties(),
    loadInventory(),
  ]);
}

// ============================================================================
// LOAD DASHBOARD METRICS & RECENT TRANSACTIONS
// ============================================================================
async function loadDashboardData(showLoading = false) {
  if (!currentCompany) return;
  try {
    const res = await fetch(`/api/v1/dashboard/metrics?company=${encodeURIComponent(currentCompany)}`);
    const data = await res.json();
    if (!data.success) return;

    const m = data.metrics || {};
    kpiSales.innerText = formatCurrency(m.totalSales);
    kpiPurchases.innerText = formatCurrency(m.totalPurchases);
    kpiReceivables.innerText = formatCurrency(m.receivables);
    kpiPayables.innerText = formatCurrency(m.payables);

    let totalBank = 0;
    if (data.bankAccounts && data.bankAccounts.length > 0) {
      totalBank = data.bankAccounts.reduce((sum, b) => sum + (Number(b.balance) || 0), 0);
      listBankAccounts.innerHTML = data.bankAccounts
        .map(
          (b) => `
        <div class="bank-card">
          <div>
            <div class="bank-name">${escapeHtml(b.name)}</div>
            <div class="bank-type">${b.type}</div>
          </div>
          <div class="bank-balance">${formatCurrency(b.balance)}</div>
        </div>`
        )
        .join('');
    } else {
      listBankAccounts.innerHTML = `<div style="padding: 12px; color: #64748b; font-size: 12px;">No bank or cash accounts</div>`;
    }
    kpiCashBank.innerText = formatCurrency(totalBank);

    // Recent Transactions
    if (data.recentTransactions && data.recentTransactions.length > 0) {
      const rows = data.recentTransactions
        .map(
          (tx) => `
        <tr>
          <td style="font-weight: 600; color: #f8fafc;">${escapeHtml(tx.partyName || 'Cash')}</td>
          <td style="color: #94a3b8;"><span style="color: var(--accent-cyan);">${tx.voucherType}</span> #${escapeHtml(tx.voucherNumber || '')}</td>
          <td style="font-weight: 700;">${formatCurrency(tx.amount)}</td>
          <td><span class="badge-status">Synced</span></td>
        </tr>`
        )
        .join('');
      tableRecentTransactions.innerHTML = rows;

      tableAllVouchers.innerHTML = data.recentTransactions
        .map(
          (tx) => `
        <tr>
          <td>${tx.date || ''}</td>
          <td><span style="color: var(--accent-cyan); font-weight:600;">${tx.voucherType}</span></td>
          <td>#${escapeHtml(tx.voucherNumber || '')}</td>
          <td style="font-weight: 600;">${escapeHtml(tx.partyName || 'Cash')}</td>
          <td style="font-weight: 700;">${formatCurrency(tx.amount)}</td>
          <td><span class="badge-status">Synced</span></td>
        </tr>`
        )
        .join('');
    } else {
      tableRecentTransactions.innerHTML = `<tr><td colspan="4" style="text-align:center; color:#64748b; padding: 20px;">No vouchers recorded in "${escapeHtml(currentCompany)}"</td></tr>`;
      tableAllVouchers.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#64748b; padding: 20px;">No vouchers in "${escapeHtml(currentCompany)}"</td></tr>`;
    }
  } catch (err) {
    console.error('Failed to load metrics:', err);
  }
}

// ============================================================================
// LOAD PARTIES (SUNDRY DEBTORS & CREDITORS)
// ============================================================================
async function loadParties() {
  if (!currentCompany) return;
  try {
    const res = await fetch(`/api/v1/parties?company=${encodeURIComponent(currentCompany)}`);
    const data = await res.json();
    const parties = data.parties || [];

    renderPartiesTable(parties);

    searchParties?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      const filtered = parties.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.gstin && p.gstin.toLowerCase().includes(q)) ||
          (p.group && p.group.toLowerCase().includes(q))
      );
      renderPartiesTable(filtered);
    });
  } catch (err) {
    console.error('Failed to load parties:', err);
  }
}

function renderPartiesTable(list) {
  if (list.length > 0) {
    tablePartiesList.innerHTML = list
      .map(
        (p) => `
      <tr>
        <td style="font-weight: 700; color: #fff;">🏢 ${escapeHtml(p.name)}</td>
        <td style="color: #94a3b8;">${escapeHtml(p.group)}</td>
        <td style="color: #64748b; font-family: monospace;">${p.gstin || '-'}</td>
        <td style="font-weight: 700; color: ${p.balanceType === 'Cr' ? 'var(--accent-warning)' : 'var(--accent-cyan)'};">${formatCurrency(p.closingBalance)}</td>
        <td><span class="badge-status" style="background: rgba(56, 189, 248, 0.15); color: var(--accent-cyan);">${p.balanceType}</span></td>
      </tr>`
      )
      .join('');
  } else {
    tablePartiesList.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#64748b; padding: 20px;">No parties in "${escapeHtml(currentCompany)}"</td></tr>`;
  }
}

// ============================================================================
// LOAD INVENTORY
// ============================================================================
async function loadInventory() {
  if (!currentCompany) return;
  try {
    const res = await fetch(`/api/v1/items?company=${encodeURIComponent(currentCompany)}`);
    const data = await res.json();
    const items = data.items || [];

    if (items.length > 0) {
      tableInventoryList.innerHTML = items
        .map(
          (it) => `
        <tr>
          <td style="font-weight: 700; color: #fff;">📦 ${escapeHtml(it.name)}</td>
          <td style="color: #94a3b8;">${escapeHtml(it.parentGroup)}</td>
          <td style="font-weight: 700;">${it.closingBalanceQty} ${it.baseUnit}</td>
          <td>${formatCurrency(it.closingRate)}</td>
          <td style="font-weight: 700; color: var(--accent-cyan);">${formatCurrency(it.closingValue)}</td>
        </tr>`
        )
        .join('');
    } else {
      tableInventoryList.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#64748b; padding: 20px;">No stock items in "${escapeHtml(currentCompany)}"</td></tr>`;
    }
  } catch (err) {
    console.error('Failed to load inventory:', err);
  }
}

// ============================================================================
// REVERSE SYNC: CREATE VOUCHER (WEB -> TALLY)
// ============================================================================
btnOpenCreateVoucher?.addEventListener('click', () => {
  modalCreateVoucher.classList.add('show');
  modalFeedback.innerText = '';
});

btnCloseModal?.addEventListener('click', () => modalCreateVoucher.classList.remove('show'));
btnCancelModal?.addEventListener('click', () => modalCreateVoucher.classList.remove('show'));

formCreateVoucher?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const vchType = document.getElementById('vch-type').value;
  const party = document.getElementById('vch-party').value.trim();
  const amount = parseFloat(document.getElementById('vch-amount').value);
  const narration = document.getElementById('vch-narration').value.trim();

  const submitBtn = document.getElementById('btn-submit-voucher');
  submitBtn.disabled = true;
  submitBtn.innerText = 'Syncing to Tally...';
  modalFeedback.innerText = `Sending voucher to "${currentCompany}" in Tally Prime...`;
  modalFeedback.style.color = '#38bdf8';

  try {
    const res = await fetch('/api/v1/vouchers/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: currentCompany,
        voucherType: vchType,
        partyLedgerName: party,
        amount,
        narration,
      }),
    });
    const data = await res.json();

    if (data.success) {
      modalFeedback.innerText = `✅ Voucher created for "${currentCompany}"! (No: ${data.voucherNumber}). Will auto-import into Tally!`;
      modalFeedback.style.color = '#10b981';
      setTimeout(() => {
        modalCreateVoucher.classList.remove('show');
        formCreateVoucher.reset();
        refreshCurrentCompanyData();
      }, 1800);
    } else {
      modalFeedback.innerText = `❌ Error: ${data.message}`;
      modalFeedback.style.color = '#ef4444';
    }
  } catch (err) {
    modalFeedback.innerText = `❌ Failed: ${err.message}`;
    modalFeedback.style.color = '#ef4444';
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerText = 'Post to Tally Prime 🚀';
  }
});

// ============================================================================
// HELPERS
// ============================================================================
function formatCurrency(val) {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

btnRefresh?.addEventListener('click', () => {
  refreshCurrentCompanyData();
});

btnSyncTally?.addEventListener('click', () => {
  refreshCurrentCompanyData();
  alert('🔄 Triggered data refresh from Tally Prime!');
});

// Start
init();
