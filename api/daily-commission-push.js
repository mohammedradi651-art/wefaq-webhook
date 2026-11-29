/**
 * api/daily-commission-push.js
 * مهمة مجدولة يومياً الساعة 6:00 صباحاً بتوقيت اليمن (03:00 UTC)
 * تحسب عمولة أمس لكل عميل وترسل إشعاراً سحابياً رسمياً (FCM V1) + تحفظه في إشعاراته الشخصية.
 */

import crypto from 'crypto';

const FIREBASE_CONFIG = {
  projectId: 'al-qahoum',
  baseUrl: 'https://firestore.googleapis.com/v1/projects/al-qahoum/databases/(default)/documents'
};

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

const DEFAULT_RATES = [
  { service: 'تسديد رصيد يمن موبايل', rate: 0.02 },
  { service: 'باقات يمن موبايل', rate: 0.02 },
  { service: 'شحن فوري يمن موبايل', rate: 0.02 },
  { service: 'شحن فوري يو', rate: 0.04 },
  { service: 'شحن فوري سبأفون', rate: 0.03 },
  { service: 'شحن فوري واي', rate: 0.05 },
  { service: 'رصيد يو', rate: 0.04 },
  { service: 'باقات يو', rate: 0.04 },
  { service: 'باقات يو الموحدة جنوب', rate: 0.015 },
  { service: 'رصيد سبأفون', rate: 0.03 },
  { service: 'باقات سبأفون', rate: 0.03 },
  { service: 'الإنترنت الأرضي', rate: 0.02 },
  { service: 'الهاتف الثابت', rate: 0.02 },
  { service: 'عدن نت', rate: 0.02 },
  { service: 'يمن فورجي', rate: 0.02 },
  { service: 'شدات ببجي موبايل', rate: 0.03 },
  { service: 'جواهر فري فاير', rate: 0.03 }
];

let cachedAccessToken = null;
let cachedTokenExpiry = 0;

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && now < cachedTokenExpiry - 300) {
    return cachedAccessToken;
  }
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: FCM_CONFIG.clientEmail,
    scope:
      'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  };
  const b64url = (v) =>
    Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
  const data = `${b64url(header)}.${b64url(claim)}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(data);
  const jwt = `${data}.${signer.sign(FCM_CONFIG.privateKey, 'base64url')}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });
  if (!res.ok) throw new Error(`OAuth error ${res.status}`);
  const tok = await res.json();
  cachedAccessToken = tok.access_token;
  cachedTokenExpiry = now + (tok.expires_in || 3600);
  return cachedAccessToken;
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) {
      out[k] = fromFsValue(val);
    }
    return out;
  }
  return null;
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) fields[k] = toFsValue(v);
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function isTxCompletedStrict(tx) {
  const s = String(tx.s || tx.status || '').toLowerCase().trim();
  return (
    s === 'completed' ||
    s === 'success' ||
    s === 'ناجحة' ||
    s === 'مكتملة' ||
    s === 'جاهز' ||
    s === 'جاهزة'
  );
}

function isNorthGatewayTx(tx) {
  const text = `${tx.t || ''} ${tx.transactionType || ''} ${tx.op || ''} ${tx.net || ''} ${tx.cat || ''} ${tx.note || ''} ${tx.service || ''}`.toLowerCase();
  return (
    text.includes('بوابة الشمال') ||
    text.includes('الشمال') ||
    text.includes('yemen_north') ||
    text.includes('yemen_mobile_north')
  );
}

function matchRate(tx, rates) {
  const text = `${tx.t || ''} ${tx.transactionType || ''} ${tx.op || ''} ${tx.net || ''} ${tx.cat || ''} ${tx.note || ''} ${tx.networkName || ''}`.toLowerCase();
  for (const r of rates) {
    if (text.includes(String(r.service || '').toLowerCase())) return r;
  }
  const hasCard = String(tx.cardNumber || '').trim().length > 0 || String(tx.networkName || '').trim().length > 0;
  if (hasCard || text.includes('كرت') || text.includes('كروت') || text.includes('شبك') || text.includes('وايرلس') || text.includes('واي فاي') || text.includes('wifi')) {
    const cardMatch = rates.find(r => {
      const s = String(r.service || '').toLowerCase();
      return s.includes('شبك') || s.includes('كرت') || s.includes('كروت');
    });
    if (cardMatch) return cardMatch;
  }
  const netOp = `${tx.net || ''} ${tx.op || ''} ${tx.operatorName || ''}`.toLowerCase();
  let kw = null;
  if (netOp.includes('يمن فورجي') || netOp.includes('يمن 4g') || text.includes('يمن فورجي') || text.includes('يمن 4g')) {
    kw = 'فورجي';
  } else if (text.includes('موبايل') || text.includes('yemen')) {
    if (text.includes('فوري')) kw = 'فوري';
    else if (text.includes('باقة') || text.includes('باقات') || String(tx.cat || '').trim().length > 0) kw = 'باقات يمن موبايل';
    else kw = 'يمن موبايل';
  } else if (text.includes('فورجي') || text.includes('4g')) kw = 'فورجي';
  else if (text.includes('سبأ') || text.includes('سبا')) kw = 'سبأفون';
  else if (text.includes('يو') || text.includes('you')) kw = 'يو';
  else if (text.includes('واي') || text.includes('why')) kw = 'واي';
  else if (text.includes('عدن') || text.includes('aden')) kw = 'عدن نت';
  else if (text.includes('انترنت') || text.includes('adsl')) kw = 'الإنترنت';
  else if (text.includes('ثابت') || text.includes('هاتف')) kw = 'الثابت';
  else if (text.includes('ببجي') || text.includes('pubg')) kw = 'ببجي';
  else if (text.includes('فري فاير') || text.includes('freefire')) kw = 'فري فاير';
  if (kw) {
    const found = rates.find(r => String(r.service || '').toLowerCase().includes(kw));
    if (found) return found;
    if (text.includes('موبايل') || text.includes('yemen')) {
      return rates.find(r => String(r.service || '').toLowerCase().includes('موبايل')) || null;
    }
  }
  return null;
}

function formatNum(v) {
  const r = Math.round(Number(v || 0) * 10000) / 10000;
  return String(r);
}

function getYesterdayYemenYmd() {
  const yemenNow = new Date(Date.now() + 3 * 3600 * 1000);
  const yest = new Date(yemenNow.getTime() - 86400000);
  return yest.toISOString().slice(0, 10);
}

async function sendFcm(accessToken, fcmToken, title, body) {
  if (!fcmToken || fcmToken.trim().length < 10) return false;
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${FCM_CONFIG.projectId}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          token: fcmToken.trim(),
          notification: { title, body },
          android: {
            priority: 'high',
            notification: {
              channel_id: 'alqahoum_high_importance',
              sound: 'default'
            }
          },
          data: { title, body, type: 'daily_commission' }
        }
      })
    }
  );
  return res.ok;
}

export default async function handler(req, res) {
  try {
    const accessToken = await getAccessToken();
    const targetYmd = (req.query?.date || '').trim() || getYesterdayYemenYmd();

    // 1. جلب نسب الخدمات
    let rates = DEFAULT_RATES;
    const ratesRes = await fetch(
      `${FIREBASE_CONFIG.baseUrl}/settings/advanced_commissions`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (ratesRes.ok) {
      const rDoc = await ratesRes.json();
      const parsed = fromFsValue(rDoc.fields?.rates);
      if (Array.isArray(parsed) && parsed.length > 0) rates = parsed;
    }

    // 2. جلب قائمة العملاء
    const usersRes = await fetch(`${FIREBASE_CONFIG.baseUrl}/users?pageSize=300`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!usersRes.ok) throw new Error(`Users fetch failed ${usersRes.status}`);
    const usersJson = await usersRes.json();
    const userDocs = usersJson.documents || [];

    let sentCount = 0;

    for (const uDoc of userDocs) {
      const uid = uDoc.name.split('/').pop();
      const isAgent =
        fromFsValue(uDoc.fields?.agentEnabled) === true ||
        fromFsValue(uDoc.fields?.isAgent) === true;
      if (!isAgent) continue;

      const fcmToken = fromFsValue(uDoc.fields?.fcmToken) || '';
      if (!fcmToken) continue;

      const agentActivatedAt = String(
        fromFsValue(uDoc.fields?.agentActivatedAt) || ''
      ).trim();
      const activatedMs = agentActivatedAt ? Date.parse(agentActivatedAt) : NaN;

      const histRes = await fetch(
        `${FIREBASE_CONFIG.baseUrl}/users/${uid}/transactions/history`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!histRes.ok) continue;
      const histJson = await histRes.json();
      const list = fromFsValue(histJson.fields?.list);
      if (!Array.isArray(list)) continue;

      let totalCol = 0;
      let totalCom = 0;
      for (const tx of list) {
        if (!isTxCompletedStrict(tx)) continue;
        if (isNorthGatewayTx(tx)) continue;
        const dir = String(tx.dir || tx.direction || '').toLowerCase();
        const typeStr = String(tx.t || tx.transactionType || '');
        if (dir === 'credit' || typeStr.includes('إيداع') || typeStr.includes('تغذية')) continue;

        const rawDate = String(tx.d || tx.date || tx.createdAt || '');
        if (!rawDate.startsWith(targetYmd)) continue;
        if (!Number.isNaN(activatedMs)) {
          const txMs = Date.parse(rawDate);
          if (!Number.isNaN(txMs) && txMs < activatedMs) continue;
        }

        const matched = matchRate(tx, rates);
        if (!matched || matched.rate <= 0) continue;
        const amt = Math.abs(Number(tx.a ?? tx.amount ?? 0));
        if (!amt) continue;

        totalCol += amt;
        totalCom += amt * Number(matched.rate);
      }

      if (totalCom <= 0) continue;

      const arabicDays = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
      const dObj = new Date(`${targetYmd}T12:00:00Z`);
      const dayName = Number.isNaN(dObj.getTime()) ? '' : arabicDays[dObj.getUTCDay()];
      const dayDateFull = dayName ? `${dayName} ${targetYmd}` : targetYmd;

      const title = 'تم اضافة مبلغ عمولة';
      const body = `تم اضافة ${formatNum(totalCom)} ليوم ${dayDateFull} اجمالي تحصيلاتكم ${formatNum(totalCol)} الى قسم العمولات اليومية ،للتفاصيل زور قسم العمولات المتقدم في التطبيق`;

      const ok = await sendFcm(accessToken, fcmToken, title, body);
      if (ok) sentCount++;

      // حفظ الإشعار في إشعارات العميل الشخصية أيضاً
      try {
        const pUrl = `${FIREBASE_CONFIG.baseUrl}/users/${uid}/notifications/personal`;
        const pRes = await fetch(pUrl, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        let existingNotifs = [];
        if (pRes.ok) {
          const pData = await pRes.json();
          const parsed = fromFsValue(pData.fields?.notifications);
          if (Array.isArray(parsed)) existingNotifs = parsed;
        }
        const newNotif = {
          id: `com_${targetYmd}_${Date.now()}`,
          title,
          body,
          type: 'daily_commission',
          createdAt: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
          read: false
        };
        const updatedNotifs = [newNotif, ...existingNotifs].slice(0, 40);
        await fetch(pUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            fields: { notifications: toFsValue(updatedNotifs) }
          })
        });
      } catch (_) {}
    }

    return res.status(200).json({ ok: true, date: targetYmd, sentCount });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
