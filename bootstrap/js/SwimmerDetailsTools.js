(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoSwimmerDetailsTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function safeMeetKey(value) {
    const key = String(value ?? '').trim();
    if (!key || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(key)) throw new Error('Enter a valid Firebase meet key.');
    return key;
  }

  function values(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return Object.values(value);
    return [];
  }

  function findHeat(meet, heatName) {
    const wanted = String(heatName ?? '').trim().toLocaleLowerCase();
    if (!wanted) throw new Error('Enter a heat name or provide HeatName in the page URL.');
    const matches = [];
    Object.entries(meet?.EventDetails || {}).forEach(([eventKey, event]) => {
      const heatList = event?.HeatList;
      const entries = Array.isArray(heatList)
        ? heatList.map((heat, index) => [String(heat?.HeatID || index + 1), heat])
        : Object.entries(heatList || {});
      entries.forEach(([key, heat]) => {
        if (!heat || typeof heat !== 'object') return;
        const identifiers = [key, heat.HeatID, heat.HeatName, heat.Name].map(value => String(value ?? '').trim().toLocaleLowerCase());
        if (identifiers.includes(wanted)) matches.push({ eventKey, event, heatKey:key, heat });
      });
    });
    if (!matches.length) throw new Error(`Heat "${heatName}" was not found in this meet.`);
    if (matches.length > 1) throw new Error(`Heat name "${heatName}" matched ${matches.length} records. Use a unique heat name.`);
    return matches[0];
  }

  function swimmerRecord(roster, name) {
    const target = String(name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    if (!target) return null;
    const match = Object.entries(roster || {}).find(([key, swimmer]) =>
      [key, swimmer?.Name, swimmer?.SwName, swimmer?.SwimerName].some(value =>
        String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase() === target));
    return match ? { key:match[0], record:match[1] } : null;
  }

  function heatSwimmers(heat, roster) {
    const seen = new Set();
    return values(heat?.BoardList).map((board, index) => {
      const name = String(board?.SwimerName ?? board?.SwimmerName ?? board?.SwimerID ?? '').trim();
      const key = name.normalize('NFKC').replace(/\s+/g, ' ').toLocaleLowerCase();
      if (!name || seen.has(key)) return null;
      seen.add(key);
      const found = swimmerRecord(roster, name);
      return { lane:board?.BoardID ?? board?.Lane ?? index + 1, name, rosterKey:found?.key || '', details:found?.record || null };
    }).filter(Boolean);
  }

  function allSwimmers(roster) {
    return Object.entries(roster && typeof roster === 'object' && !Array.isArray(roster) ? roster : {})
      .filter(([, record]) => record && typeof record === 'object' && !Array.isArray(record))
      .map(([key, details]) => ({
        lane:'—',
        name:String(details.Name ?? details.SwName ?? details.SwimerName ?? key).trim(),
        rosterKey:key,
        details
      }))
      .filter(swimmer => swimmer.name)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity:'base' }));
  }

  function contactValues(swimmers, field) {
    const aliases = field === 'MobileNumber' ? ['MobileNumber', 'mobile', 'Mobile', 'Phone', 'phone', 'PhoneNumber']
      : field === 'MailID' ? ['MailID', 'email', 'Email', 'EmailID', 'EmailAddress'] : [field];
    const seen = new Set();
    return swimmers.flatMap(swimmer => aliases.flatMap(name => String(swimmer.details?.[name] ?? '').split(/[;,\n\r]+/)))
      .map(value => value.trim()).filter(value => {
        const key = value.toLocaleLowerCase();
        if (!value || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function phoneContacts(swimmers) {
    const aliases = ['MobileNumber', 'mobile', 'Mobile', 'Phone', 'phone', 'PhoneNumber'];
    const seen = new Set();
    return swimmers.flatMap(swimmer => aliases.flatMap(field =>
      String(swimmer.details?.[field] ?? '').split(/[;,\n\r]+/).map(phone => ({ name:swimmer.name || swimmer.details?.Name || 'Eejo swimmer', phone:phone.trim() }))
    )).filter(({ phone }) => {
      const digits = phone.replace(/\D/g, '');
      if (!digits || seen.has(digits)) return false;
      seen.add(digits);
      return true;
    });
  }

  function buildVCard(contacts) {
    const byName = new Map();
    contacts.forEach(({ name, phone }) => {
      const key = String(name || 'Eejo swimmer').trim() || 'Eejo swimmer';
      const numbers = byName.get(key) || [];
      numbers.push(phone);
      byName.set(key, numbers);
    });
    const escape = value => String(value ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
    return [...byName].map(([name, phones]) => {
      const safeName = escape(name);
      return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${safeName}`, `N:;${safeName};;;`, ...phones.map(phone => `TEL;TYPE=CELL:${escape(phone)}`), 'END:VCARD'].join('\r\n');
    }).join('\r\n') + '\r\n';
  }

  function driveFileId(value) {
    try {
      const url = new URL(String(value ?? '').trim());
      if (url.protocol !== 'https:' || !/(^|\.)drive\.google\.com$/i.test(url.hostname)) return '';
      const pathMatch = url.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/);
      const id = pathMatch?.[1] || (/^\/(?:open|uc|thumbnail|preview)\/?$/.test(url.pathname) ? url.searchParams.get('id') : '');
      return /^[a-zA-Z0-9_-]+$/.test(id || '') ? id : '';
    } catch (_) { return ''; }
  }

  function safeDocumentUrl(value, preview = false) {
    try {
      const url = new URL(String(value ?? '').trim());
      if (url.protocol !== 'https:') return '';
      const id = driveFileId(url.href);
      if (id) return preview ? `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview` : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
      return url.href;
    } catch (_) { return ''; }
  }

  function swimmerDocument(swimmer, kind) {
    const details = swimmer?.details || {};
    const documents = details.Documents && typeof details.Documents === 'object' ? details.Documents : {};
    const candidates = kind === 'profile' ? [details.PhotoPath_FB, documents.profilePhotoUrl, documents.profilePhoto?.url, documents.profilePhoto] :
      kind === 'id' ? [documents.idProofUrl, documents.idProof?.url, documents.idProof, details.IDProofPath, details.IDProof_FB, details.IDPath_FB, details.IdProofUrl] :
        [documents.paymentScreenshotUrl, documents.paymentScreenshot?.url, documents.paymentScreenshot, details.PaymentImagePath, details.PaymentPath_FB, details.PaymentScreenshotPath, details.PaymentScreenshotUrl];
    for (const candidate of candidates) {
      const url = typeof candidate === 'string' ? candidate : candidate?.url || candidate?.downloadUrl || candidate?.fileUrl;
      const safe = safeDocumentUrl(url, false);
      if (safe) return safe;
    }
    return '';
  }

  function profileImageUrl(value) {
    const url = safeDocumentUrl(value, false);
    if (!url) return '';
    const id = driveFileId(url);
    return id ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w800` : url;
  }

  function localPaymentImage(swimmer, files) {
    const name = String(swimmer.name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .trim().replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '');
    const dob = String(swimmer.details?.DOB || '').replace(/[^a-z0-9-]/gi, '');
    if (!name || !dob) return null;
    const prefix = `${name}_${dob}_Payment.`.toLowerCase();
    const matches = Array.from(files || []).filter(file => {
      const filename = file.name.toLowerCase().replace(/^payment_screenshot_/, '');
      return filename.startsWith(prefix) && String(file.type || '').startsWith('image/');
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function paymentTransaction(swimmer) {
    const details = swimmer?.details || {};
    const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const transactionKeys = new Set([
      'transactionid', 'paymenttransactionid', 'upitransactionid', 'utr', 'utrid',
      'paymentutr', 'referenceid', 'upireferenceid', 'transactionreference'
    ]);
    const dateTimeKeys = new Set([
      'datetime', 'dateandtime', 'paymentdatetime', 'transactiondatetime',
      'paymentdateandtime', 'transactiondateandtime', 'paymenttimestamp'
    ]);
    const dateKeys = new Set(['paymentdate', 'transactiondate', 'transferdate', 'paiddate']);
    const timeKeys = new Set(['paymenttime', 'transactiontime', 'transfertime', 'paidtime']);
    const amountKeys = new Set(['amount', 'paymentamount', 'amountpaid', 'transactionamount']);
    const receiverKeys = new Set(['receiverupiid', 'receiverupi', 'payeeupiid', 'receiver']);
    const firstValue = (objects, keys) => {
      for (const object of objects) {
        if (!object || typeof object !== 'object' || Array.isArray(object)) continue;
        for (const [key, value] of Object.entries(object)) {
          if (keys.has(normalize(key)) && value != null && String(value).trim()) return String(value).trim();
        }
      }
      return '';
    };
    const nested = [details.PaymentOCR, details.paymentOcr, details.PaymentDetails, details.paymentDetails,
      details.PaymentInfo, details.paymentInfo, details.TransactionDetails, details.transactionDetails];
    const sources = [...nested, details];
    const dateTime = firstValue(sources, dateTimeKeys);
    const date = firstValue(sources, dateKeys);
    const time = firstValue(sources, timeKeys);
    return {
      transactionId:firstValue(sources, transactionKeys),
      dateTime:dateTime || [date, time].filter(Boolean).join(', '),
      amount:firstValue(nested, amountKeys),
      receiverUpiId:firstValue(nested, receiverKeys)
    };
  }

  // Lists every swimmer; staged (unsaved) values override saved ones and missing data stays blank.
  function transactionRows(swimmers, staged = new Map()) {
    const rows = swimmers.map(swimmer => {
      const transaction = staged.get(swimmer.rosterKey) || paymentTransaction(swimmer);
      const details = swimmer.details || {};
      return {
        name:swimmer.name,
        transactionId:transaction.transactionId || '',
        dateTime:transaction.dateTime || '',
        ageGroup:details.Group || details.group || details.AgeGroup || details.ageGroup || '',
        gender:details.Gender || details.gender || '',
        clubName:details.Club || details.ClubName || details.clubName || details.School || details.school || ''
      };
    });
    return { rows, withTransaction:rows.filter(row => row.transactionId || row.dateTime).length };
  }

  function buildTransactionCsv(rows) {
    const cell = value => {
      let result = String(value ?? '');
      // Prevent untrusted roster or OCR text from being interpreted as a spreadsheet formula.
      if (/^[\t\r\n]/.test(result) || /^[\s\u0000-\u001f]*[=+@-]/.test(result)) result = "'" + result;
      return '"' + result.replace(/"/g, '""') + '"';
    };
    return [['Name', 'Transaction ID', 'Date and Time', 'Age Group', 'Gender', 'Club Name'],
      ...rows.map(row => [row.name, row.transactionId, row.dateTime, row.ageGroup, row.gender, row.clubName])]
      .map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  return { apiVersion: '20261224-export-save-v6', safeMeetKey, findHeat, swimmerRecord, heatSwimmers, allSwimmers, contactValues, phoneContacts, buildVCard, safeDocumentUrl, profileImageUrl, driveFileId, swimmerDocument, localPaymentImage, paymentTransaction, transactionRows, buildTransactionCsv };
});
