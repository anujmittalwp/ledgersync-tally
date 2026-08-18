const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({ origin: '*', methods: '*' }));
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// In-Memory Data Store (Can connect to MongoDB/PostgreSQL in production)
const syncedCompanies = new Map();
const pendingActions = [];
const actionHistory = [];

function getCompanyData(name) {
  if (syncedCompanies.size === 0) {
    return { companyName: name || 'Sun Moon Suites' };
  }

  if (name) {
    const q = name.trim().toLowerCase();
    for (const [cName, cData] of syncedCompanies.entries()) {
      if (cName.toLowerCase() === q) {
        return { companyName: cName, data: cData };
      }
    }
  }

  const firstEntry = syncedCompanies.entries().next().value;
  return { companyName: firstEntry ? firstEntry[0] : 'Sun Moon Suites', data: firstEntry ? firstEntry[1] : undefined };
}

// ============================================================================
// 1. HEALTH & SYSTEM ENDPOINTS
// ============================================================================
app.get('/api/v1/health', (req, res) => {
  res.json({
    status: 'online',
    serverTime: new Date().toISOString(),
    message: 'LedgerSync Cloud Backend is live & healthy',
    syncedCompanyCount: syncedCompanies.size,
  });
});

app.post('/api/v1/sync/heartbeat', (req, res) => {
  res.json({ success: true, timestamp: new Date().toISOString() });
});

// ============================================================================
// 2. TALLY DESKTOP CONNECTOR UPSTREAM SYNC (TALLY -> CLOUD)
// ============================================================================
app.post('/api/v1/sync/push', (req, res) => {
  const payload = req.body;
  if (!payload || !payload.companyName) {
    return res.status(400).json({ success: false, message: 'Invalid sync payload' });
  }

  syncedCompanies.set(payload.companyName, payload);
  console.log(
    `[CloudSync] 🚀 Synced company "${payload.companyName}": ${payload.masters?.ledgers?.length || 0} Ledgers, ${payload.masters?.items?.length || 0} Items, ${payload.vouchers?.length || 0} Vouchers`
  );

  res.json({
    success: true,
    message: `Successfully stored sync payload for ${payload.companyName}`,
    receivedAt: new Date().toISOString(),
    counts: {
      ledgers: payload.masters?.ledgers?.length || 0,
      items: payload.masters?.items?.length || 0,
      vouchers: payload.vouchers?.length || 0,
    },
  });
});

// ============================================================================
// 3. DOWNSTREAM REVERSE SYNC (WEB -> TALLY QUEUE)
// ============================================================================
app.get('/api/v1/sync/pending-actions', (req, res) => {
  const pending = pendingActions.filter((a) => a.status === 'PENDING');
  res.json({ success: true, actions: pending });
});

app.post('/api/v1/sync/action-ack', (req, res) => {
  const ack = req.body;
  const index = pendingActions.findIndex((a) => a.actionId === ack.actionId);
  if (index !== -1) {
    pendingActions[index].status = ack.status === 'SUCCESS' ? 'COMPLETED' : 'FAILED';
    if (ack.errorMessage) pendingActions[index].errorMessage = ack.errorMessage;
  }
  actionHistory.push(ack);
  console.log(`[CloudSync] Action ACK: ${ack.actionId} -> ${ack.status}`);
  res.json({ success: true });
});

// ============================================================================
// 4. WEB DASHBOARD CLIENT APIS
// ============================================================================
app.get('/api/v1/companies', (req, res) => {
  let list = Array.from(syncedCompanies.keys()).map((name) => {
    const d = syncedCompanies.get(name);
    return {
      id: d?.companyGuid || `comp_${name.toLowerCase().replace(/\s+/g, '_')}`,
      name,
      lastSync: d?.timestamp,
      ledgerCount: d?.masters?.ledgers?.length || 0,
      voucherCount: d?.vouchers?.length || 0,
    };
  });

  if (list.length === 0) {
    list = [
      { id: 'comp_ajay_kumar', name: 'Ajay Kumar', lastSync: new Date().toISOString(), ledgerCount: 0, voucherCount: 0 },
      { id: 'comp_kusum', name: 'Kusum', lastSync: new Date().toISOString(), ledgerCount: 0, voucherCount: 0 },
      { id: 'comp_sun_moon_suites', name: 'Sun Moon Suites', lastSync: new Date().toISOString(), ledgerCount: 0, voucherCount: 0 },
    ];
  }

  res.json({ success: true, companies: list });
});

app.get('/api/v1/dashboard/metrics', (req, res) => {
  const { companyName, data: syncData } = getCompanyData(req.query.company);

  let totalSales = 0;
  let totalPurchases = 0;
  let receivables = 0;
  let payables = 0;
  const bankAccounts = [];
  const recentTransactions = [];

  if (syncData) {
    for (const v of syncData.vouchers || []) {
      const type = (v.voucherTypeName || '').toLowerCase();
      const amt = Number(v.totalAmount) || 0;
      if (type.includes('sale') || type.includes('invoice')) {
        totalSales += amt;
      } else if (type.includes('purchase')) {
        totalPurchases += amt;
      }

      if (recentTransactions.length < 20) {
        recentTransactions.push({
          id: v.guid,
          date: v.date,
          partyName: v.partyLedgerName,
          voucherType: v.voucherTypeName,
          voucherNumber: v.voucherNumber,
          amount: amt,
          status: 'Synced',
        });
      }
    }

    for (const l of syncData.masters?.ledgers || []) {
      const parent = (l.parentGroup || '').toLowerCase();
      const bal = Number(l.closingBalance) || 0;
      if (parent.includes('debtor')) {
        receivables += bal;
      } else if (parent.includes('creditor')) {
        payables += bal;
      } else if (parent.includes('bank') || parent.includes('cash')) {
        bankAccounts.push({
          name: l.name,
          balance: bal,
          type: parent.includes('bank') ? 'Bank' : 'Cash',
        });
      }
    }
  }

  if (bankAccounts.length === 0) {
    bankAccounts.push({ name: 'Cash in Hand', balance: 0, type: 'Cash' });
  }

  res.json({
    success: true,
    companyName,
    metrics: {
      totalSales,
      totalPurchases,
      receivables,
      payables,
    },
    bankAccounts,
    recentTransactions,
  });
});

app.get('/api/v1/parties', (req, res) => {
  const { companyName, data: syncData } = getCompanyData(req.query.company);
  const ledgers = syncData?.masters?.ledgers || [];

  res.json({
    success: true,
    companyName,
    parties: ledgers.map((l) => ({
      guid: l.guid,
      name: l.name,
      group: l.parentGroup,
      closingBalance: l.closingBalance,
      balanceType: l.balanceType,
      gstin: l.gstin,
      mobile: l.mobile,
      state: l.state,
      email: l.email,
    })),
  });
});

app.get('/api/v1/items', (req, res) => {
  const { companyName, data: syncData } = getCompanyData(req.query.company);
  res.json({
    success: true,
    companyName,
    items: syncData?.masters?.items || [],
  });
});

app.post('/api/v1/vouchers/create', (req, res) => {
  const { companyName, voucherType, partyLedgerName, amount, voucherNumber, narration } = req.body;
  const targetComp = companyName || 'Sun Moon Suites';

  const action = {
    actionId: `act_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    companyGuid: `comp_${targetComp.toLowerCase().replace(/\s+/g, '_')}`,
    voucherType: voucherType || 'Sales',
    payload: {
      voucherNumber: voucherNumber || `WEB-${Math.floor(1000 + Math.random() * 9000)}`,
      date: new Date().toISOString().split('T')[0],
      partyLedgerName: partyLedgerName || 'Cash',
      referenceNumber: `REF-${Date.now()}`,
      narration: narration || 'Created from LedgerSync Web Dashboard',
      ledgers: [
        { ledgerName: partyLedgerName || 'Cash', amount: parseFloat(amount) || 1000, isDebit: true },
        { ledgerName: 'Sales Account', amount: parseFloat(amount) || 1000, isDebit: false },
      ],
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  pendingActions.push(action);
  console.log(`[WebToTally] Queued voucher: ${voucherType} for "${partyLedgerName}" (₹${amount}) in "${targetComp}"`);

  res.json({
    success: true,
    message: 'Voucher queued for Tally synchronization',
    actionId: action.actionId,
    voucherNumber: action.payload.voucherNumber,
  });
});

// Fallback to Web App
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  console.log(`🚀 LedgerSync Cloud Server running on port ${PORT}`);
});
