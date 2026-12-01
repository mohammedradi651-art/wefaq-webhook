/**
 * api/sms-gateway.js
 * بوابة إرسال الرسائل النصية العادية (SMS) عبر جوال AlQahoumAdmin
 * مع تخزين القوالب في مستند واحد app_config/sms_templates وكاش في الذاكرة لتقليل قراءات Firebase.
 */

import crypto from 'crypto';

const FIREBASE_PROJECT_ID = 'al-qahoum';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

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

export const DEFAULT_SMS_TEMPLATES = {
  signup_otp: {
    enabled: true,
    label: 'رمز التحقق — إنشاء حساب جديد',
    text: 'رمز التحقق الخاص بك هو: {code}\nيرجى عدم مشاركة الرمز مع أي شخص',
  },
  forgot_otp: {
    enabled: true,
    label: 'رمز التحقق — نسيت كلمة السر',
    text: 'رمز التحقق الخاص بك هو: {code}\nيرجى عدم مشاركة الرمز مع أي شخص',
  },
  agent_enabled: {
    enabled: true,
    label: 'تفعيل خدمة الوكيل',
    text: 'تم تفعيل صلاحية الوكيل ونظام العمولات المتقدم لحسابك، يمكنك الآن متابعة النسب وعمولاتك اليومية والشهرية من التطبيق',
  },
  agent_disabled: {
    enabled: true,
    label: 'إلغاء خدمة الوكيل',
    text: 'تم إلغاء تفعيل صلاحية الوكيل ونظام العمولات المتقدم من حسابك، للمزيد من التفاصيل يرجى التواصل مع الإدارة',
  },
  telecom_payment: {
    enabled: true,
    label: 'تسديدات الاتصالات (عند التفعيل بالرسائل)',
    text: 'القحوم موبايل | تم تسديد مبلغ {amount} ريال بنجاح\nتـ : {phone} رصيدك الحالي: {balance} ريال.',
  },
  transfer_sender: {
    enabled: true,
    label: 'تحويل لمشترك — رسالة المُحوِّل',
    text: 'تم تحويل مبلغ {amount} ريال بنجاح إلى المشترك {name}\nرصيدك الحالي: {balance} ريال',
  },
  transfer_receiver: {
    enabled: true,
    label: 'تحويل لمشترك — رسالة المستلِم',
    text: 'تم إيداع مبلغ {amount} ريال في حسابكم من {name} بنجاح.\nرصيدكم الحالي: {balance} ريال.',
  },
  network_card: {
    enabled: true,
    label: 'شراء كرت شبكة (عند إدخال رقم هاتف)',
    text: 'تم شراء كرت {network} بنجاح، رقم الكرت: {card}، قيمة الكرت: {amount} ريال، رصيدكم الحالي: {balance} ريال',
  },
  admin_credit: {
    enabled: true,
    label: 'إضافة رصيد من لوحة التحكم',
    text: 'القحوم موبايل | تم إيداع مبلغ {amount} ريال يمني إلى حسابكم بواسطة الإدارة، رصيدكم الحالي: {balance} ريال.',
  },
  deposit_approved: {
    enabled: true,
    label: 'تغذية الحساب (إيداع مباشر أو موافقة الإدارة)',
    text: 'تم إيداع مبلغ {amount} ريال يمني إلى حسابكم عبر {bank} بنجاح، رصيدكم الحالي: {balance} ريال.',
  },
};

let cachedToken = null;
let cachedTokenExp = 0;
let cachedTemplates = null;
let cachedTemplatesAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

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
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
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
  if (!res.ok) throw new Error(`OAuth failed: ${res.status}`);
  const json = await res.json();
  cachedToken = json.access_token;
  cachedTokenExp = now + (json.expires_in || 3600);
  return cachedToken;
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('mapValue' in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) {
      out[k] = fromFsValue(val);
    }
    return out;
  }
  return null;
}

let templatesRefreshPromise = null;

async function fetchAndCacheTemplates(token) {
  const merged = JSON.parse(JSON.stringify(DEFAULT_SMS_TEMPLATES));
  try {
    const res = await fetch(`${FIRESTORE_BASE}/app_config/sms_templates`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const doc = await res.json();
      const fields = doc.fields || {};
      const remoteTemplates = fromFsValue(fields.templates) || {};
      for (const [key, val] of Object.entries(remoteTemplates)) {
        if (val && typeof val === 'object') {
          merged[key] = {
            ...(merged[key] || {}),
            enabled: val.enabled !== false,
            text: String(val.text || merged[key]?.text || ''),
          };
        }
      }
    }
  } catch (_) {}
  cachedTemplates = merged;
  cachedTemplatesAt = Date.now();
  return merged;
}

async function getTemplatesCached(token, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedTemplates && now - cachedTemplatesAt < CACHE_TTL_MS) {
    return cachedTemplates;
  }
  if (!forceRefresh) {
    if (!templatesRefreshPromise) {
      templatesRefreshPromise = fetchAndCacheTemplates(token).finally(() => {
        templatesRefreshPromise = null;
      });
    }
    if (cachedTemplates) return cachedTemplates;
    // On cold start, use DEFAULT_SMS_TEMPLATES immediately so OTP/SMS is never delayed by Firestore!
    return DEFAULT_SMS_TEMPLATES;
  }
  return fetchAndCacheTemplates(token);
}

function normalizeYemenPhone(raw) {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.startsWith('00967')) digits = digits.slice(5);
  else if (digits.startsWith('967') && digits.length > 9) digits = digits.slice(3);
  if (digits.startsWith('0') && digits.length === 10) digits = digits.slice(1);
  return digits;
}

function formatTemplateText(templateText, vars = {}) {
  let out = String(templateText || '');
  for (const [k, v] of Object.entries(vars)) {
    const replacement = v === undefined || v === null ? '' : String(v);
    out = out.replaceAll(`{${k}}`, replacement);
  }
  return out.trim();
}

export async function dispatchSmsViaAdmin({
  templateKey,
  phone,
  vars = {},
  customMessage = '',
  accessToken = null,
}) {
  const to = normalizeYemenPhone(phone);
  if (!to || to.length < 8) {
    return { success: false, skipped: true, reason: 'invalid_phone' };
  }

  const token = accessToken || (await getAccessToken());
  const templates = await getTemplatesCached(token);
  const tpl = templates[templateKey];

  if (tpl && tpl.enabled === false) {
    return { success: false, skipped: true, reason: 'template_disabled' };
  }

  const message = customMessage
    ? String(customMessage).trim()
    : formatTemplateText(tpl?.text || '', vars);

  if (!message) {
    return { success: false, skipped: true, reason: 'empty_message' };
  }

  const sendUrl = `https://fcm.googleapis.com/v1/projects/${FCM_CONFIG.projectId}/messages:send`;
  const requestId = `sms_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const res = await fetch(sendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        topic: 'sms_gateway',
        android: { priority: 'HIGH' },
        data: {
          type: 'send_sms_command',
          requestId,
          templateKey: String(templateKey || ''),
          to,
          message,
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`FCM sms_gateway failed: ${res.status} ${errText}`);
  }

  return { success: true, requestId, to, message };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-webhook-secret');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const token = await getAccessToken();
    const body =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    if (req.method === 'GET' || body.action === 'get_templates') {
      const templates = await getTemplatesCached(token, req.query?.refresh === '1');
      return res.status(200).json({ success: true, templates });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method Not Allowed' });
    }

    if (body.action === 'refresh_cache') {
      const templates = await getTemplatesCached(token, true);
      return res.status(200).json({ success: true, refreshed: true, templates });
    }

    const result = await dispatchSmsViaAdmin({
      templateKey: String(body.templateKey || '').trim(),
      phone: String(body.phone || body.to || '').trim(),
      vars: body.vars && typeof body.vars === 'object' ? body.vars : {},
      customMessage: String(body.customMessage || '').trim(),
      accessToken: token,
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error('[sms-gateway] Error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Internal Server Error',
    });
  }
}
