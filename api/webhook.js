/**
 * api/webhook.js - سيرفر استقبال إشعارات وتحديثات العمليات من ستار موبايل
 * خاص بنظام وتطبيق القحوم للسداد الإلكتروني
 * 
 * الرابط على Vercel:
 * https://your-domain.vercel.app/api/webhook
 * 
 * ويدعم تمرير معرف العميل مباشرة لسرعة خيالية:
 * https://your-domain.vercel.app/api/webhook?uid=USER_UID
 */

const FIREBASE_CONFIG = {
  projectId: 'al-qahoum',
  apiKey: 'AIzaSyDGni5MZHZTzmenWIL5qJQf-eJym86l6ec',
  baseUrl: 'https://firestore.googleapis.com/v1/projects/al-qahoum/databases/(default)/documents'
};

// تحويل القيم إلى بنية Firestore REST API
function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(v => toFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const k of Object.keys(val)) {
      fields[k] = toFirestoreValue(val[k]);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

// تحويل بنية Firestore REST API إلى كائن جافاسكربت عادي
function fromFirestoreValue(val) {
  if (!val) return null;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.booleanValue !== undefined) return val.booleanValue;
  if (val.timestampValue !== undefined) return val.timestampValue;
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map(v => fromFirestoreValue(v));
  }
  if (val.mapValue) {
    const res = {};
    const fields = val.mapValue.fields || {};
    for (const k of Object.keys(fields)) {
      res[k] = fromFirestoreValue(fields[k]);
    }
    return res;
  }
  return null;
}

// دالة جلب مستند من فايربيس
async function getFirestoreDoc(docPath) {
  try {
    const url = `${FIREBASE_CONFIG.baseUrl}/${docPath}?key=${FIREBASE_CONFIG.apiKey}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const data = {};
    const fields = json.fields || {};
    for (const k of Object.keys(fields)) {
      data[k] = fromFirestoreValue(fields[k]);
    }
    return { id: json.name.split('/').pop(), path: json.name, ...data };
  } catch (e) {
    console.error(`Error fetching doc ${docPath}:`, e);
    return null;
  }
}

// دالة تحديث مستند في فايربيس
async function patchFirestoreDoc(docPath, fieldsToUpdate) {
  try {
    const fieldPaths = Object.keys(fieldsToUpdate);
    const updateMaskParams = fieldPaths.map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
    const url = `${FIREBASE_CONFIG.baseUrl}/${docPath}?${updateMaskParams}&key=${FIREBASE_CONFIG.apiKey}`;

    const firestoreFields = {};
    for (const k of fieldPaths) {
      firestoreFields[k] = toFirestoreValue(fieldsToUpdate[k]);
    }

    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: firestoreFields })
    });
    return res.ok;
  } catch (e) {
    console.error(`Error patching doc ${docPath}:`, e);
    return false;
  }
}

// دالة البحث عن العملية بواسطة Collection Group إذا لم يتوفر uid
async function findTransactionByTransId(transid) {
  try {
    const queryUrl = `${FIREBASE_CONFIG.baseUrl}:runQuery?key=${FIREBASE_CONFIG.apiKey}`;
    const queryPayload = {
      structuredQuery: {
        from: [{ collectionId: 'transactions', allDescendants: true }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'transid' },
            op: 'EQUAL',
            value: { stringValue: String(transid) }
          }
        },
        limit: 1
      }
    };

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(queryPayload)
    });

    if (!res.ok) return null;
    const results = await res.json();
    if (!Array.isArray(results) || results.length === 0 || !results[0].document) {
      return null;
    }

    const doc = results[0].document;
    const fullPath = doc.name; // e.g. projects/.../documents/users/UID/transactions/TRANSID
    const pathParts = fullPath.split('/documents/')[1]?.split('/');
    const uid = pathParts ? pathParts[1] : null;
    const docId = pathParts ? pathParts[3] : transid;

    const data = {};
    const fields = doc.fields || {};
    for (const k of Object.keys(fields)) {
      data[k] = fromFirestoreValue(fields[k]);
    }

    return { uid, docId, docPath: `users/${uid}/transactions/${docId}`, ...data };
  } catch (e) {
    console.error('Error running search query:', e);
    return null;
  }
}

// دالة تحديث مستند العمليات الموحد users/{uid}/transactions/history
async function updateHistoryDoc(uid, transid, newStatus, providerMessage) {
  try {
    const historyDoc = await getFirestoreDoc(`users/${uid}/transactions/history`);
    if (!historyDoc || !Array.isArray(historyDoc.list)) return;

    let modified = false;
    const updatedList = historyDoc.list.map(item => {
      const match = String(item.id || item.transid || item.trxId || '') === String(transid);
      if (match) {
        modified = true;
        return {
          ...item,
          s: newStatus === 'success' ? 'completed' : 'failed',
          note: providerMessage ? `${item.note || ''} [${providerMessage}]`.trim() : item.note
        };
      }
      return item;
    });

    if (modified) {
      await patchFirestoreDoc(`users/${uid}/transactions/history`, {
        list: updatedList,
        lastUpdated: new Date().toISOString()
      });
    }
  } catch (e) {
    console.warn('Could not update history doc:', e);
  }
}

// دالة إرسال إشعار داخلي لتطبيق العميل
async function sendCustomerAppNotification(uid, title, body) {
  try {
    const notifPath = `users/${uid}/notifications/${uid}`;
    const existingNotif = await getFirestoreDoc(notifPath);
    const notifList = Array.isArray(existingNotif?.notifications) ? existingNotif.notifications : [];

    const newNotif = {
      id: `notif_${Date.now()}`,
      title,
      body,
      date: new Date().toISOString(),
      read: false
    };

    notifList.unshift(newNotif);
    if (notifList.length > 50) notifList.length = 50;

    await patchFirestoreDoc(notifPath, {
      notifications: notifList,
      unreadCount: (Number(existingNotif?.unreadCount || 0) + 1),
      lastUpdated: new Date().toISOString()
    });
  } catch (e) {
    console.warn('Could not send in-app notification:', e);
  }
}

export default async function handler(req, res) {
  // تفعيل CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    // 1. استخراج البيانات من الطلب (سواء كان POST أو GET)
    const payload = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const query = req.query || {};

    const transid = String(payload.transid || query.transid || '').trim();
    const status = String(payload.status || query.status || '').toLowerCase().trim();
    const readiness = String(payload.readiness || query.readiness || '').trim();
    const amount = Number(payload.amount || query.amount || 0);
    const message = String(payload.message || query.message || payload.providerMessage || '').trim();
    const serviceName = String(payload.service || query.service || 'عملية إلكترونية').trim();

    // استخراج معرّف العميل إذا تم تمريره في الرابط أو في البودي
    let targetUid = String(query.uid || payload.uid || payload.userId || query.userId || '').trim();

    console.log(`[AlQahoum Webhook] Incoming callback for transid: ${transid}, status: ${status}, uid: ${targetUid}`);

    if (!transid) {
      return res.status(400).json({ success: false, message: 'رقم العملية transid مطلوب' });
    }

    const isSuccess = status === 'success' || readiness === 'جاهزة';
    const isFailed = status === 'failed' || status === 'ban' || readiness === 'فاشلة';

    // 2. العثور على مكان المعاملة في قاعدة بيانات القحوم
    let txPath = '';
    let txData = null;

    if (targetUid) {
      txPath = `users/${targetUid}/transactions/${transid}`;
      txData = await getFirestoreDoc(txPath);
    }

    // إذا لم نجدها عبر uid المباشر، نبحث عنها في كامل العمليات
    if (!txData) {
      const searchRes = await findTransactionByTransId(transid);
      if (searchRes) {
        targetUid = searchRes.uid;
        txPath = searchRes.docPath;
        txData = searchRes;
      }
    }

    const nowIso = new Date().toISOString();

    // 3. معالجة حالة النجاح (العملية جاهزة)
    if (isSuccess) {
      if (txPath && txData) {
        // تحديث وثيقة المعاملة الفردية
        await patchFirestoreDoc(txPath, {
          status: 'success',
          readiness: 'جاهزة',
          providerMessage: message || 'تم تنفيذ العملية بنجاح',
          completedAt: nowIso
        });

        // تحديث كشف الحساب الموحد
        if (targetUid) {
          await updateHistoryDoc(targetUid, transid, 'success', message);
          await sendCustomerAppNotification(
            targetUid,
            '✅ تم تنفيذ العملية بنجاح',
            `تم شحن وتنفيذ طلبك (${serviceName}) برقم مرجعي: ${transid}`
          );
        }
      }

      console.log(`[AlQahoum Webhook] Transaction ${transid} marked as SUCCESS.`);
      return res.status(200).send('OK');
    }

    // 4. معالجة حالة الفشل أو الإلغاء (فاشلة + استرجاع الرصيد للعميل)
    if (isFailed) {
      const refundAmount = amount > 0 ? amount : Number(txData?.amount || 0);

      if (txPath && txData) {
        // منع تكرار الإرجاع إذا كانت المعاملة قد استرجعت مسبقاً
        if (!txData.refunded) {
          await patchFirestoreDoc(txPath, {
            status: 'failed',
            readiness: 'فاشلة',
            refunded: true,
            providerMessage: message || 'تم رفض العملية من قبل المزود',
            failedAt: nowIso
          });

          // إرجاع الرصيد لمحفظة العميل في تطبيق القحوم
          if (targetUid && refundAmount > 0) {
            const userDoc = await getFirestoreDoc(`users/${targetUid}`);
            if (userDoc) {
              const currentBalance = Number(userDoc.balance || 0);
              const newBalance = Number((currentBalance + refundAmount).toFixed(2));

              await patchFirestoreDoc(`users/${targetUid}`, { balance: newBalance });
              console.log(`[AlQahoum Webhook] Refunded ${refundAmount} YER to user ${targetUid}. New balance: ${newBalance}`);
            }

            await updateHistoryDoc(targetUid, transid, 'failed', message);
            await sendCustomerAppNotification(
              targetUid,
              '❌ فشلت العملية وتم استرجاع الرصيد',
              `تم رفض طلب (${serviceName}): ${message || 'رفض من المزود'}. تم إعادة مبلغ ${refundAmount} ريال لمحفظتك.`
            );
          }
        }
      }

      console.log(`[AlQahoum Webhook] Transaction ${transid} marked as FAILED and REFUNDED.`);
      return res.status(200).send('OK');
    }

    // إذا كانت العملية ما زالت قيد المعالجة
    return res.status(200).send('OK');

  } catch (error) {
    console.error('[AlQahoum Webhook Error]:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

