function CaptureMeetTable(MeetUpdatedData, strict = false) {
  try {
    const meetNameEl    = getEl("tblMeet_MeetName",    { required: true, desc: "Meet Name" });
    const meetAddrEl    = getEl("tblMeet_MeetAddress", { required: true, desc: "Meet Address" });
    const meetDateEl    = getEl("tblMeetDate",         { required: true, desc: "Meet Date" });
    const boardsEl      = getEl("tblMeet_txtBoards",   { required: true, desc: "Boards count" });
    const eventCountEl  = getEl("txt_NoOF_Events");

    // If any required element is missing, bail out with a warning but return the input unchanged.
    if (!meetNameEl || !meetAddrEl || !meetDateEl || !boardsEl) {
      if (strict) throw new Error('Meet details are not loaded.');
      log.warn("CaptureMeetTable: Missing required inputs; returning original MeetUpdatedData.");
      return MeetUpdatedData;
    }

    const meetName = normalizeStr(meetNameEl.value);
    const meetAddr = normalizeStr(meetAddrEl.value);
    const meetDate = normalizeStr(meetDateEl.value);

    // Boards: keep as string if downstream expects string; otherwise parseInt.
    const boardsValue = toInt(boardsEl.value, 1);
    const boards = boardsValue > 0 ? boardsValue : 1;

    const countText = String(eventCountEl?.value ?? '').trim();
    const eventCount = /^\d+$/.test(countText) ? Number(countText) : NaN;
    if (eventCountEl && (!Number.isInteger(eventCount) || eventCount < 1 || eventCount > 100)) throw new Error('Enter a number of events between 1 and 100.');

    MeetUpdatedData.MeetName   = meetName;
    MeetUpdatedData.MeetAddress= meetAddr;
    MeetUpdatedData.MeetDate   = meetDate;
    MeetUpdatedData.Boards     = boards;
    if (eventCountEl) MeetUpdatedData.NoOFEvents = eventCount;

    log.info("CaptureMeetTable: captured.", { meetName, meetAddr, meetDate, boards });
    return MeetUpdatedData;
  } catch (err) {
    if (strict) throw err;
    log.error("CaptureMeetTable: fatal error.", err);
    return MeetUpdatedData;
  }
}

function CaptureSwDetailsTable(MeetUpdatedData, strict = false, onlyRow = null) {
  try {
    const tblSwimmers = getEl('tblSwDetails', { required: true, desc: "Swimmers table" });
    if (!tblSwimmers) {
      if (strict) throw new Error('Swimmer details are not loaded.');
      log.warn("CaptureSwDetailsTable: tblSwDetails missing.");
      return MeetUpdatedData;
    }

    const previousSwimmers = MeetUpdatedData.SwimmerDetails || {};
    const capturedSwimmers = {};
    const usedSwimmers = new Set();

    for (const row of Array.from(tblSwimmers.rows)) {
      const match = /^tblSwimmersRow(\d+)$/.exec(row.id || '');
      if (!match) continue;
      const i = match[1];
      if (onlyRow !== null && String(onlyRow) !== i) continue;
      const nameEl   = getEl("SwimmersNamecell" + i);
      const dobEl = getEl("SwimmersDOBcell" + i);
      const groupEl  = getEl("SwimmerGroupCell" + i);
      const clubEl   = getEl("SwimmerClubCell" + i);
      const clubElShort   = getEl("SwimmerClubShortCell" + i);
      const genderEl = getEl("SwimmerGenderCell" + i);
      const tblSel   = getEl("tblSwSelectedEvents" + i);
      const clubShort  = normalizeStr(clubElShort?.value);
      const SwaName  = normalizeStr(nameEl?.value);
      const dob = normalizeStr(dobEl?.value);
      const RegTimeEl = getEl("SwimmerRegTimeCell" + i);
      const RegTimeElstr = normalizeStr(RegTimeEl?.value);
      const SwGroup  = normalizeStr(groupEl?.value);
      const SwClub   = normalizeStr(clubEl?.value);
      const Gender   = normalizeStr(genderEl?.value);

      if (!SwaName) {
        if (strict) throw new Error('A swimmer row has no name.');
        log.warn("CaptureSwDetailsTable: Missing swimmer name; skipping row.", { rowIndex: i });
        continue;
      }

      if (strict && Object.prototype.hasOwnProperty.call(capturedSwimmers, SwaName)) {
        throw new Error(`Duplicate swimmer name: ${SwaName}`);
      }

      const swimmerId = normalizeStr(getEl("SwimmerIDCell" + i)?.value);
      const sourceKey = row.dataset.sourceSwimmerKey;
      const previousEntry = (sourceKey != null && Object.prototype.hasOwnProperty.call(previousSwimmers, sourceKey) ? [sourceKey, previousSwimmers[sourceKey]] : null) || Object.entries(previousSwimmers).find(([key, swimmer]) =>
          !usedSwimmers.has(key) && (key === SwaName || swimmer?.Name === SwaName)) ||
          (swimmerId && Object.entries(previousSwimmers).find(([key, swimmer]) =>
            !usedSwimmers.has(key) && String(swimmer?.ID ?? '').trim() === swimmerId));
      const previous = previousEntry?.[1] || {};
      if (previousEntry) usedSwimmers.add(previousEntry[0]);

      const EventList = [];
      const eventKeys = [];
      if (tblSel) {
        for (const eventRow of Array.from(tblSel.rows)) {
          const evSel = eventRow.querySelector('select[id^="SwimmersEventSelector"]');
          if (!evSel) continue;
          const suffix = evSel.id.substring("SwimmersEventSelector".length);
          const availEl = getEl("SwimmersAvailablecell" + suffix);
          const bestEl = getEl("SwimmersEventBestTime" + suffix);

          const Available = !!availEl?.checked;
          const BestTimeings = bestEl?.value ?? '';
          const EventName = evSel.value;
          const eventKey = eventRow._swimmerEventKey;
          const original = eventKey != null && previous.Events && Object.prototype.hasOwnProperty.call(previous.Events, eventKey)
            ? previous.Events[eventKey] : eventRow._swimmerEventOriginal;
          const baseline = eventRow._swimmerEventDisplay;
          if (eventRow._swimmerStoredEvent && baseline && EventName === baseline.name &&
              BestTimeings === baseline.time && Available === baseline.available) {
            EventList.push(original);
            eventKeys.push(eventKey);
          } else if (eventRow._swimmerStoredEvent || EventName) {
            const event = original && typeof original === 'object' && !Array.isArray(original) ? { ...original } : {};
            if (!baseline || EventName !== baseline.name) event.EventName = EventName;
            if (!baseline || BestTimeings !== baseline.time) event.BestTimeings = BestTimeings;
            if (!baseline || Available !== baseline.available) event.Available = Available;
            if (!eventRow._swimmerStoredEvent) {
              event.EventName = EventName;
              event.BestTimeings = BestTimeings;
              event.Available = Available;
            }
            EventList.push(event);
            eventKeys.push(eventRow._swimmerEventKey);
          }
        }
      } else {
        log.debug("CaptureSwDetailsTable: No selected-events table for swimmer.", { rowIndex: i });
        if (Array.isArray(previous.Events)) EventList.push(...previous.Events);
      }

      let capturedEvents = EventList;
      if (previous.Events && typeof previous.Events === 'object' && !Array.isArray(previous.Events)) {
        if (!tblSel) {
          capturedEvents = previous.Events;
        } else {
          capturedEvents = Object.create(null);
          const reserved = new Set(eventKeys.filter(key => key != null));
          let nextKey = 0;
          EventList.forEach((event, index) => {
            let key = eventKeys[index];
            if (key == null) {
              while (reserved.has(String(nextKey))) nextKey++;
              key = String(nextKey++);
              reserved.add(key);
            }
            capturedEvents[key] = event;
          });
        }
      }

      let regDisplay = typeof parseRegTimeToDatetimeLocal === 'function' ? parseRegTimeToDatetimeLocal(previous.RegTime) : previous.RegTime;
      if (RegTimeEl) {
        const probe = document.createElement('input');
        probe.type = 'datetime-local';
        probe.value = regDisplay || '';
        regDisplay = probe.value;
      }
      const localPhoto = getEl("SwimmerPhotoCell" + i);
      const fbPhoto = getEl("SwimmerPhotoFBCell" + i);
      const outputKey = sourceKey ?? SwaName;
      capturedSwimmers[outputKey] = {
        ...previous,
        'Name': SwaName,
        'Group': SwGroup,
        'Gender': Gender,
        'Events': capturedEvents,
        'Club': SwClub,
        'ClubShort':clubShort,
        'RegTime': RegTimeElstr === normalizeStr(regDisplay) ? previous.RegTime : RegTimeElstr,
      };
      if (dobEl && (dobEl.dataset.edited === 'true' || dob !== dobEl.dataset.initialValue)) {
        capturedSwimmers[outputKey].DOB = dob;
      } else if (!Object.prototype.hasOwnProperty.call(previous, 'DOB')) {
        capturedSwimmers[outputKey].DOB = '';
      }
      if (swimmerId || Object.prototype.hasOwnProperty.call(previous, 'ID')) {
        capturedSwimmers[outputKey].ID = swimmerId === String(previous.ID ?? '').trim() ? previous.ID : swimmerId;
      }
      if (localPhoto && localPhoto.value !== String(previous.PhotoPath_Local ?? '')) {
        capturedSwimmers[outputKey].PhotoPath_Local = localPhoto.value;
      }
      if (fbPhoto && fbPhoto.value !== String(previous.PhotoPath_FB ?? '')) {
        capturedSwimmers[outputKey].PhotoPath_FB = fbPhoto.value;
      }
    }

    MeetUpdatedData.SwimmerDetails = capturedSwimmers;
    log.info("CaptureSwDetailsTable: captured.", { swimmersCount: Object.keys(MeetUpdatedData.SwimmerDetails).length });
    return MeetUpdatedData;
  } catch (err) {
    if (strict) throw err;
    log.error("CaptureSwDetailsTable: fatal error.", err);
    return MeetUpdatedData;
  }
}


function CaptureGroupTable(MeetUpdatedData, strict = false) {
  try {
    const tblGroups = getEl('tblGroups', { required: true, desc: "Groups table" });
    if (!tblGroups) {
      if (strict) throw new Error('Group details are not loaded.');
      log.warn("CaptureGroupTable: tblGroups missing.");
      return MeetUpdatedData;
    }

    // Ensure container object
    if (typeof MeetUpdatedData !== 'object' || MeetUpdatedData === null) {
      MeetUpdatedData = {};
    }

    // GroupDetails as a DICTIONARY keyed by GroupID
    const previousGroups = MeetUpdatedData.GroupDetails || {};
    MeetUpdatedData.GroupDetails = {};
    // Optional: preserve table order of GroupIDs for display
    MeetUpdatedData.GroupOrder = [];

    const normalize = (v) => (typeof normalizeStr === 'function' ? normalizeStr(v) : (v ?? '').toString().trim());

    for (let i = 1; i < tblGroups.rows.length; i++) {
      const rowEl = tblGroups.rows[i];
      const rowId = rowEl.id || "";                  // e.g., "tblgroupRow7"
      const rowindex = rowId.replace("tblgroupRow", "");

      // Try to read an explicit GroupID cell; fallback to rowId or a generated ID
      const GroupIdEl = getEl("GrpIDcell" + rowindex); // <-- adjust if your ID field has a different name
      let GroupID = normalize(GroupIdEl?.value);
      if (!GroupID) {
        // Fallback: use the row id or a generated deterministic ID
        GroupID = rowId || ("GRP_" + rowindex);
      }

      // const GrpIDcell =  getEl("GrpIDcell" + rowindex); 
      const GroupNameEl = getEl("GrpNamecell" + rowindex);
      const FromDateEl  = getEl("GrpFromcellvar" + rowindex);
      const ToDateEl    = getEl("GrpTocellvar" + rowindex);

      // const GroupID = = normalize(GrpIDcell?.value);
      const GroupName = normalize(GroupNameEl?.value);
      const FromDate  = normalize(FromDateEl?.value);
      const ToDate    = normalize(ToDateEl?.value);

      if (GroupID && GroupName && FromDate && ToDate) {
        if (strict && Object.prototype.hasOwnProperty.call(MeetUpdatedData.GroupDetails, GroupID)) {
          throw new Error(`Duplicate group ID: ${GroupID}`);
        }
        // Warn if overwriting an existing key
        if (MeetUpdatedData.GroupDetails[GroupName]) {
          log.warn("CaptureGroupTable: Duplicate GroupID; overwriting existing entry.", { GroupID });
          // Remove previous from order to avoid duplicates, then push current
          MeetUpdatedData.GroupOrder = MeetUpdatedData.GroupOrder.filter(id => id !== GroupID);
        }

        // Keep JSON structure the same inside each group
        MeetUpdatedData.GroupDetails[GroupID] = {
          ...(previousGroups[GroupID] || {}),
          'GroupName': GroupName,
          'FromDate': FromDate,
          'ToDate': ToDate
        };

        MeetUpdatedData.GroupOrder.push(GroupID);
      } else {
        if (strict) throw new Error(`Group row ${rowindex} is incomplete.`);
        log.debug("CaptureGroupTable: Incomplete group row; skipped.", { rowindex, GroupID, GroupName, FromDate, ToDate });
      }
    }

    const groupsCount = Object.keys(MeetUpdatedData.GroupDetails).length;
    log.info("CaptureGroupTable: captured (GroupDetails as dictionary keyed by GroupID).", {
      groupsCount,
      orderCount: MeetUpdatedData.GroupOrder.length
    });

    return MeetUpdatedData;
  } catch (err) {
    if (strict) throw err;
    log.error("CaptureGroupTable: fatal error.", err);
    return MeetUpdatedData;
  }
}

function captureSingleHeat(index, target, originalEvents) {
  // The publish handler still calls captureSingleHeat(index) against the global meet.
  if (!target && typeof MeetUpdatedData !== 'undefined') target = MeetUpdatedData;
  if (!target || typeof target !== 'object') return target;
  if (!target.EventDetails || typeof target.EventDetails !== 'object') target.EventDetails = {};
  const sourceEvents = originalEvents || target.EventDetails;
  const normalize = (value) => typeof normalizeStr === 'function' ? normalizeStr(value) : String(value ?? '').trim();
  const safeInt = (value, fallback = 0) => {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const heatID = normalize(getEl('HeatNamecell' + index)?.value);
  if (!heatID) return target;
  const lastUnderscore = heatID.lastIndexOf('_');
  const derivedEventID = lastUnderscore > 0 ? heatID.slice(0, lastUnderscore) : heatID;

  // Prefer the actual parent in the source over guessing from the heat ID.
  const heatRow = getEl('tblHeatDetailsRow' + index);
  const recordedParent = heatRow?.dataset?.sourceEventKey;
  const parentMatches = Object.entries(sourceEvents).filter(([key, event]) => key === derivedEventID || event?.eventID === derivedEventID);
  let sourceEventKey = recordedParent && sourceEvents[recordedParent] ? recordedParent : parentMatches.length === 1 ? parentMatches[0][0] : derivedEventID;
  let sourceHeat;
  for (const [key, event] of Object.entries(sourceEvents)) {
    const entry = Object.entries(event?.HeatList || {}).find(([heatKey, heat]) =>
      heatKey === heatID || heat?.HeatID === heatID);
    if (entry) {
      sourceEventKey = key;
      sourceHeat = entry[1];
      break;
    }
  }
  const sourceEvent = sourceEvents[sourceEventKey] || {};
  if (!target.EventDetails[sourceEventKey]) {
    target.EventDetails[sourceEventKey] = { ...sourceEvent, eventID: sourceEvent.eventID ?? derivedEventID, eventName: sourceEvent.eventName ?? '', eventStatus: sourceEvent.eventStatus ?? 0, HeatList: {} };
  }
  const event = target.EventDetails[sourceEventKey];
  if (!event.HeatList || typeof event.HeatList !== 'object') event.HeatList = {};
  const titleRow = Array.from(getEl('tblHeatDetails')?.rows || []).find(row => row.dataset?.searchFor === heatRow?.id);
  const eventStatus = Array.from(titleRow?.querySelectorAll('select') || []).find(select => select.id === heatID + 'SelectEventStatus');
  const selectDisplay = (element, value) => {
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed >= 0 && parsed < element.options.length ? String(parsed) : '0';
  };
  if (eventStatus && !eventStatus.disabled && eventStatus.value !== selectDisplay(eventStatus, sourceEvent.eventStatus)) {
    event.eventStatus = safeInt(eventStatus.value, 0);
  }
  sourceHeat = sourceHeat || event.HeatList[heatID] || {};
  const oldBoards = Object.entries(sourceHeat.BoardList || {});
  const usedBoards = new Set();
  const boardsAreDictionary = sourceHeat.BoardList && !Array.isArray(sourceHeat.BoardList) && typeof sourceHeat.BoardList === 'object';
  const boards = boardsAreDictionary ? {} : [];
  const table = getEl('tblSwlist' + index);

  // Reproduce the renderer's initial display so formatting or missing columns do
  // not replace an original value merely because the editor was opened.
  const initialDisplay = (value, primary) => {
    if (primary && (!Number.isFinite(swimTimeToSeconds(value)) || swimTimeToSeconds(value) === 0)) return '';
    if (!primary && value === '00:00.000') return '';
    const display = ConvertTime(value ?? '00:00.000');
    return display === '00:00.000' || display === 'NaN:000NaN' ? '' : String(display ?? '');
  };
  const captureTiming = (board, input, key, initialValue, primary) => {
    const hasOriginal = Object.prototype.hasOwnProperty.call(board, key);
    if (!input) return { present: hasOriginal, value: board[key] };
    const text = normalize(input.value);
    const baseline = initialDisplay(initialValue, primary);
    if (text === baseline) {
      return { present: hasOriginal, value: board[key] };
    }
    let seconds = 0;
    if (text && text !== '0') {
      if (!/^\d+:[0-5]?\d(?:\.\d+)?$/.test(text)) {
        log.warn('Invalid timing; preserving the stored value.', { text, key });
        return { present: hasOriginal, value: board[key] };
      }
      try { seconds = Number(convertToSeconds(text, 6)); } catch (err) { log.warn('Invalid timing.', { text }, err); }
      if (!Number.isFinite(seconds)) seconds = 0;
    }
    return { present: true, value: primary ? formatSwimTime(seconds, 6) : seconds };
  };

  if (table) {
    for (const row of Array.from(table.rows)) {
      if (!/^tblSwlistRow_/.test(row.id || '')) continue;
      const cells = row.cells;
      const input = (cell) => cells[cell]?.querySelector('input, select, textarea');
      const boardIDText = normalize(input(1)?.value);
      const swimmerID = normalize(input(2)?.value);
      const swimmerName = normalize(input(3)?.value);
      if (!boardIDText && !swimmerID && !swimmerName) continue;
      const boardID = safeInt(boardIDText, 0);
      const oldEntry = oldBoards.find(([key, board]) => !usedBoards.has(key) && String(board?.BoardID ?? key) === String(boardID));
      if (oldEntry) usedBoards.add(oldEntry[0]);
      const oldBoard = oldEntry?.[1] || {};
      const statusInput = input(5);
      const oldClub = normalize(oldBoard.ClubName);
      const rosterClub = normalize(target.SwimmerDetails?.[normalize(oldBoard.SwimerName)]?.Club);
      const displayedClub = rosterClub || oldClub || 'Not found';
      const club = normalize(input(4)?.value);
      const board = {
        ...oldBoard,
        BoardID: oldEntry && String(oldBoard.BoardID ?? oldEntry[0]) === boardIDText ? (oldBoard.BoardID ?? boardID) : boardID,
        BoardStatus: oldBoard.BoardStatus ?? 0,
        SwimStatus: oldEntry && statusInput && statusInput.value === selectDisplay(statusInput, oldBoard.SwimStatus)
          ? oldBoard.SwimStatus : safeInt(statusInput?.value, 0),
        ClubName: oldEntry && club === displayedClub ? oldBoard.ClubName : club,
        SwimerID: oldEntry && swimmerID === String(oldBoard.SwimerID ?? '').trim() ? oldBoard.SwimerID : swimmerID,
        SwimerName: swimmerName
      };
      if (board.DummyRelayPlaceholder && swimmerName !== String(oldBoard.SwimerName ?? '').trim()) delete board.DummyRelayPlaceholder;
      const backupValue = oldBoard.SwimTimings_Backup ?? oldBoard.SwimTimings_Bak;
      const fields = [
        ['SwimTimings', input(6), oldBoard.SwimTimings, true],
        ['SwimTimings_Bak', input(7), backupValue, false],
        ['SwimTimings_Manual', input(8), oldBoard.SwimTimings_Manual, false],
        ['SwimTimings_FCCAM', input(9), oldBoard.SwimTimings_FCCAM, false]
      ];
      for (const [key, element, displayedValue, primary] of fields) {
        const result = captureTiming(oldBoard, element, key, displayedValue, primary);
        if (result.present) board[key] = result.value;
      }
      // Keep the alternate backup spelling in sync when it already exists.
      if (Object.prototype.hasOwnProperty.call(oldBoard, 'SwimTimings_Backup') && board.SwimTimings_Bak !== oldBoard.SwimTimings_Bak) {
        board.SwimTimings_Backup = board.SwimTimings_Bak;
      }
      if (boardsAreDictionary) {
        let key = oldEntry?.[0] ?? String(boardID);
        if (Object.prototype.hasOwnProperty.call(boards, key)) {
          let suffix = 1;
          while (Object.prototype.hasOwnProperty.call(boards, key + '_' + suffix)) suffix++;
          key += '_' + suffix;
        }
        boards[key] = board;
      } else {
        boards.push(board);
      }
    }
  }
  const heat = { ...sourceHeat, BoardList: table ? boards : (sourceHeat.BoardList ?? []), HeatID: heatID };
  for (const [suffix, key, numeric] of [
    ['StartTimeInput', 'HeatStartTime', false],
    ['EndTimeInput', 'HeatEndTime', false],
    ['SelectHeatStatus', 'HeatStatus', true],
    ['HeatNotes', 'HeatNotes', false]
  ]) {
    const element = getEl(heatID + suffix);
    if (!element) continue;
    let display = String(sourceHeat[key] ?? '');
    if (numeric) {
      display = selectDisplay(element, sourceHeat[key]);
    } else if (element.type === 'time') {
      const probe = document.createElement('input');
      probe.type = 'time';
      probe.value = display;
      display = probe.value;
    }
    if (element.value !== display || !Object.prototype.hasOwnProperty.call(sourceHeat, key)) {
      heat[key] = numeric ? safeInt(element.value, 0) : element.value;
    }
  }
  event.HeatList[heatID] = heat;
  return target;
}

function CaptureHeatDetailsTable(MeetUpdatedData, strict = false) {
  try {
    const table = getEl('tblHeatDetails', { required: true, desc: 'Heat details table' });
    if (!table) {
      if (strict) throw new Error('Heat details are not loaded.');
      return MeetUpdatedData;
    }
    if (!MeetUpdatedData || typeof MeetUpdatedData !== 'object') MeetUpdatedData = {};
    const originalEvents = MeetUpdatedData.EventDetails || {};
    const capturedEvents = {};
    // Keep event metadata, including events that never had heats. Rebuild each
    // HeatList solely from surviving displayed rows so deleted heats stay deleted.
    for (const [key, event] of Object.entries(originalEvents)) {
      if (event && typeof event === 'object') capturedEvents[key] = { ...event, HeatList: {} };
    }
    MeetUpdatedData.EventDetails = capturedEvents;
    const heatIDs = new Set();
    for (const row of Array.from(table.rows)) {
      const match = /^tblHeatDetailsRow(\d+)$/.exec(row.id || '');
      if (match) {
        const heatID = String(getEl('HeatNamecell' + match[1])?.value || '').trim();
        if (strict && (!heatID || heatIDs.has(heatID))) throw new Error(heatID ? `Duplicate heat ID: ${heatID}` : 'A heat row has no ID.');
        if (strict && !getEl('tblSwlist' + match[1])) throw new Error(`Missing lanes for heat ${heatID}.`);
        heatIDs.add(heatID);
        captureSingleHeat(match[1], MeetUpdatedData, originalEvents);
      }
    }
    return MeetUpdatedData;
  } catch (err) {
    if (strict) throw err;
    log.error('CaptureHeatDetailsTable: fatal error.', err);
    return MeetUpdatedData;
  }
}