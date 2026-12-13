/* Scoped cloud uploads use the loaded Firebase key and conditional writes. */
function editorCloudCanonical(value) {
  if (value == null || typeof value !== 'object') return value ?? null;
  const result = {};
  Object.keys(value).sort().forEach(key => {
    const item = editorCloudCanonical(value[key]);
    if (item !== null) result[key] = item;
  });
  return Object.keys(result).length ? result : null;
}

function editorCloudEqual(a, b) {
  return JSON.stringify(editorCloudCanonical(a)) === JSON.stringify(editorCloudCanonical(b));
}

function editorCloudEventValue(row) {
  const match = /^tblEventsRow(\d+)$/.exec(row.id || '');
  if (!match) throw new Error('Invalid event row.');
  const parts = ['EventDistencecell', 'EventStrokecell', 'EventGroupcell', 'EventGendercell']
    .map(prefix => document.getElementById(prefix + match[1])?.value?.trim());
  if (parts.some(value => value === undefined)) throw new Error('An event control is missing.');
  return parts.join('_');
}

function editorCloudGroup(row) {
  const match = /^tblgroupRow(\d+)$/.exec(row.id || '');
  if (!match) throw new Error('Invalid group row.');
  const id = match[1];
  const values = ['GrpIDcell', 'GrpNamecell', 'GrpFromcellvar', 'GrpTocellvar']
    .map(prefix => document.getElementById(prefix + id)?.value?.trim());
  if (values.some(value => !value)) throw new Error('Complete the group ID, name and dates before uploading.');
  const [key, GroupName, FromDate, ToDate] = values;
  if (row.dataset.sourceGroupKey != null && row.dataset.sourceGroupKey !== key) throw new Error('Changing a group ID requires a full meet update.');
  return { key, value: { ...(MeetUpdatedData.GroupDetails?.[key] || {}), GroupName, FromDate, ToDate } };
}

function editorCloudBuildScope(scope, index) {
  const snapshot = JSON.parse(JSON.stringify(MeetUpdatedData));
  const rows = selector => Array.from(document.querySelectorAll(selector));
  if (scope === 'meetField') {
    if (!['MeetName', 'MeetAddress', 'MeetDate', 'Boards'].includes(index)) throw new Error('Unsupported meet field.');
    CaptureMeetTable(snapshot, true);
    if (index === 'MeetName' && !snapshot.MeetName) throw new Error('Enter a meet name before uploading.');
    return { path: [index], payload: snapshot[index], label: index };
  }
  if (scope === 'meet') {
    CaptureMeetTable(snapshot, true);
    if (!snapshot.MeetName) throw new Error('Enter a meet name before uploading.');
    return { path: [], meetFields: ['MeetName', 'MeetAddress', 'MeetDate', 'Boards', 'NoOFEvents'], payload: snapshot, label: 'meet details' };
  }
  if (scope === 'swimmer' || scope === 'swimmers') {
    const row = scope === 'swimmer' ? document.getElementById('tblSwimmersRow' + index) : null;
    if (scope === 'swimmer' && !row) throw new Error('Swimmer row not found.');
    if (row && row.dataset.sourceSwimmerKey == null) throw new Error('For a new swimmer, upload the complete swimmer table.');
    CaptureSwDetailsTable(snapshot, true, scope === 'swimmer' ? index : null);
    if (scope === 'swimmers') return { path: ['SwimmerDetails'], payload: snapshot.SwimmerDetails, label: 'all swimmers', bulk: true };
    const key = row.dataset.sourceSwimmerKey ?? document.getElementById('SwimmersNamecell' + index)?.value?.trim();
    if (!key || !Object.prototype.hasOwnProperty.call(snapshot.SwimmerDetails, key)) throw new Error('Swimmer data could not be captured.');
    if (row.dataset.sourceSwimmerKey == null && cloudMeetBaseline?.SwimmerDetails?.[key] != null) throw new Error('A swimmer with that cloud key already exists.');
    return { path: ['SwimmerDetails', key], payload: snapshot.SwimmerDetails[key], label: 'swimmer', row, sourceProperty: 'sourceSwimmerKey', sourceKey: key };
  }
  if (scope === 'group' || scope === 'groups') {
    if (scope === 'group') {
      const row = document.getElementById('tblgroupRow' + index);
      if (!row) throw new Error('Group row not found.');
      if (row.dataset.sourceGroupKey == null) throw new Error('For a new group, upload the complete group table.');
      const group = editorCloudGroup(row);
      if (row.dataset.sourceGroupKey == null && cloudMeetBaseline?.GroupDetails?.[group.key] != null) throw new Error('A group with that cloud key already exists.');
      return { path: ['GroupDetails', group.key], payload: group.value, label: 'group', row, sourceProperty: 'sourceGroupKey', sourceKey: group.key };
    }
    const groups = {};
    rows('#tblGroups tr[id^="tblgroupRow"]').forEach(row => {
      const group = editorCloudGroup(row);
      if (Object.prototype.hasOwnProperty.call(groups, group.key)) throw new Error(`Duplicate group ID: ${group.key}`);
      groups[group.key] = group.value;
    });
    return { path: ['GroupDetails'], payload: groups, label: 'all groups (not group order)', bulk: true };
  }
  if (scope === 'event' || scope === 'events') {
    const eventRows = rows('#tblEvents tr[id^="tblEventsRow"]');
    if (scope === 'events') return { path: ['EventList'], payload: eventRows.map(editorCloudEventValue), label: 'the event list (not event details or heats)', bulk: true, eventRows };
    const row = document.getElementById('tblEventsRow' + index);
    const sourceIndex = row?.dataset.sourceEventIndex;
    if (sourceIndex == null || !Array.isArray(cloudMeetBaseline?.EventList) || !(sourceIndex in cloudMeetBaseline.EventList)) throw new Error('For a new event, upload the complete event list.');
    const list = JSON.parse(JSON.stringify(cloudMeetBaseline.EventList));
    list[Number(sourceIndex)] = editorCloudEventValue(row);
    return { path: ['EventList'], payload: list, label: 'one event list entry (not event details or heats)' };
  }
  if (scope === 'heats') {
    const heatIds = new Set();
    rows('#tblHeatDetails tr[id^="tblHeatDetailsRow"]').forEach(row => {
      const index = row.id.replace('tblHeatDetailsRow', '');
      const id = document.getElementById('HeatNamecell' + index)?.value?.trim();
      if (!id || (row.dataset.sourceHeatId != null && id !== row.dataset.sourceHeatId) || (row.dataset.sourceHeatKey != null && id !== row.dataset.sourceHeatKey)) throw new Error('Renamed or nonstandard heat keys require a full meet upload.');
      if (heatIds.has(id)) throw new Error(`Duplicate heat ID: ${id}`);
      heatIds.add(id);
    });
    CaptureHeatDetailsTable(snapshot, true);
    return { path: ['EventDetails'], payload: snapshot.EventDetails, label: 'all event details and heats', bulk: true };
  }
  throw new Error('Unsupported upload scope.');
}

async function uploadEditorScopeOnline(scope, index, button) {
  if (button.disabled || cloudWriteInProgress) return;
  button.disabled = true;
  cloudWriteInProgress = true;
  const controller = new AbortController();
  let timeout;
  let writing = false;
  try {
    const meetKey = selectedCloudMeetKey;
    if (!meetKey || !cloudMeetBaseline || !MeetUpdatedData) throw new Error('Load a meet from the cloud first.');
    const loadedBaseline = cloudMeetBaseline;
    const operation = editorCloudBuildScope(scope, index);
    const keys = [meetKey, ...operation.path];
    if (keys.some(key => !key || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(key))) throw new Error('The Firebase path contains an invalid key.');
    validateFirebaseKeys(operation.payload);
    let url = FirebaseURLToWrite + keys.map(encodeURIComponent).join('/') + '.json';
    const mirrorUrl = url;
    if (operation.bulk && !await confirmCloudOverwrite(url, `Replace ${operation.label} in Firebase with all rows in the editor, including rows hidden by search? Removed rows will be deleted.`, 'Confirm scoped upload')) return;
    if (selectedCloudMeetKey !== meetKey || cloudMeetBaseline !== loadedBaseline || !button.isConnected) throw new Error('The selected meet changed; upload cancelled.');
    timeout = setTimeout(() => controller.abort(), 30000);
    showhide('BusyIndicatorpop', 'Uploading ' + operation.label);
    showToast('Checking Firebase…', { type: 'loading', persistent: true });
    const response = await fetch(url, { signal: controller.signal, headers: { 'X-Firebase-ETag': 'true' } });
    if (!response.ok) throw new Error(`Could not check Firebase (HTTP ${response.status}).`);
    const remote = await response.json();
    let etag = response.headers.get('ETag');
    if (!etag) throw new Error('Firebase did not provide a version for the selected data.');
    let baseline = cloudMeetBaseline;
    for (const key of operation.path) baseline = baseline?.[key];
    let uploadPayload = operation.payload;
    if (scope === 'heats' && baseline == null && remote == null) {
      const meetUrl = FirebaseURLToWrite + encodeURIComponent(meetKey) + '.json';
      const meetResponse = await fetch(meetUrl, { signal: controller.signal, headers: { 'X-Firebase-ETag': 'true' } });
      if (!meetResponse.ok) throw new Error(`Could not check the cloud meet (HTTP ${meetResponse.status}).`);
      const remoteMeet = await meetResponse.json();
      etag = meetResponse.headers.get('ETag');
      if (!etag || !remoteMeet || typeof remoteMeet !== 'object' || Array.isArray(remoteMeet) || remoteMeet.EventDetails != null || !editorCloudEqual(remoteMeet.EventList, cloudMeetBaseline.EventList)) throw new Error('The cloud meet changed or is missing. Reload before uploading.');
      uploadPayload = { ...remoteMeet, EventDetails: operation.payload };
      url = meetUrl;
    } else if (!operation.meetFields && (baseline == null || remote == null)) throw new Error('The cloud data is missing. Reload the meet or use a full meet upload.');
    if (operation.meetFields) {
      if (!remote) throw new Error('The cloud meet no longer exists.');
      if (operation.meetFields.some(key => !editorCloudEqual(remote[key], baseline?.[key]))) throw new Error('Cloud meet details changed since loading. Reload before uploading.');
      operation.meetFields.forEach(key => { remote[key] = operation.payload[key]; });
      operation.payload = remote;
    } else if (!editorCloudEqual(remote, baseline)) {
      throw new Error('The cloud data changed since loading. Reload before uploading.');
    }
    if (selectedCloudMeetKey !== meetKey || cloudMeetBaseline !== loadedBaseline || !button.isConnected) throw new Error('The selected meet changed; upload cancelled.');
    writing = true;
    const body = JSON.stringify(operation.meetFields ? operation.payload : uploadPayload);
    const put = await fetch(url, { method: 'PUT', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body });
    if (!put.ok) throw new Error(put.status === 412 ? 'Cloud data changed during upload. Reload and retry.' : `Firebase rejected the upload (HTTP ${put.status}).`);
    if (selectedCloudMeetKey === meetKey && cloudMeetBaseline === loadedBaseline) {
      if (operation.meetFields) {
        operation.meetFields.forEach(key => { cloudMeetBaseline[key] = operation.payload[key]; MeetUpdatedData[key] = operation.payload[key]; });
      } else {
        for (const root of [cloudMeetBaseline, MeetUpdatedData]) {
          let parent = root;
          operation.path.slice(0, -1).forEach(key => { if (!parent[key]) parent[key] = {}; parent = parent[key]; });
          parent[operation.path.at(-1)] = JSON.parse(JSON.stringify(operation.payload));
        }
        if (operation.eventRows) operation.eventRows.forEach((row, i) => { row.dataset.sourceEventIndex = String(i); });
        if (operation.row && operation.sourceProperty) operation.row.dataset[operation.sourceProperty] = operation.sourceKey;
      }
    }
    const localCopy = await mirrorFirebaseUpload(mirrorUrl);
    showToast(localCopy.ok ? 'Uploaded ' + operation.label + ' and saved the local copy.' : 'Cloud saved, but local copy failed: ' + localCopy.error, { type: localCopy.ok ? 'success' : 'error', persistent: !localCopy.ok, duration: 8000 });
    showCloudSavePath(url, 'Cloud data saved', localCopy);
  } catch (error) {
    console.error('Scoped cloud upload failed:', error);
    const message = writing && (error.name === 'AbortError' || error instanceof TypeError)
      ? 'Upload outcome is unknown. Check Firebase before retrying.' : error.message;
    showToast(message || 'Cloud upload failed.', { type: 'error', persistent: true });
  } finally {
    if (timeout) clearTimeout(timeout);
    showhide('BusyIndicatorpop', '');
    cloudWriteInProgress = false;
    button.disabled = false;
  }
}