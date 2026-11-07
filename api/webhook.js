/**
 * api/webhook.js - سيرفر استقبال إشعارات وتحديثات العمليات من ستار موبايل
 * خاص بنظام وتطبيق القحوم للسداد الإلكتروني
 * 
 * الرابط على Vercel:
 * https://alqahoum2.vercel.app/api/webhook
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

// دالة تحديث مستند في فايربيس (تنشئه إذا لم يكن موجوداً)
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

// جلب قائمة معرفات جميع العملاء
async function listAllUserIds() {
  try {
    const url = `${FIREBASE_CONFIG.baseUrl}/users?pageSize=100&key=${FIREBASE_CONFIG.apiKey}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.documents || []).map(d => d.name.split('/').pop());
  } catch (e) {
    console.error('Error listing user IDs:', e);
    return [];
  }
}

// دالة العثور على موقع العملية في مصفوفة كشف العمليات (من الأحدث للأقدم)
function findTransactionIndex(list, transid, mobile) {
  if (!Array.isArray(list)) return -1;
  const tStr = String(transid || '').trim();
  const mStr = String(mobile || '').trim();

  // 1. أولاً: البحث الدقيق برقم العملية transid
  if (tStr) {
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (!item) continue;
      const itemTransid = String(item.transid || '').trim();
      const itemId = String(item.id || '').trim();
      const itemRcpt = String(item.rcpt || '').trim();
      const itemTrxId = String(item.trxId || '').trim();

      if (itemTransid === tStr || itemId === tStr || itemRcpt === tStr || itemTrxId === tStr) {
        return i;
      }
    }
  }

  // 2. ثانياً: إذا لم يتوفر transid أو لم نجد أي تطابق، نبحث بأحدث عملية معلقة لنفس رقم الهاتف
  if (mStr) {
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (!item) continue;
      if (item.s === 'pending' || item.r === 'قيد الانتظار') {
        const itemPh = String(item.ph || item.phone || item.mobile || item.targetPhone || '').trim();
        if (itemPh === mStr) {
          return i;
        }
      }
    }
  }

  return -1;
}

// دالة البحث عن العميل والعملية في قاعدة البيانات
async function findUserByTransaction(transid, mobile) {
  // 1. فحص الفهرس السريع operations_index
  if (transid) {
    const opIndex = await getFirestoreDoc(`operations_index/${transid}`);
    if (opIndex && opIndex.userId) {
      return { uid: opIndex.userId, opData: opIndex };
    }
  }

  // 2. فحص كشف العمليات الموحد لجميع العملاء
  const userIds = await listAllUserIds();
  for (const uid of userIds) {
    const hist = await getFirestoreDoc(`users/${uid}/transactions/history`);
    if (hist && Array.isArray(hist.list)) {
      const idx = findTransactionIndex(hist.list, transid, mobile);
      if (idx !== -1) {
        return { uid, opData: hist.list[idx] };
      }
    }
  }

  return { uid: null, opData: null };
}

// دالة تحديث مستند العمليات الموحد users/{uid}/transactions/history
async function updateHistoryDoc(uid, transid, mobile, newStatus, providerMessage) {
  try {
    const historyDoc = await getFirestoreDoc(`users/${uid}/transactions/history`);
    if (!historyDoc || !Array.isArray(historyDoc.list)) return null;

    const idx = findTransactionIndex(historyDoc.list, transid, mobile);
    if (idx === -1) return null;

    const isSuccess = newStatus === 'completed' || newStatus === 'success';
    const isFailed = newStatus === 'failed';
    const msg = providerMessage || (isSuccess ? 'تم التسديد بنجاح' : 'رفض من المزود');

    const updatedList = [...historyDoc.list];
    const targetItem = updatedList[idx];

    updatedList[idx] = {
      ...targetItem,
      s: isSuccess ? 'completed' : 'failed',
      r: isSuccess ? 'جاهز' : 'غير جاهز',
      readiness: isSuccess ? 'جاهز' : 'غير جاهز',
      note: msg,
      notes: msg,
      fail_reason: isFailed ? msg : null,
      refunded: isFailed ? true : targetItem.refunded
    };

    await patchFirestoreDoc(`users/${uid}/transactions/history`, {
      list: updatedList,
      lastUpdated: new Date().toISOString()
    });

    return updatedList[idx];
  } catch (e) {
    console.warn('Could not update history doc:', e);
    return null;
  }
}

// دالة إرسال إشعار داخلي لتطبيق العميل
async function sendCustomerAppNotification(uid, title, body, type = 'info') {
  try {
    const notifPath = `users/${uid}/notifications/${uid}`;
    const existingNotif = await getFirestoreDoc(notifPath);
    const notifList = Array.isArray(existingNotif?.notifications) ? existingNotif.notifications : [];

    const newNotif = {
      id: `n_${Date.now()}`,
      title: title.trim(),
      body: body.trim(),
      type: type,
      isRead: false,
      createdAt: new Date().toISOString()
    };

    notifList.unshift(newNotif);
    if (notifList.length > 35) notifList.length = 35;

    const unreadCount = notifList.filter(n => !n.isRead).length;

    await patchFirestoreDoc(notifPath, {
      userId: uid,
      notifications: notifList,
      unreadCount: unreadCount,
      updatedAt: new Date().toISOString()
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

    let transid = String(payload.transid || query.transid || payload.order_id || payload.id || '').trim();
    let mobile = String(payload.mobile || query.mobile || payload.phone || '').trim();
    let status = String(payload.status || query.status || '').toLowerCase().trim();
    let readiness = String(payload.readiness || query.readiness || '').trim();
    let amount = Number(payload.amount || query.amount || 0);
    const message = String(payload.message || query.message || payload.providerMessage || '').trim();
    let serviceName = String(payload.service || query.service || payload.op || 'عملية إلكترونية').trim();

    // استخراج معرّف العميل إذا تم تمريره في الرابط أو في البودي
    let targetUid = String(query.userId || payload.userId || query.uid || payload.uid || '').trim();

    // إذا تم تمرير رقم العملية كـ uid بالخطأ (أرقام فقط وطويلة)
    if (/^\d{9,}$/.test(targetUid)) {
      if (!transid) transid = targetUid;
      targetUid = '';
    }

    // إذا لم تتوفر حالة صريحة في الطلب، نستعلم عن الحالة من ستار موبايل مباشرة
    if ((!status && !readiness) && transid) {
      try {
        const starRes = await fetch('https://star26.vercel.app/api/telecom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiKey: 'star_27cwiz9sw1ehc7t38svv9am',
            action: 'status',
            transid: transid
          })
        });
        if (starRes.ok) {
          const starData = await starRes.json();
          if (starData) {
            status = String(starData.status || (starData.resultCode === '0' ? 'success' : (starData.resultCode === '-1' ? 'failed' : 'pending'))).toLowerCase();
            readiness = String(starData.readiness || (starData.resultCode === '0' ? 'جاهز' : (starData.resultCode === '-1' ? 'فاشلة' : 'قيد الانتظار')));
            if (!amount && starData.amount) amount = Number(starData.amount);
            if (!serviceName || serviceName === 'عملية إلكترونية') serviceName = starData.service || serviceName;
          }
        }
      } catch (e) {
        console.warn('Error querying Star Mobile status in webhook:', e);
      }
    }

    console.log(`[AlQahoum Webhook] Incoming: transid=${transid}, mobile=${mobile}, status=${status}, uid=${targetUid}`);

    // 2. العثور على حساب العميل وبيانات العملية إن لم يكن targetUid متوفراً
    let matchedOpData = null;
    if (!targetUid) {
      const searchRes = await findUserByTransaction(transid, mobile);
      targetUid = searchRes.uid;
      matchedOpData = searchRes.opData;
    }

    if (!targetUid) {
      console.warn(`[AlQahoum Webhook] Could not resolve user for transid=${transid}, mobile=${mobile}`);
      return res.status(200).send('OK (User not found)');
    }

    const isSuccess = status === 'success' || status === 'completed' || readiness === 'جاهزة' || readiness === 'جاهز';
    const isFailed = status === 'failed' || status === 'ban' || status === 'error' || readiness === 'فاشلة' || readiness === 'غير جاهز';
    const newStatusStr = isSuccess ? 'completed' : (isFailed ? 'failed' : 'pending');
    const newReadinessStr = isSuccess ? 'جاهز' : (isFailed ? 'غير جاهز' : 'قيد الانتظار');

    // 3. تحديث مستند history الموحد للعميل
    const matchedHistoryItem = await updateHistoryDoc(targetUid, transid, mobile, newStatusStr, message);
    const resolvedItem = matchedHistoryItem || matchedOpData;

    // استخراج المبلغ والخدمة من كشف العمليات إن لم يصلا من المزود
    if (amount <= 0 && resolvedItem) {
      amount = Number(resolvedItem.a || resolvedItem.amount || 0);
    }
    if ((!serviceName || serviceName === 'عملية إلكترونية') && resolvedItem) {
      serviceName = resolvedItem.op || resolvedItem.t || resolvedItem.service || serviceName;
    }
    const finalTransid = transid || resolvedItem?.transid || resolvedItem?.id || `${Date.now()}`;

    const nowIso = new Date().toISOString();

    // 4. إنشاء وتحديث مستند خاص باسم "تحديثات عملياته" داخل حساب العميل
    const updateData = {
      transid: finalTransid,
      status: newStatusStr,
      readiness: newReadinessStr,
      amount: amount,
      service: serviceName,
      notes: message || (isSuccess ? 'تم تنفيذ العملية بنجاح' : (isFailed ? 'رفض من المزود' : 'قيد المعالجة')),
      providerMessage: message || '',
      updatedAt: nowIso,
      refunded: isFailed
    };

    await patchFirestoreDoc(`users/${targetUid}/operations_updates/${finalTransid}`, updateData);
    await patchFirestoreDoc(`users/${targetUid}/تحديثات عملياته/${finalTransid}`, updateData);

    // 5. معالجة حالة النجاح
    if (isSuccess) {
      await sendCustomerAppNotification(
        targetUid,
        'اكتمال عملية سداد',
        `تم اكتمال وتنفيذ عمليتك المعلقة بنجاح (الخدمة: ${serviceName} - رقم: ${finalTransid}).`,
        'operation_success'
      );
      console.log(`[AlQahoum Webhook] Transaction ${finalTransid} marked SUCCESS for user ${targetUid}`);
      return res.status(200).send('OK');
    }

    // 6. معالجة حالة الفشل واسترجاع الرصيد للعميل
    if (isFailed) {
      // إرجاع الرصيد فقط إن لم تكن المعاملة قد استرجعت مسبقاً
      if (amount > 0 && !resolvedItem?.refunded) {
        const userDoc = await getFirestoreDoc(`users/${targetUid}`);
        if (userDoc) {
          const currentBalance = Number(userDoc.balance || 0);
          const newBalance = Number((currentBalance + amount).toFixed(2));

          await patchFirestoreDoc(`users/${targetUid}`, { balance: newBalance });
          console.log(`[AlQahoum Webhook] Refunded ${amount} YER to ${targetUid}. New balance: ${newBalance}`);
        }

        await sendCustomerAppNotification(
          targetUid,
          'تعذر تنفيذ العملية واسترجاع الرصيد',
          `تعذر تنفيذ عمليتك رقم ${finalTransid} (${serviceName}) - السبب: ${message || 'رفض من المزود'}. تم استرجاع مبلغ ${amount} ريال وإضافته إلى رصيدك.`,
          'operation_failed'
        );
      }
      console.log(`[AlQahoum Webhook] Transaction ${finalTransid} marked FAILED and REFUNDED for user ${targetUid}`);
      return res.status(200).send('OK');
    }

    return res.status(200).send('OK');

  } catch (error) {
    console.error('[AlQahoum Webhook Error]:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}
