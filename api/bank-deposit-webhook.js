/**
 * api/bank-deposit-webhook.js
 * نقطة استقبال إشعارات المشقاص (omqy.jawal) ورسائل بنك الكريمي (MFloos)
 * والمطابقة التلقائية الفورية مع أقل استهلاك ممكن لقراءات Firebase.
 */

import crypto from 'crypto';
import { dispatchSmsViaAdmin } from './sms-gateway.js';

const FIREBASE_PROJECT_ID = 'al-qahoum';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_RUN_QUERY = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;

const FCM_CONFIG = {
  projectId: 'al-qahoum',
  clientEmail: 'firebase-adminsdk-fbsvc@al-qahoum.iam.gserviceaccount.com',
  privateKey: `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDJKHCp23QDNxgJ
yY47GZQK4ypcyZQ0HFk05FwvqSxbU3oS+ozsNLjsGKMOjeAEKA4cgjtGCg0IJTjC
MflDck4QkyfT0N6X0A+PLKarFUQqJ4cy0+csVQ9bNNvESvufikgcmP64JSzsnx6Z
KE/aH4+TjlL0t0r8urLlN0usrM7GzjpuuMAYFXVuLTDptCW9iAXwuzamb+mIqnER
enizLYQZPvid3oFtUDNPUJUyjLCvmb3d38gaemkxhsEWQ0HeT8D+3p96NJv5/nt1
DWUmXxwL5lIN44f+m7wIzz8t0Uw6syXvSRGfzNymz+e3+PrWPoEAjhfLz2U43VO6
wTKP23vfAgMBAAECggEAL5AoU4FYRQpZ3LaTstWxc4GTGq1vJYMudJsqUPqnSlDK
pIIpoBA3SVvp8h8JwPHXpFYGveDShAKJESHP1mrImpKw8ByLBUpk422jWwCERZNj
HFmOZ6UVJHOzIw63wFlqA5kJYXEo1iopif1GJEUiJbmZU9OjH27lrd0NP578pXTi
QYH8mOhgLcr4+TNXlWmOlbbN52sjwFJrJ8xrlYtMm2iXd/p/wBkTdvqhgvYEqgF4
2aCqbVSi4lOf7iFHF7i0ykou5l07un6MYMMg1ceoxofYonC2pOk0n+r6J93a8FW3
mcbwCBhHCf/x7dUm++gfN8Nj8Pzo0yhMO+IS+kY3wQKBgQDyLJQgzvsFCMOWwZZ7
ESCVrcr6pAxyfOCim3QTyBhmTkda2nuBcR6uQedvCRtMX2rylruD5w1oatN5w6tt
bYAaYD9uF1DWapzADhOTYACR5fucB3oCOEBUh5dLq4njZMW7Kz0JTg0jCN0UrBGj
xgjLvF1pmXz0XE7pE+TFap6RbQKBgQDUpGb/2VfggDCHMD0byuo2yFWLNFQ2wfB5
DAmCn18Xmj7N/kyJZFMHwsUgYvERUHpYHNMNHzhmB7/L/EVGFZ80YZRV/Ib1aFsk
e7vO/AT090DDVfO/ThdQnznmPuAkzTGdQq71s0e8OP4gImL3GGsuueeIdS66FC2u
6Twhm8S++wKBgBVsyDYW2bJaUiN2QP/mRgG3/GssNEW0spLwOda+Lxpt9nYdOiv7
fAFipzz1i0q4blfD6hcDS/Ze7RKqsvHdbCXpOfNdcLNnfzKmjCjPp31A4X+uUab8
nwRbcpEpPeu2MKAcdSvrkdH1qMl5Z54bmQ+dPI5pG9rqh7irH+QvSJQJAoGBAM7p
hpwwxjTbJ910UBIqOgvClpLVAZki0DdJQjvLjoFuAuz5JUqPx8eGe8DO5hpeAB6b
NbbQCVYm9jesq0/OHFOhG/Erv7sup3lxuUdorf4cVfV9PqiJeWBm/7UOu5az4DJR
P+QvZn89yfJE453jMfCOz0BWHnjMx8Mqiut9Ik5fAoGBANWNqCXAob1pUnh9jc7K
BoJ1d/5pHw0G3FHpz05AyphQy8gn1Kt+hsVXIxsV0r88amKHtvIJ0klaU7tZnRqp
KiL8mOmR2G1vOFdwUi+uyTsHgvVMCcAJ3+vZJyo0mhl4xIfhgVR0BKLEG7iVoq4Y
3+Igewc3NgGCdTuVeCmhDhsO
-----END PRIVATE KEY-----`
};

const BANK_WEBHOOK_SECRET =
  process.env.BANK_WEBHOOK_SECRET || 'alqahoum_bank_secret_2026';
const COMPACT_LOG_DOC = 'bank_incoming_deposits/all';
const MAX_COMPACT_ITEMS = 1500;

function compactKey(uniqueKey = '') {
  if (uniqueKey.startsWith('mashqas_')) return `m_${uniqueKey.slice(8)}`;
  if (uniqueKey.startsWith('kuraimi_')) return `k_${uniqueKey.slice(8)}`;
  return uniqueKey;
}

function expandCompactItem(it) {
  const isMashqas = it.b === 'm';
  return {
    id: it.k || '',
    uniqueKey: it.k || '',
    bank: isMashqas ? 'mashqas' : 'kuraimi',
    bankName: isMashqas ? 'المشقاص للصرافة' : 'بنك الكريمي',
    amount: Number(it.a || 0),
    operationId: it.r || '',
    referenceNumber: it.r || '',
    accountNumber: it.ac || '',
    senderName: it.sn || '',
    receivedAt: it.t || '',
    status: it.st === 1 ? 'matched' : 'available',
    matchedUserName: it.mu || '',
    matchedRequestId: it.mr || '',
    rawText: it.raw || '',
  };
}

let cachedToken = null;
let cachedTokenExp = 0;

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && now < cachedTokenExp - 300) {
    return cachedToken;
  }
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: FCM_CONFIG.clientEmail,
    scope:
      'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  const data = `${b64(header)}.${b64(claim)}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(data);
  const jwt = `${data}.${signer.sign(FCM_CONFIG.privateKey, 'base64url')}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  cachedToken = json.access_token;
  cachedTokenExp = now + (json.expires_in || 3600);
  return cachedToken;
}

// ---------- Firestore Value Helpers ----------

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFsValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    return (v.arrayValue.values || []).map(fromFsValue);
  }
  if ('mapValue' in v) {
    return fromFsFields(v.mapValue.fields || {});
  }
  return null;
}

function fromFsFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function fsGetDoc(docPath, token) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`fsGetDoc(${docPath}) ${res.status}: ${await res.text()}`);
  }
  const doc = await res.json();
  return fromFsFields(doc.fields || {});
}

async function fsSetDoc(docPath, dataObj, token, mergeFields = null) {
  let url = `${FIRESTORE_BASE}/${docPath}`;
  if (Array.isArray(mergeFields) && mergeFields.length > 0) {
    const params = mergeFields
      .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
      .join('&');
    url += `?${params}`;
  }
  const fields = {};
  for (const [k, v] of Object.entries(dataObj)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`fsSetDoc(${docPath}) ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function fsRunQuery(structuredQuery, token) {
  const res = await fetch(FIRESTORE_RUN_QUERY, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    throw new Error(`fsRunQuery ${res.status}: ${await res.text()}`);
  }
  const rows = await res.json();
  return rows
    .filter((r) => r.document)
    .map((r) => ({
      id: r.document.name.split('/').pop(),
      ...fromFsFields(r.document.fields || {}),
    }));
}

// ---------- FCM Push Helpers ----------

async function sendFcmToTopic(topic, dataPayload, token) {
  const sendUrl = `https://fcm.googleapis.com/v1/projects/${FCM_CONFIG.projectId}/messages:send`;
  const stringData = {};
  for (const [k, v] of Object.entries(dataPayload)) {
    stringData[k] = String(v ?? '');
  }
  const res = await fetch(sendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        topic,
        android: {
          priority: 'HIGH',
        },
        data: stringData,
      },
    }),
  });
  return res.ok;
}

async function sendFcmToCustomer(fcmToken, { title, body, type = 'deposit_approved' }, token) {
  if (!fcmToken || typeof fcmToken !== 'string' || fcmToken.trim().length < 10) {
    return false;
  }
  const sendUrl = `https://fcm.googleapis.com/v1/projects/${FCM_CONFIG.projectId}/messages:send`;
  const res = await fetch(sendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token: fcmToken.trim(),
        notification: { title, body },
        android: {
          priority: 'HIGH',
          notification: {
            channel_id: 'alqahoum_notifications_channel',
            icon: 'ic_notification',
            sound: 'default',
            notification_priority: 'PRIORITY_MAX',
            visibility: 'PUBLIC',
          },
        },
        data: { title, body, type },
      },
    }),
  });
  return res.ok;
}

function detectBankKind(bankName = '', bankId = '') {
  const s = `${bankName} ${bankId}`.toLowerCase();
  if (s.includes('المشقاص') || s.includes('مشقاص') || s.includes('mashqas')) {
    return 'mashqas';
  }
  if (s.includes('الكريمي') || s.includes('كريمي') || s.includes('kuraimi')) {
    return 'kuraimi';
  }
  return 'other';
}

function isAuthorizedSecret(req) {
  const headerSecret = req.headers['x-webhook-secret'] || '';
  const querySecret = req.query?.secret || '';
  return (
    headerSecret === BANK_WEBHOOK_SECRET || querySecret === BANK_WEBHOOK_SECRET
  );
}

// ---------- Main Handler ----------

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, x-webhook-secret'
  );
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const token = await getAccessToken();

    // GET: Return logs & listener status for web dashboard (ONLY 2 Firestore reads total!)
    if (req.method === 'GET') {
      if (!isAuthorizedSecret(req)) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      const [statusDoc, compactDoc] = await Promise.all([
        fsGetDoc('system_status/auto_deposit_listener', token),
        fsGetDoc(COMPACT_LOG_DOC, token),
      ]);
      const rawItems = Array.isArray(compactDoc?.items) ? compactDoc.items : [];
      const logs = rawItems.map(expandCompactItem);
      return res.status(200).json({
        success: true,
        listenerStatus: statusDoc || { online: false, updatedAtMs: 0 },
        logs,
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method Not Allowed' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const action = body.action || 'incoming_deposit';

    // 1. Listener Status Update (from AlQahoumAdmin)
    if (action === 'listener_status') {
      if (!isAuthorizedSecret(req)) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      const online = Boolean(body.online);
      await fsSetDoc(
        'system_status/auto_deposit_listener',
        {
          online,
          updatedAtMs: Date.now(),
        },
        token
      );
      return res.status(200).json({ success: true, online });
    }

    // 2. Incoming Bank Notification / SMS (stored in single compact doc bank_incoming_deposits/all)
    if (action === 'incoming_deposit') {
      if (!isAuthorizedSecret(req)) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      const rawUniqueKey = String(body.uniqueKey || '').trim();
      const amount = Number(body.amount || 0);
      if (!rawUniqueKey || !amount || amount <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid payload' });
      }

      const k = compactKey(rawUniqueKey);
      const compactDoc = await fsGetDoc(COMPACT_LOG_DOC, token);
      const items = Array.isArray(compactDoc?.items) ? [...compactDoc.items] : [];

      const existing = items.find((x) => x && x.k === k);
      if (existing) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          status: existing.st === 1 ? 'matched' : 'available',
        });
      }

      const bankCode = String(body.bank || '') === 'mashqas' ? 'm' : 'k';
      const newEntry = {
        k,
        b: bankCode,
        a: amount,
        r: String(body.referenceNumber || body.operationId || ''),
        ac: String(body.accountNumber || ''),
        sn: String(body.senderName || ''),
        t: String(body.receivedAt || new Date().toISOString()),
        st: 0,
        raw: String(body.rawText || '').slice(0, 320),
      };

      const nextItems = [newEntry, ...items].slice(0, MAX_COMPACT_ITEMS);
      await fsSetDoc(COMPACT_LOG_DOC, { items: nextItems }, token, ['items']);
      return res.status(200).json({ success: true, stored: k });
    }

    // 3. Verify & Match Deposit (called by AlQahoum Customer App)
    if (action === 'verify_and_match_deposit') {
      const userId = String(body.userId || '').trim();
      const requestId = String(body.requestId || '').trim();
      const userName = String(body.userName || 'عميل').trim();
      const userPhone = String(body.userPhone || '').trim();
      const bankName = String(body.bankName || '').trim();
      const bankId = String(body.bankId || '').trim();
      const amount = Number(body.amount || 0);
      const reference = String(body.referenceNumber || body.accountNumber || '').trim();

      if (!userId || !requestId || !amount || amount <= 0) {
        return res.status(400).json({ success: false, error: 'Missing fields' });
      }

      const [statusDoc, compactDoc] = await Promise.all([
        fsGetDoc('system_status/auto_deposit_listener', token),
        fsGetDoc(COMPACT_LOG_DOC, token),
      ]);
      const listenerOnline = statusDoc?.online === true;
      const bankKind = detectBankKind(bankName, bankId);
      const compactItems = Array.isArray(compactDoc?.items) ? [...compactDoc.items] : [];

      let matchedIdx = -1;
      if (listenerOnline && reference && (bankKind === 'mashqas' || bankKind === 'kuraimi')) {
        if (bankKind === 'kuraimi') {
          matchedIdx = compactItems.findIndex(
            (it) =>
              it &&
              it.st === 0 &&
              it.k === `k_${reference}` &&
              Math.abs(Number(it.a || 0) - amount) < 0.01
          );
        } else if (bankKind === 'mashqas') {
          matchedIdx = compactItems.findIndex(
            (it) =>
              it &&
              it.st === 0 &&
              it.b === 'm' &&
              String(it.ac || '') === reference &&
              Math.abs(Number(it.a || 0) - amount) < 0.01
          );
        }
      }

      if (matchedIdx !== -1) {
        const matchedItem = compactItems[matchedIdx];
        compactItems[matchedIdx] = {
          ...matchedItem,
          st: 1,
          mu: userName,
          mr: requestId,
        };
        const nowIso = new Date().toISOString();
        const [userDoc, depDoc, histDoc, banksDoc, summaryDoc] = await Promise.all([
          fsGetDoc(`users/${userId}`, token),
          fsGetDoc(`users/${userId}/deposit_requests/requests`, token),
          fsGetDoc(`users/${userId}/transactions/history`, token),
          fsGetDoc('banks/all_banks', token).catch(() => null),
          fsGetDoc('finance_summary/summary', token).catch(() => null),
        ]);

        const prevBalance = Number(userDoc?.balance || 0);
        const newBalance = prevBalance + amount;

        const reqList = Array.isArray(depDoc?.requests) ? [...depDoc.requests] : [];
        let foundReq = false;
        for (let i = 0; i < reqList.length; i++) {
          const item = reqList[i];
          if (
            String(item.id || '') === requestId ||
            String(item.operationId || '') === requestId
          ) {
            reqList[i] = {
              ...item,
              status: 'approved',
              approvedAt: nowIso,
              autoApproved: true,
              matchedBankDocId: matchedItem.k,
            };
            foundReq = true;
            break;
          }
        }

        const histList = Array.isArray(histDoc?.list)
          ? [...histDoc.list]
          : Array.isArray(histDoc?.items)
          ? [...histDoc.items]
          : Array.isArray(histDoc?.transactions)
          ? [...histDoc.transactions]
          : [];
        const histKey = Array.isArray(histDoc?.list)
          ? 'list'
          : Array.isArray(histDoc?.items)
          ? 'items'
          : 'transactions';
        let foundHist = false;
        for (let i = 0; i < histList.length; i++) {
          if (String(histList[i]?.id || '') === requestId) {
            histList[i] = {
              ...histList[i],
              s: 'completed',
              r: 'موافق عليه',
              readiness: 'تمت الموافقة',
              pb: prevBalance,
              nb: newBalance,
              d: nowIso,
              note: `تم قبول وتغذية الرصيد بنجاح بمبلغ ${amount} ريال عبر ${bankName}`,
              notes: `تم قبول وتغذية الرصيد بنجاح بمبلغ ${amount} ريال عبر ${bankName}`,
            };
            foundHist = true;
            break;
          }
        }

        const writes = [
          fsSetDoc(COMPACT_LOG_DOC, { items: compactItems }, token, ['items']),
          fsSetDoc(`users/${userId}`, { balance: newBalance }, token, ['balance']),
        ];
        if (foundReq) {
          writes.push(
            fsSetDoc(
              `users/${userId}/deposit_requests/requests`,
              { requests: reqList },
              token,
              ['requests']
            )
          );
        }
        if (foundHist) {
          writes.push(
            fsSetDoc(
              `users/${userId}/transactions/history`,
              { [histKey]: histList, lastUpdated: nowIso },
              token,
              [histKey, 'lastUpdated']
            )
          );
        }

        // Update banks/all_banks and finance_summary/summary if available
        let updatedBanksTotal = null;
        if (banksDoc && Array.isArray(banksDoc.banks)) {
          const banksArr = [...banksDoc.banks];
          let matchedIdx = banksArr.findIndex((b) => String(b?.id || '') === bankId);
          if (matchedIdx === -1) {
            const targetNorm = bankName.trim().toLowerCase();
            matchedIdx = banksArr.findIndex((b) =>
              String(b?.bankName || b?.name || '').trim().toLowerCase().includes(targetNorm)
            );
          }
          if (matchedIdx !== -1) {
            const curBankBal = Number(banksArr[matchedIdx].balance || 0);
            banksArr[matchedIdx] = { ...banksArr[matchedIdx], balance: curBankBal + amount };
            updatedBanksTotal = banksArr.reduce((s, b) => s + Number(b?.balance || 0), 0);
            writes.push(
              fsSetDoc('banks/all_banks', { banks: banksArr }, token, ['banks']).catch(() => null)
            );
          }
        }
        if (summaryDoc) {
          const custTotal = Number(summaryDoc.customersTotal || 0) + amount;
          const banksTotal = updatedBanksTotal ?? Number(summaryDoc.banksTotal || 0);
          const cashBal = Number(summaryDoc.cashBalance || 0);
          const provBal = Number(summaryDoc.providerBalance || 0);
          writes.push(
            fsSetDoc(
              'finance_summary/summary',
              {
                customersTotal: custTotal,
                banksTotal,
                totalGeneral: cashBal + provBal + banksTotal,
                updatedAt: nowIso,
              },
              token,
              ['customersTotal', 'banksTotal', 'totalGeneral', 'updatedAt']
            ).catch(() => null)
          );
        }

        const targetPhone =
          String(userDoc?.phoneNumber || userDoc?.phone || userPhone || '').trim();

        await Promise.all([
          ...writes,
          sendFcmToCustomer(
            userDoc?.fcmToken,
            {
              title: 'تم قبول طلب الإيداع',
              body: `تم إضافة ${amount} ريال يمني إلى رصيدك عبر ${bankName} تلقائياً`,
              type: 'deposit_approved',
            },
            token
          ).catch(() => null),
          sendFcmToTopic(
            'deposit_alerts',
            {
              type: 'auto_deposit_success',
              title: 'عميل أكمل عملية إيداع',
              body: `تم اعتماد إيداع ${amount} ر.ي للعميل ${userName} (${bankName})`,
              userId,
              requestId,
              userName,
              userPhone: targetPhone,
              bankName,
              amount,
              referenceNumber: reference,
            },
            token
          ).catch(() => null),
          dispatchSmsViaAdmin({
            templateKey: 'deposit_approved',
            phone: targetPhone,
            vars: {
              amount,
              bank: bankName,
              balance: newBalance,
            },
          }).catch(() => null),
        ]);

        return res.status(200).json({
          success: true,
          matched: true,
          status: 'approved',
          newBalance,
        });
      }

      // Not matched -> trigger full-screen Pending Deposit Alarm on Admin immediately!
      await sendFcmToTopic(
        'deposit_alerts',
        {
          type: 'pending_deposit_alarm',
          title: 'طلب إيداع قيد المراجعة!',
          body: `طلب إيداع بمبلغ ${amount} ر.ي من ${userName} (${bankName})`,
          userId,
          requestId,
          userName,
          userPhone,
          bankName,
          amount,
          referenceNumber: reference,
          accountNumber: reference,
        },
        token
      );

      return res.status(200).json({
        success: true,
        matched: false,
        status: 'pending',
        listenerOnline,
      });
    }

    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (err) {
    console.error('[bank-deposit-webhook] Error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Internal Server Error',
    });
  }
}
