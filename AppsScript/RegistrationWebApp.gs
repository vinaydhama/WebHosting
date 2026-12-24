/**
 * Eejo event registration Apps Script backend.
 * Copy this file into the Apps Script project used by Register/Events.json,
 * then deploy a new Web App version.
 */

// Set this to the meet node, without the trailing .json.
const FIREBASE_DB_URL = 'https://riviera-certificates-test-default-rtdb.firebaseio.com/Eejo/Events/Hassan_Swimmers_Club_Event_2026';
const DRIVE_FOLDER_ID = '1KTfngHF3zq85D89J0reI9ZulQfkm-UyF';

const MAX_FILE_BYTES_ = {
  profilePhoto: 2 * 1024 * 1024,
  idProof: 5 * 1024 * 1024,
  paymentScreenshot: 5 * 1024 * 1024
};

/** Receives JSON POSTs from EventRegistration.html. */
function doPost(e) {
  try {
    const requestBody = e && e.postData && e.postData.contents;
    if (!requestBody) throw new Error('Request body is empty.');

    const payload = JSON.parse(requestBody);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        !payload.userInfo || typeof payload.userInfo !== 'object' ||
        !payload.files || typeof payload.files !== 'object') {
      throw new Error('Expected JSON containing userInfo and files.');
    }

    return jsonOutput_(recordUserRegistration(payload.userInfo, payload.files));
  } catch (error) {
    return jsonOutput_({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

/** Keeps the existing Apps Script GET form working, if RegistrationForm.html exists. */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('RegistrationForm')
    .setTitle('User Registration');
}

/** Uploads the three required documents directly into the configured Drive folder. */
function uploadRegistrationFiles(files) {
  if (!DRIVE_FOLDER_ID || DRIVE_FOLDER_ID === 'INSERT_DRIVE_FOLDER_ID_HERE') {
    throw new Error('DRIVE_FOLDER_ID is not configured.');
  }
  if (!files || !files.profilePhoto || !files.idProof || !files.paymentScreenshot) {
    throw new Error('All three files (profilePhoto, idProof, paymentScreenshot) are required.');
  }

  const allowedTypes = {
    profilePhoto: /^image\//i,
    idProof: /^(image\/|application\/pdf$)/i,
    paymentScreenshot: /^image\//i
  };
  const prepared = {};
  Object.keys(MAX_FILE_BYTES_).forEach(function (name) {
    prepared[name] = toBlob_(files[name], name, allowedTypes[name], MAX_FILE_BYTES_[name]);
  });

  const parentFolder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  const labels = {
    profilePhoto: 'profile_photo',
    idProof: 'id_proof',
    paymentScreenshot: 'payment_screenshot'
  };
  const saved = {};
  Object.keys(prepared).forEach(function (name) {
    const driveFile = parentFolder.createFile(prepared[name].setName(labels[name] + '_' + safeFilename_(prepared[name].getName())));
    saved[name] = driveFile.getUrl();
  });

  return {
    success: true,
    documents: {
      profilePhotoUrl: saved.profilePhoto,
      idProofUrl: saved.idProof,
      paymentScreenshotUrl: saved.paymentScreenshot
    }
  };
}

/** Saves or updates the swimmer record under SwimmerDetails/<normalized name>. */
function saveRegistrationToFirebase(userInfo, documents) {
  if (!FIREBASE_DB_URL || FIREBASE_DB_URL.indexOf('INSERT_') === 0) {
    throw new Error('FIREBASE_DB_URL is not configured.');
  }
  if (!userInfo || typeof userInfo !== 'object' || Array.isArray(userInfo)) {
    throw new Error('userInfo must be a valid object.');
  }
  if (!documents || typeof documents !== 'object' || Array.isArray(documents)) {
    throw new Error('documents must be a valid object.');
  }

  const swimmerName = normalizeName_(userInfo.Name || userInfo.name || userInfo.fullName || '');
  if (!swimmerName) throw new Error('Swimmer Name is required.');
  if (Utilities.newBlob(swimmerName, 'text/plain').getBytes().length > 768) {
    throw new Error('Swimmer name is too long for a Firebase key.');
  }
  const authToken = PropertiesService.getScriptProperties().getProperty('FIREBASE_AUTH_TOKEN') || '';
  const cleanDbUrl = FIREBASE_DB_URL.replace(/\/+$/, '').replace(/\.json$/i, '');
  const dbEndpoint = cleanDbUrl + '/SwimmerDetails/' + encodeURIComponent(swimmerName) + '.json' +
    (authToken ? '?auth=' + encodeURIComponent(authToken) : '');
  const existingResponse = fetchWithRetry_(dbEndpoint, { method: 'get', muteHttpExceptions: true });
  let previous;
  try { previous = JSON.parse(existingResponse.getContentText() || 'null') || {}; }
  catch (_) { throw new Error('Firebase returned invalid swimmer data.'); }

  const dob = userInfo.DOB || userInfo.dob || '';
  if (previous.DOB && previous.DOB !== dob) {
    throw new Error('A swimmer with this name and a different DOB already exists. Contact the organizer.');
  }
  const rawGender = userInfo.Gender || userInfo.gender || '';
  const gender = { Male: 'B', Female: 'G', B: 'B', G: 'G' }[rawGender];
  const group = userInfo.Group || userInfo.group || '';
  const rawEvents = Array.isArray(userInfo.Events) ? userInfo.Events :
    (Array.isArray(userInfo.events) ? userInfo.events : []);
  if (!gender || !group || !rawEvents.length) throw new Error('Swimmer group, gender and events are required.');

  const previousEvents = Object.values(previous.Events || {});
  const seenEvents = {};
  const mergedEvents = [];
  rawEvents.forEach(function (item) {
    const eventName = typeof item === 'string' ? item : (item && item.EventName);
    if (!eventName || seenEvents[eventName]) return;
    seenEvents[eventName] = true;
    const prevEvent = previousEvents.find(function (event) { return event && event.EventName === eventName; });
    mergedEvents.push(Object.assign(
      { Available: true, BestTimeings: '0' },
      prevEvent || {},
      typeof item === 'object' && item !== null ? item : {},
      { EventName: eventName }
    ));
  });

  const photoPath = documents.profilePhotoUrl || userInfo.PhotoPath_FB || '';
  const regTime = previous.RegTime || userInfo.RegTime ||
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const swimmerRecord = Object.assign({}, previous, {
    Club: userInfo.Club || userInfo.clubName || userInfo.school || '',
    ClubShort: previous.ClubShort !== undefined ? previous.ClubShort : (userInfo.ClubShort || ''),
    DOB: dob,
    Events: mergedEvents,
    Gender: gender,
    Group: group,
    ID: previous.ID !== undefined ? previous.ID : (userInfo.ID || swimmerName),
    MailID: userInfo.MailID || userInfo.email || '',
    MobileNumber: userInfo.MobileNumber || userInfo.mobile || userInfo.phone || '',
    Name: swimmerName,
    PhotoPath_FB: photoPath || previous.PhotoPath_FB || '',
    PhotoPath_Local: previous.PhotoPath_Local || userInfo.PhotoPath_Local || '',
    Documents: Object.assign({}, previous.Documents || {}, documents),
    PaymentOCR: documents.paymentScreenshotUrl ? {
      transactionId: String((userInfo.paymentOcr || {}).transactionId || '').trim().slice(0, 100),
      dateTime: String((userInfo.paymentOcr || {}).dateTime || '').trim().slice(0, 100)
    } : (previous.PaymentOCR || {}),
    RegTime: regTime
  });

  const writeResponse = fetchWithRetry_(dbEndpoint, {
    method: 'put',
    contentType: 'application/json',
    payload: JSON.stringify(swimmerRecord),
    muteHttpExceptions: true
  });
  if (writeResponse.getResponseCode() < 200 || writeResponse.getResponseCode() >= 300) {
    throw new Error('Firebase did not confirm the swimmer record update.');
  }
  return {
    success: true,
    registrationId: swimmerName,
    documents: documents
  };
}

function normalizeName_(rawName) {
  return String(rawName || '').normalize('NFKC')
    .replace(/[.#$\[\]\/\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** Uploads files and records the registration as one Apps Script operation. */
function recordUserRegistration(userInfo, files) {
  const uploadResult = uploadRegistrationFiles(files);
  return saveRegistrationToFirebase(userInfo, uploadResult.documents);
}

function toBlob_(fileInput, defaultName, allowedMimeType, maxBytes) {
  let blob;
  if (fileInput && typeof fileInput.getBytes === 'function') {
    blob = fileInput;
  } else if (fileInput && typeof fileInput.base64Data === 'string' && typeof fileInput.mimeType === 'string') {
    const mimeType = fileInput.mimeType.trim().toLowerCase();
    if (!allowedMimeType.test(mimeType)) throw new Error('Unsupported file type for ' + defaultName + '.');
    const cleanBase64 = fileInput.base64Data.replace(/^data:[^;,]+;base64,/i, '').replace(/\s/g, '');
    if (!cleanBase64) throw new Error('Empty file data for ' + defaultName + '.');
    const bytes = Utilities.base64Decode(cleanBase64);
    if (bytes.length > maxBytes) throw new Error(defaultName + ' exceeds the allowed file size.');
    const filename = safeFilename_(fileInput.fileName || defaultName);
    blob = Utilities.newBlob(bytes, mimeType, filename);
  } else {
    throw new Error('Invalid file input for ' + defaultName + '.');
  }

  if (blob.getBytes().length > maxBytes) throw new Error(defaultName + ' exceeds the allowed file size.');
  if (!allowedMimeType.test(String(blob.getContentType() || ''))) throw new Error('Unsupported file type for ' + defaultName + '.');
  return blob;
}

function safeFilename_(value) {
  return String(value || 'upload')
    .replace(/[\\/<>:"|?*\u0000-\u001f]/g, '_')
    .replace(/\.\./g, '_')
    .slice(0, 120) || 'upload';
}

function jsonOutput_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Executes Firebase requests with limited retries for rate limits/transient errors. */
function fetchWithRetry_(url, options) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = UrlFetchApp.fetch(url, options);
    const code = response.getResponseCode();
    if (code >= 200 && code < 300) return response;

    if (code >= 400 && code < 500 && code !== 429) {
      throw new Error('Firebase request failed with status ' + code + ': ' + response.getContentText());
    }
    if (attempt < maxAttempts) {
      const headers = response.getHeaders();
      const retryAfter = Number(headers['Retry-After'] || headers['retry-after']) || Math.pow(2, attempt);
      Utilities.sleep(Math.min(retryAfter, 10) * 1000);
    }
  }
  throw new Error('Firebase request failed after ' + maxAttempts + ' attempts.');
}
