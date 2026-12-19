(function (root) {
  'use strict';

  const baseUrl = 'https://riviera-certificates-test-default-rtdb.firebaseio.com/Eejo/Events';

  function key(value, label) {
    if (typeof value !== 'string' || !value.trim() || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(value)) {
      throw new Error(`${label} is missing or contains characters Firebase does not allow.`);
    }
    return value.trim();
  }

  function meetKey(config) {
    return key(config?.FireBaseName, 'Event configuration FireBaseName');
  }

  function normalizeName(value) {
    const name = String(value ?? '').normalize('NFKC')
      .replace(/[.#$\[\]\/\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
      .replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(name)) throw new Error('Enter a swimmer name containing letters or numbers.');
    if (new TextEncoder().encode(name).length > 768) throw new Error('Swimmer name is too long for a Firebase key.');
    return key(name, 'Swimmer name');
  }

  function meetUrl(meet) {
    return `${baseUrl}/${encodeURIComponent(key(meet, 'MeetName'))}`;
  }

  function uploadedPhotoUrl(result = {}) {
    const documents = result.documents || result;
    const photo = documents.profilePhoto || documents.photo || documents.ProfilePhoto || {};
    const candidates = [
      result.PhotoPath_FB,
      result.photoUrl,
      result.photo?.url,
      documents.profilePhotoUrl,
      typeof documents.profilePhoto === 'string' ? documents.profilePhoto : null,
      typeof documents.photo === 'string' ? documents.photo : null,
      photo.url,
      photo.downloadUrl,
      photo.fileUrl,
      photo.PhotoPath_FB
    ];
    return candidates.find(value => typeof value === 'string' && /^https?:\/\//i.test(value));
  }

  async function checkMeet(meet) {
    const response = await root.fetch(`${meetUrl(meet)}/MeetName.json`);
    if (!response.ok) throw new Error('Could not verify the Firebase meet. Check access and try again.');
    if (!await response.json()) throw new Error('The meet configured by FireBaseName does not exist in Firebase.');
  }

  function buildSwimmer(payload, result, previous = {}) {
    const name = normalizeName(payload.name);
    if (previous.DOB && previous.DOB !== payload.dob) {
      throw new Error('A swimmer with this name and a different DOB already exists. Contact the organizer.');
    }
    const gender = { Male: 'B', Female: 'G', B: 'B', G: 'G' }[payload.gender];
    if (!gender || !payload.group || !payload.events?.length) throw new Error('Swimmer group, gender and events are required.');
    const previousEvents = Object.values(previous.Events || {});
    const photoPath = uploadedPhotoUrl(result);
    if (payload.photo && !photoPath) throw new Error('Photo upload did not return a usable image URL. Swimmer details were not saved.');
    return {
      ...previous,
      Club: payload.clubName || payload.school || '',
      ClubShort: previous.ClubShort ?? '',
      DOB: payload.dob,
      Events: [...new Set(payload.events)].map(EventName => ({
        Available: true,
        BestTimeings: '0',
        ...previousEvents.find(event => event?.EventName === EventName),
        EventName
      })),
      Gender: gender,
      Group: payload.group,
      ID: previous.ID ?? name,
      MailID: payload.email || '',
      MobileNumber: payload.mobile || '',
      Name: name,
      PhotoPath_FB: photoPath || previous.PhotoPath_FB || '',
      PhotoPath_Local: previous.PhotoPath_Local || '',
      RegTime: previous.RegTime || new Date().toISOString().slice(0, 19).replace('T', ' ')
    };
  }

  async function saveSwimmer(meet, payload, result = {}) {
    const swimmerName = normalizeName(payload?.name);
    const safePayload = { ...payload, name: swimmerName };
    const url = `${meetUrl(meet)}/SwimmerDetails/${encodeURIComponent(swimmerName)}.json`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await root.fetch(url, { headers: { 'X-Firebase-ETag': 'true' } });
      if (!current.ok) throw new Error('Could not read the Firebase swimmer record.');
      const previous = await current.json();
      const etag = current.headers.get('ETag');
      if (!etag) throw new Error('Firebase did not return an ETag; swimmer data was not overwritten.');
      const swimmer = buildSwimmer(safePayload, result, previous || {});
      const response = await root.fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': etag },
        body: JSON.stringify(swimmer)
      });
      if (response.status === 412) continue;
      if (!response.ok) throw new Error('Could not save SwimmerDetails in Firebase. Check write access with the organizer.');
      return swimmer;
    }
    throw new Error('The swimmer record changed during registration. Please try again.');
  }

  root.EventRegistrationFirebase = { meetKey, checkMeet, buildSwimmer, saveSwimmer, normalizeName, uploadedPhotoUrl };
})(window);