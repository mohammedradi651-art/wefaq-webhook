/**
 * api/offline-payment.js
 * معالجة طلبات التسديد بدون إنترنت البنكية (عبر رسائل SMS المشفرة بالتوكن الذكي)
 * التوكن المشفر: ##@{hash}@{timestamp}@{phone}@{amount}@{service}@{isPackage}@{isNorth}
 * يدعم الاستعلام اللحظي التلقائي للسلفة في السيرفر وتفعيل الباقة مباشرة
 */

import crypto from 'crypto';
import { dispatchSmsViaAdmin } from './sms-gateway.js';

const FIREBASE_PROJECT_ID = 'al-qahoum';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_RUN_QUERY = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;

const TELECOM_ENDPOINT = 'https://star26.vercel.app/api/telecom';
const TELECOM_API_KEY = 'star_27cwiz9sw1ehc7t38svv9am';
const WEBHOOK_SECRET =
  process.env.BANK_WEBHOOK_SECRET || 'alqahoum_bank_secret_2026';
const TOKEN_SECRET = 'alqahoum_offline_sec_2026';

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

let cachedToken = null;
let cachedTokenExp = 0;

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && now < cachedTokenExp - 300) return cachedToken;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const data = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: FCM_CONFIG.clientEmail,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  })}`;
  const s = crypto.createSign('RSA-SHA256');
  s.update(data);
  const jwt = `${data}.${s.sign(FCM_CONFIG.privateKey, 'base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const json = await res.json();
  cachedToken = json.access_token;
  cachedTokenExp = now + (json.expires_in || 3600);
  return cachedToken;
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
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
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) return fromFsFields(v.mapValue.fields || {});
  return null;
}

function fromFsFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = fromFsValue(v);
  return out;
}

async function fsGetDoc(path, token) {
  const res = await fetch(`${FIRESTORE_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  const doc = await res.json();
  return fromFsFields(doc.fields || {});
}

async function fsSetDoc(path, obj, token, mergeFields = null) {
  let url = `${FIRESTORE_BASE}/${path}`;
  if (Array.isArray(mergeFields) && mergeFields.length) {
    url += '?' + mergeFields.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  }
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

async function findUserByPhone(phone9, token) {
  for (const fieldName of ['phoneNumber', 'phone']) {
    const res = await fetch(FIRESTORE_RUN_QUERY, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'users' }],
          where: {
            fieldFilter: {
              field: { fieldPath: fieldName },
              op: 'EQUAL',
              value: { stringValue: phone9 },
            },
          },
          limit: 1,
        },
      }),
    });
    if (res.ok) {
      const rows = await res.json();
      const hit = rows.find((r) => r.document);
      if (hit) {
        return {
          uid: hit.document.name.split('/').pop(),
          ...fromFsFields(hit.document.fields || {}),
        };
      }
    }
  }
  return null;
}

function normalizePhone9(raw) {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.startsWith('00967')) d = d.slice(5);
  else if (d.startsWith('967') && d.length > 9) d = d.slice(3);
  if (d.startsWith('0') && d.length === 10) d = d.slice(1);
  return d;
}

/**
 * فك وفحص التوكن البنكي المشفر أو الكود التقليدي
 * الصيغة المشفرة: ##@{hash}@{timestamp}@{phone}@{amount}@{service}@{isPackage}@{isNorth}
 */
function parseOfflinePayload(raw) {
  const text = String(raw || '').trim();

  // فحص هل هو توكن بنكي مشفر
  if (text.startsWith('##@')) {
    const parts = text.split('@');
    // parts[0] = '##', parts[1] = hash, parts[2] = ts, parts[3] = phone, parts[4] = amount, parts[5] = service, parts[6] = isPackage, parts[7] = isNorth
    if (parts.length >= 6) {
      const hash = parts[1];
      const timestamp = Number(parts[2]);
      const target = normalizePhone9(parts[3]);
      const amount = Number(parts[4]);
      const serviceKey = parts[5].toUpperCase();
      const isPackage = parts[6] === 'Y';
      const isNorth = parts[7] === 'Y';

      // التحقق من صحة التوقيع الرقمي (Signature Verification)
      const cleanAmt = amount == Math.floor(amount) ? String(amount) : amount.toFixed(2);
      const pkgFlag = isPackage ? 'Y' : 'N';
      const northFlag = isNorth ? 'Y' : 'N';
      const rawForSign = `${TOKEN_SECRET}|${timestamp}|${target}|${cleanAmt}|${serviceKey}|${pkgFlag}|${northFlag}`;
      const expectedHash = crypto.createHash('md5').update(rawForSign).digest('hex');

      if (hash.toLowerCase() !== expectedHash.toLowerCase()) {
        return { error: 'invalid_signature' };
      }

      let label = 'تسديد رصيد';
      let service = 'yemen';
      if (serviceKey === 'YM') {
        service = isNorth ? 'ymnorth' : 'yemen';
        label = isNorth ? 'يمن موبايل (الشمال)' : 'يمن موبايل';
      } else if (serviceKey === 'YOU') {
        service = 'you';
        label = 'يو (YOU)';
      } else if (serviceKey === '4G') {
        service = 'yem4g';
        label = 'يمن فورجي';
      } else if (serviceKey === 'NET') {
        service = 'post';
        label = 'الهاتف والإنترنت الأرضي';
      }

      return {
        kind: 'telecom',
        service,
        label,
        target,
        amount,
        isPackage,
        isNorth,
        timestamp,
      };
    }
  }

  // دعم رجعي للكود العادي (Legacy Fallback)
  const legacyParts = text.split('*').map((p) => p.trim());
  if (legacyParts.length >= 3) {
    const prefix = legacyParts[0].toUpperCase();
    const target = normalizePhone9(legacyParts[1]);
    const amount = Number(legacyParts[2]);
    if (!target || !amount || amount <= 0) return null;

    if (prefix === 'YM') return { kind: 'telecom', service: 'yemen', label: 'يمن موبايل', target, amount, isPackage: false };
    if (prefix === 'YMN') return { kind: 'telecom', service: 'ymnorth', label: 'يمن موبايل (الشمال)', target, amount, isPackage: false };
    if (prefix === 'YOU') return { kind: 'telecom', service: 'you', label: 'يو (YOU)', target, amount, isPackage: false };
    if (prefix === '4G') return { kind: 'telecom', service: 'yem4g', label: 'يمن فورجي', target, amount, isPackage: false };
    if (prefix === 'NET') return { kind: 'telecom', service: 'post', label: 'الهاتف والإنترنت الأرضي', target, amount, isPackage: false };
  }

  return null;
}

/**
 * فحص سلفة يمن موبايل لحظياً عبر API الاتصالات
 */
async function queryYemenMobileSolfa(mobile) {
  try {
    const res = await fetch(TELECOM_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': TELECOM_API_KEY,
        Authorization: `Bearer ${TELECOM_API_KEY}`,
      },
      body: JSON.stringify({
        apiKey: TELECOM_API_KEY,
        service: 'yemen',
        action: 'query',
        mobile: mobile.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    const rawDesc = String(json.resultDesc || json.message || '').toLowerCase();
    const loanAmt = json.loan_amount ?? json.loanAmount ?? json.solfa_amount ?? json.solfa;
    if (loanAmt && Number(loanAmt) > 0) {
      return Number(loanAmt);
    }
    const match = rawDesc.match(/(?:سلفة|مبلغ)?\s*[:=]?\s*(\d+(?:\.\d+)?)/);
    if (match && match[1] && (rawDesc.includes('متسلف') || rawDesc.includes('سلفة')) && !rawDesc.includes('غير متسلف')) {
      return Number(match[1]);
    }
    return 0;
  } catch (_) {
    return 0;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-webhook-secret');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false });

  if (req.headers['x-webhook-secret'] !== WEBHOOK_SECRET) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const senderPhone = normalizePhone9(body.senderPhone || '');
    const rawCode = String(body.code || '').trim();
    const smsTimestampMs = Number(body.smsTimestampMs || 0);

    if (!senderPhone || senderPhone.length < 8 || !rawCode) {
      return res.status(400).json({ success: false, error: 'Invalid input' });
    }

    const parsed = parseOfflinePayload(rawCode);
    if (!parsed) {
      return res.status(200).json({ success: false, reason: 'unsupported_code' });
    }
    if (parsed.error === 'invalid_signature') {
      return res.status(200).json({ success: false, reason: 'invalid_signature' });
    }

    // فحص صلاحية الوقت (أقصى مدة 5 دقائق للتوكن)
    const tokenTime = parsed.timestamp || smsTimestampMs || Date.now();
    if (Date.now() - tokenTime > 5 * 60 * 1000) {
      await dispatchSmsViaAdmin({
        templateKey: 'offline_expired',
        phone: senderPhone,
        customMessage:
          'عذراً، انتهت صلاحية طلب التسديد بدون إنترنت لتأخر وصول الرسالة، يرجى المحاولة مجدداً.',
      }).catch(() => null);
      return res.status(200).json({ success: false, reason: 'stale_token' });
    }

    const token = await getAccessToken();

    // منع التكرار تماماً (Idempotency Lock عبر تجزئة التوكن)
    const lockId = crypto.createHash('sha1').update(`${senderPhone}_${rawCode}`).digest('hex');
    const existingLock = await fsGetDoc(`offline_sms_locks/${lockId}`, token);
    if (existingLock) {
      return res.status(200).json({ success: false, reason: 'duplicate_request' });
    }
    await fsSetDoc(
      `offline_sms_locks/${lockId}`,
      { senderPhone, rawCode, createdAtMs: Date.now() },
      token
    );

    const user = await findUserByPhone(senderPhone, token);
    if (!user) {
      return res.status(200).json({ success: false, reason: 'unregistered_phone' });
    }

    // فحص السلفة الحية آلياً في السيرفر إذا كانت العملية يمن موبايل وباقة
    let liveSolfa = 0;
    if (parsed.isPackage && (parsed.service === 'yemen' || parsed.service === 'ymnorth')) {
      liveSolfa = await queryYemenMobileSolfa(parsed.target);
    }

    const baseAmount = parsed.amount;
    const totalRequiredAmount = baseAmount + liveSolfa;
    const prevBalance = Number(user.balance || 0);

    if (prevBalance < totalRequiredAmount || prevBalance <= 0) {
      const msg = liveSolfa > 0
        ? `عذراً، رصيدك الحالي (${prevBalance} ر.ي) غير كافٍ. المطلوب لتفعيل الباقة مع السلفة (${totalRequiredAmount} ر.ي = باقة ${baseAmount} + سلفة ${liveSolfa}).`
        : `عذراً، رصيدك الحالي (${prevBalance} ر.ي) غير كافٍ لإتمام العملية بمبلغ ${baseAmount} ر.ي.`;
      await dispatchSmsViaAdmin({
        templateKey: 'insufficient_balance',
        phone: senderPhone,
        customMessage: msg,
      }).catch(() => null);
      return res.status(200).json({ success: false, reason: 'insufficient_balance' });
    }

    // خصم الرصيد الإجمالي
    const newBalance = prevBalance - totalRequiredAmount;
    await fsSetDoc(`users/${user.uid}`, { balance: newBalance }, token, ['balance']);

    const transid = `${Date.now().toString().slice(-8)}${Math.floor(1000 + Math.random() * 9000)}`;

    const payload = {
      apiKey: TELECOM_API_KEY,
      service: parsed.service === 'ymnorth' ? 'yemen' : parsed.service,
      action: parsed.isPackage ? 'payoffer' : 'bill',
      mobile: parsed.target,
      amount: String(baseAmount),
      transid,
      backurl: `https://alqahoum2.vercel.app/api/webhook?userId=${user.uid}&uid=${user.uid}&transid=${transid}`,
    };

    if (parsed.isPackage) {
      if (liveSolfa > 0) {
        payload.solfa = 'Y';
      }
    } else {
      if (parsed.service === 'you') {
        payload.type = 'prepaid';
        payload.israsid = '1';
        payload.num = String(baseAmount);
      } else if (parsed.service === 'yem4g') {
        payload.type = '1';
      }
    }

    let providerOk = false;
    let providerDesc = '';
    try {
      const provRes = await fetch(TELECOM_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': TELECOM_API_KEY,
          Authorization: `Bearer ${TELECOM_API_KEY}`,
        },
        body: JSON.stringify(payload),
      });
      const provJson = await provRes.json().catch(() => ({}));
      const code = String(provJson.resultCode ?? '');
      providerDesc = String(provJson.resultDesc || provJson.message || '');
      providerOk = code === '0' || code === '1';
    } catch (e) {
      providerDesc = e.message || 'network_error';
    }

    if (!providerOk) {
      // إرجاع الرصيد كاملاً في حال الفشل
      await fsSetDoc(`users/${user.uid}`, { balance: prevBalance }, token, ['balance']);
      await dispatchSmsViaAdmin({
        templateKey: 'offline_failed',
        phone: senderPhone,
        customMessage: `تعذر تسديد ${parsed.label} للرقم ${parsed.target}. ${providerDesc} (تم إرجاع المبلغ لرصيدك).`,
      }).catch(() => null);
      return res.status(200).json({ success: false, refunded: true, error: providerDesc });
    }

    // تسجيل العملية في كشف الحساب
    const histDoc = await fsGetDoc(`users/${user.uid}/transactions/history`, token);
    const list = Array.isArray(histDoc?.list) ? [...histDoc.list] : [];
    const opTitle = parsed.isPackage
      ? (liveSolfa > 0 ? `${parsed.label} (باقة + سلفة)` : `${parsed.label} (باقة)`)
      : `${parsed.label} (بدون نت)`;

    list.unshift({
      id: transid,
      t: opTitle,
      a: -totalRequiredAmount,
      pb: prevBalance,
      nb: newBalance,
      d: new Date().toISOString(),
      s: 'completed',
      r: 'جاهز',
      readiness: 'جاهز',
      net: parsed.label,
      ph: parsed.target,
      solfaAmount: liveSolfa > 0 ? liveSolfa : null,
      note: `تسديد بدون إنترنت بنكي مشفر: ${rawCode}`,
    });
    await fsSetDoc(
      `users/${user.uid}/transactions/history`,
      { list: list.slice(0, 500), lastUpdated: new Date().toISOString() },
      token,
      ['list', 'lastUpdated']
    );

    // إرسال رسالة النجاح البنكية للعميل
    const successSms = liveSolfa > 0
      ? `القحوم موبايل | تم تسديد باقة بمبلغ ${baseAmount} ريال + سلفة ${liveSolfa} ريال بنجاح\nتـ : ${parsed.target} رصيدك الحالي: ${newBalance} ريال.`
      : `القحوم موبايل | تم تسديد مبلغ ${baseAmount} ريال بنجاح\nتـ : ${parsed.target} رصيدك الحالي: ${newBalance} ريال.`;

    await dispatchSmsViaAdmin({
      templateKey: 'telecom_payment',
      phone: senderPhone,
      customMessage: successSms,
      vars: {
        amount: totalRequiredAmount,
        phone: parsed.target,
        balance: newBalance,
      },
    }).catch(() => null);

    return res.status(200).json({
      success: true,
      transid,
      service: parsed.label,
      target: parsed.target,
      amount: totalRequiredAmount,
      solfa: liveSolfa,
      newBalance,
    });
  } catch (err) {
    console.error('[offline-payment] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}
