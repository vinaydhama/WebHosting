let DQMsg = ["", "AB", "DQ", "DNC", "ES"];
let HeatStatus = ["To be Started", "in Progress", "On Hold", "Completed","Ready to Publish"];
let ReporTitles = ["Heat List", "Heat Results", "IC Clubwise", "Club Wise Entry", "Club Wise Result", "IC Group wise", "Event Results", "Heat Execution Progress"]

let GroupInfoDict = {};

function buildTable({ containerId, columns, rows, TableID, TableTitle }) {
  const container = document.getElementById(containerId);

  const table = document.createElement('table');
  table.classList.add("report-table");
  container.appendChild(table);
  table.id = TableID;
  const thead = document.createElement('thead');
  let headRow = document.createElement('tr');
  TitleCell = headRow.insertCell()
  TitleCell.innerHTML = `<h4><b>${TableTitle}</b></h4>`;
  // TitleCell.style.height = "20px"

  TitleCell.colSpan = columns.length;
  TitleCell.style.border = "none"; // Removes the border
  // TitleCell.style.backgroundColor = "rgb(160, 160, 160)";

  thead.appendChild(headRow);

  table.appendChild(thead);

  headRow = document.createElement('tr');
  columns.forEach(col => { const th = document.createElement('th'); th.innerHTML = col; headRow.appendChild(th); });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  rows.forEach(r => { const tr = document.createElement('tr'); r.forEach(cell => { const td = document.createElement('td'); td.innerHTML = cell; tr.appendChild(td); }); tbody.appendChild(tr); });
  table.appendChild(tbody);

}



function CountNoOfEvents(s) {
  return (s.match(/;/g) || []).length;
}


function calculateAge(birthDate, asOfDate = new Date()) {
  let age = 0;
  try {
    const today = new Date(asOfDate);
    const dob = new Date(birthDate);

    if (!Number.isFinite(today.getTime()) || !Number.isFinite(dob.getTime())) return 0;
    age = today.getFullYear() - dob.getFullYear();

    // Meet age groups are based on the current month; ignore the day of month.
    const hasNotReachedBirthMonth = today.getMonth() < dob.getMonth();

    if (hasNotReachedBirthMonth) age--;

  } catch (error) {

  }
  finally {
    return age;
  }
}

// Example usage:
// console.log(calculateAge('1990-12-23')); // Output: 35 (as of Dec 23, 2025)


/**
 * Replace the text between ":" and the next ";" for each entry,
 * using values from `replacements`. If `replacements` is empty or
 * doesn't have enough items, fill missing ones with "NT".
 *
 * @param {string} input - Semicolon-separated entries: "Name : value;Name : value;..."
 * @param {Array<string|number>} replacements - New values for each entry, by index.
 * @param {object} [opts]
 * @param {boolean} [opts.keepSpacing=true] - Keep " : " spacing.
 * @returns {string}
 */
function replaceWithArrayOrNT(input, replacements, opts = { keepSpacing: true }) {
  const keepSpacing = opts.keepSpacing !== false;
  const parts = input.split(';'); // keeps trailing empty after last ';'
  const endsWithSemicolon = /\;\s*$/.test(input);

  const out = parts.map((segment, i) => {
    if (!segment.trim()) return ''; // skip the trailing empty segment
    const colonIdx = segment.indexOf(':');
    if (colonIdx === -1) return segment.trim(); // no colon → return as-is

    const namePart = segment.slice(0, colonIdx).trim();
    const replacement = (Array.isArray(replacements) && i < replacements.length && replacements[i] != null && replacements[i] !== '')
      ? String(replacements[i])
      : 'NT';

    const glue = keepSpacing ? ' : ' : ':';
    return `${namePart}${glue}${replacement}`;
  }).filter(Boolean);

  return out.join(';') + (endsWithSemicolon ? ';' : '');
}



// const raw = "50 Free Style G04 Boys : 00:37.970;50 Butterfly G04 Boys : 00:43.840;50 Breaststroke G04 Boys : 00:48.810;";

// // 1) Empty array → all become "NT"
// console.log(replaceWithArrayOrNT(raw, []));
// // "50 Free Style G04 Boys : NT;50 Butterfly G04 Boys : NT;50 Breaststroke G04 Boys : NT;"

// // 2) Half-filled array → rest become "NT"
// console.log(replaceWithArrayOrNT(raw, ['37.97s']));
// // "50 Free Style G04 Boys : 37.97s;50 Butterfly G04 Boys : NT;50 Breaststroke G04 Boys : NT;"

// // 3) Fully filled
// console.log(replaceWithArrayOrNT(raw, ['37.97s','43.84s','48.81s']));
// // "50 Free Style G04 Boys : 37.97s;50 Butterfly G04 Boys : 43.84s;50 Breaststroke G04 Boys : 48.81s;"



function makeFourUnderscores(str) {
  let count = (str.match(/_/g) || []).length;

  while (count < 4) {
    str += "_"; // Append underscore
    count++;
  }

  return str;
}

// function splitBeforeLastUnderscore(id) {
//   if (typeof id !== 'string') return { ok: false, prefix: null, lastIndex: -1 };
//   const lastIdx = id.lastIndexOf('_');
//   if (lastIdx <= 0) {
//     return { ok: false, prefix: null, lastIndex: lastIdx ,afterlastunderscore };
//   }
//   return { ok: true, prefix: id.slice(0, lastIdx), lastIndex: lastIdx };
// }



/**
 * Split a string at the last underscore and return both parts.
 * - ok: true if a valid split point exists
 * - prefix: text before the last underscore
 * - suffix: text after the last underscore
 * - lastIndex: index of the last underscore (or -1 when not found)
 */
function splitBeforeLastUnderscore(input) {
  if (typeof input !== 'string') {
    return { ok: false, prefix: null, suffix: null, lastIndex: -1 };
  }

  const lastIndex = input.lastIndexOf('_');

  // No underscore found
  if (lastIndex === -1) {
    return { ok: false, prefix: null, suffix: null, lastIndex };
  }

  // If you want to treat leading "_" as invalid, change the line below to: if (lastIndex <= 0) { ... }
  const prefix = input.slice(0, lastIndex);      // may be "" when "_" is first char
  const suffix = input.slice(lastIndex + 1);     // may be "" when "_" is last char

  return { ok: true, prefix, suffix, lastIndex };
}

/** Convenience: get text after the last underscore (empty string if none/at end). */
function getTextAfterLastUnderscore(input) {
  const { ok, suffix } = splitBeforeLastUnderscore(input);
  return ok ? suffix : '';
}

/** Convenience: get text before the last underscore (empty string if none/at start). */
function getTextBeforeLastUnderscore(input) {
  const { ok, prefix } = splitBeforeLastUnderscore(input);
  return ok ? prefix : '';
}

// // Examples
// console.log(splitBeforeLastUnderscore("foo_bar_baz"));
// // { ok: true, prefix: "foo_bar", suffix: "baz", lastIndex: 7 }

// console.log(getTextAfterLastUnderscore("filename_only")); // "only"
// console.log(getTextBeforeLastUnderscore("filename_only")); // "filename"

// console.log(splitBeforeLastUnderscore("noUnderscore"));
// // { ok: false, prefix: null, suffix: null, lastIndex: -1 }

// console.log(splitBeforeLastUnderscore("_leading"));
// // { ok: true, prefix: "", suffix: "leading", lastIndex: 0 }

// console.log(splitBeforeLastUnderscore("trailing_"));
// // { ok: true, prefix: "trailing", suffix: "", lastIndex: 8 }





function formatSwimmingEvent(HeatID, EventList) {
  if (typeof EejoRelayHeatTools !== 'undefined') {
    const parsed = EejoRelayHeatTools.parseEventId(HeatID);
    if (parsed.group.includes('_') && parsed.group.split('_').every(group => /^G\d+$/i.test(group))) {
      const eventId = parsed.heat ? String(HeatID).slice(0, -(parsed.heat.length + 1)) : String(HeatID);
      const events = Array.isArray(EventList) ? EventList : Object.values(EventList || {});
      const eventNumber = events.findIndex(item => (typeof item === 'string' ? item : item?.eventID ?? item?.EventID ?? item?.ID) === eventId) + 1;
      const strokes = { FS:'Free Style', BK:'Back stroke', BRS:'Breaststroke', FLY:'Butterfly', IM:'Individual Medley', IMRelay:'Individual Medley Relay', MedleyRelay:'Medley Relay', FSRelay:'Free Style Relay', KBRelay:'Kick Board Relay', KB:'Kick Board' };
      const gender = { B:'Boys', G:'Girls', M:'Mixed' }[parsed.gender.toUpperCase()] || parsed.gender;
      const group = EejoRelayHeatTools.displayGroup(parsed.group);
      return {
        fullname: [parsed.distance, strokes[parsed.stroke] || parsed.stroke, group, gender, parsed.heat ? `Heat-${parsed.heat}` : ''].filter(Boolean).join(' '),
        EventDetailsDict: { EventID:eventNumber, Distence:parsed.distance, Stroke:parsed.stroke, Group:group, Gender:parsed.gender, HeatID:parsed.heat, GroupIds:parsed.group.split('_') }
      };
    }
  }
  const strokeMap = {
    FS: "Free Style",
    BK: "Back stroke",
    BRS: "Breaststroke",
    FLY: "Butterfly",
    IM: "Individual Medley",
    IMRelay: "Individual Medley Relay",
    FSRelay: "Free Style Relay",
    KB: "Kick Board"
  };
  let displayNumber = 0


  const genderMap = {
    B: "Boys",
    G: "Girls"
  };
  HeatID = makeFourUnderscores(HeatID)
  const parts = HeatID.split("_");
  const result = [];

  const keyPrefix = normalizeStr(splitBeforeLastUnderscore(HeatID).prefix);
  displayNumber = Array.isArray(EventList)
    ? (EventList.indexOf(keyPrefix) + 1)
    : 0; // fallback to running counter if EventList not an array

  for (let i = 0; i < parts.length; i++) {
    let part = parts[i];
    if (i === 0) {
      if (part != "") {
        result.push(part + " "); // Add "M" prefix to first part
      }
    } else if (GroupInfoDict[part]) {
      result.push(part + ": (" + GroupInfoDict[part] + ")");
    }

    // New: format group tokens like G01, G1 -> Group-01
    else if (/^G(\d+)$/i.test(part)) {
      const m = part.match(/^G(\d+)$/i);
      const num = String(Number(m[1])).padStart(2, '0');
      result.push(`Group-${num}`);
    }

    else if (strokeMap[part]) {
      result.push(strokeMap[part]);
    } else if (genderMap[part]) {
      result.push(genderMap[part]);
    } else if (i === parts.length - 1 && /^\d+$/.test(part)) {
      result.push(`Heat-${part} `);
    } else {
      result.push(part);
    }
  }
  const EventDetailsDict = { 'EventID': displayNumber, 'Distence': parts[0], 'Stroke': parts[1], 'Group': parts[2], 'Gender': parts[3], 'HeatID': parts[4] }
  return { 'fullname': result.join(" "), 'EventDetailsDict': EventDetailsDict };
}



function convertToSeconds(timeStr, precision = 3) {
  if (!timeStr || typeof timeStr !== 'string') return '0';

  const digits = Number.isInteger(precision) && precision >= 0 ? precision : 3;
  const match = timeStr.trim().match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
  if (!match) return '0';

  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const fraction = match[3] || '';
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) return '0';

  // Treat digits after the decimal point as a decimal fraction (e.g. .930000 = 0.93s),
  // regardless of whether the display uses three or six fractional digits.
  const fractionalSeconds = fraction ? Number(`0.${fraction}`) : 0;
  const totalSeconds = (minutes * 60) + seconds + fractionalSeconds;
  return Number(totalSeconds.toFixed(digits)).toString();
}

function formatSwimTime(seconds, digits = 6) {
  const value = Number(seconds);
  if (!Number.isFinite(value)) return '00:00.000000';

  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const minutes = Math.floor(abs / 60);
  const remainder = abs - (minutes * 60);
  const wholeSeconds = Math.floor(remainder);
  const fractional = Math.round((remainder - wholeSeconds) * (10 ** digits));
  const fractionStr = String(fractional).padStart(digits, '0').slice(0, digits);

  return `${sign}${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${fractionStr}`;
}

function swimTimeToSeconds(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const text = String(value ?? '').trim();
  const match = text.match(/^(-?)(\d+):([0-5]?\d)(?:\.(\d+))?$/);
  if (match) {
    const sign = match[1] === '-' ? -1 : 1;
    const fractional = match[4] ? Number(`0.${match[4]}`) : 0;
    return sign * ((Number(match[2]) * 60) + Number(match[3]) + fractional);
  }
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : NaN;
}

function ConvertTime(sec) {
  const text = String(sec ?? '').trim();
  const match = text.match(/^(-?)(\d+):([0-5]?\d)(?:\.(\d+))?$/);
  if (match) {
    const fraction = (match[4] || '').padEnd(6, '0').slice(0, 6);
    return `${match[1]}${match[2].padStart(2, '0')}:${match[3].padStart(2, '0')}.${fraction}`;
  }
  return formatSwimTime(swimTimeToSeconds(sec), 6);
}
function DisplayQRCode(QRMesage) {
  const qrcode = new QRCode(document.getElementById('qrcode'), {
    text: QRMesage,
    width: 100,
    height: 100,
    colorDark: '#008',
    colorLight: '#ffe',
    correctLevel: QRCode.CorrectLevel.H
  });
}

function GetEejoHostID() {
  // REST remains on port 5002; derive only the hostname from the current page URL.
  // The old substring logic assumed an explicit port on the page URL and returned
  // an empty/malformed host when served at http://eejo-manager.local/ or http://IP/.
  return window.location.hostname;
}

function TakeResultScreenShot(docid, imageName) {
  //   const canvas = document.getElementById("myCanvas");

  html2canvas(document.getElementById(docid)).then(function (canvas) {
    canvas.se
    const dataURL = canvas.toDataURL("image/jpeg"); // Or "image/jpeg", "image/webp"

    const link = document.createElement("a");
    link.download = imageName + ".jpeg"; // Or any desired filename
    link.href = dataURL;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  })
}

function WriteLog(mesagetoWrite) {
  var fso = new ActiveXObject("Scripting.FileSystemObject");
  var a = fso.CreateTextFile("c:\\temp\\testfile.txt", true);
  a.WriteLine(mesagetoWrite);
  a.Close();
}
function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a); // Append to body to make it clickable
  a.click();
  document.body.removeChild(a); // Clean up

  URL.revokeObjectURL(url); // Release the object URL
}



function createTable(tableName, data) {
  // const data = [
  //   ["Name", "Department", "Location"],
  //   ["Vinay", "HMI", "Bangalore"],
  //   ["Shishir Saxena", "Management", "Bangalore"],
  //   ["Ashish Mangla", "Executive", "Bangalore"]
  // ];

  const table = document.createElement(tableName);

  data.forEach((rowData, rowIndex) => {
    const row = table.insertRow();
    rowData.forEach(cellData => {
      const cell = rowIndex === 0 ? document.createElement("th") : document.createElement("td");
      cell.textContent = cellData;
      row.appendChild(cell);
    });
  });

  document.getElementById("tableContainer").appendChild(table);
}


// Normalize string: trim; if not string, return empty string
function normalizeStr(s) {
  return typeof s === 'string' ? s.trim() : '';
}




// async function generatePDF() {
//   const { jsPDF } = window.jspdf;
//   const doc = new jsPDF();

//   // Example logo (Base64 PNG) � replace with your own
//   // const logo = 'data:image/png;base64,'; // truncated


//   const totalPages = 70;

//   for (let i = 1; i <= totalPages; i++) {
//     // Add logo to header
//     // doc.addImage(logo, 'PNG', 20, 10, 30, 15); // x, y, width, height

//     // Add header text
//     doc.setFontSize(12);
//     doc.text("Event Report � Company Name", 60, 20);

//     // Footer
//     doc.setFontSize(10);
//     doc.text(`Page ${i} of ${totalPages}`, 105, 285, { align: "center" });
//     doc.text("Confidential", 20, 285);

//     // Page content
//     doc.setFontSize(14);
//     doc.text(`Content for Page ${i}`, 20, 40);

//     if (i < totalPages) doc.addPage();
//   }

//   doc.save("event-report.pdf");
// }


function showhideDiv(state, id, BusyMsg = "") {
  try {
    if (BusyMsg != "") {
      var BusyMsgobj = document.getElementById("BusyMsg");
      BusyMsgobj.innerHTML = BusyMsg
    }

    var e = document.getElementById(id);
    if (e) {
      if (state == true) {
        e.style.display = 'block'
      }
      else {
        e.style.display = 'none'
      }
    }
    // e.style.display = (e.style.display == 'block') ? 'none' : 'block';
  } catch (error) {

  }
}

function ToggleDiv(id) {
  var e = document.getElementById(id);
  if (e) {
    e.style.display = (e.style.display == 'block') ? 'none' : 'block';
  }

}
function showhide(id, BusyMsg = "") {
  if (BusyMsg != "") {
    var BusyMsgobj = document.getElementById("BusyMsg");
    BusyMsgobj.innerHTML = BusyMsg
  }
  var e = document.getElementById(id);
  if (BusyMsg == "") {
    e.style.display = 'none'
  }
  else
    e.style.display = 'block'


  // e.style.display = (e.style.display == 'block') ? 'none' : 'block';
}


// For Editor Validation

function setTimeinputValidation(Timeinput, Required = true) {
  if (!Timeinput) {
    console.warn('Timeinput not found:', `${tblSwlistRowcell.id}input`);
  } else {
    // Ensure it's a text input
    if (Timeinput.tagName === 'INPUT') {
      Timeinput.type = 'text';

      // Input mode (numeric keypad on mobile)
      // Property: camelCase inputMode OR use setAttribute
      Timeinput.inputMode = 'numeric';               // preferred
      // Timeinput.setAttribute('inputmode', 'numeric'); // alternative
      Timeinput.setAttribute('aria-required', 'true');
      // Placeholder (string property works)
      Timeinput.placeholder = 'mm:ss.mmmmmm';

      // Pattern for mm:ss.mmmmmm (two digits, colon, two digits, dot, one-to-six digits)
      Timeinput.pattern = '^\\d{2}:\\d{2}\\.\\d{1,6}$'; // escape backslashes in JS strings

      // Tooltip for native validation
      Timeinput.title = 'Use mm:ss.mmmmmm (e.g., 00:12.345678)';

      // Autocomplete off
      Timeinput.setAttribute('autocomplete', 'off');

      // ARIA: must use setAttribute
      Timeinput.setAttribute('aria-describedby', 'help');
      Timeinput.required = Required;

      Timeinput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault(); // Avoid submitting forms on Enter
          Timeinput.value = normalizeValue(Timeinput.value);
          setValidity(Timeinput);
        }
      });

      // Format on blur
      Timeinput.addEventListener('blur', () => {
        Timeinput.value = normalizeValue(Timeinput.value);
        setValidity(Timeinput);
      });

      // Validate while typing/pasting so invalid timing values receive native :invalid styling.
      Timeinput.addEventListener('input', () => {
        setValidity(Timeinput);
      });
    }
  }

}



//Time Entry Validator

// Core format: mm:ss.mmmmmm (string-level validation only)
const VALID_PATTERN = /^\d{2}:\d{2}\.\d{1,6}$/;

// Helpers to clamp ranges
function clampSeconds(ss) {
  if (isNaN(ss)) return 0;
  return Math.min(59, Math.max(0, ss));
}
function clampMillis(ms) {
  if (isNaN(ms)) return 0;
  return Math.min(999999, Math.max(0, ms));
}
function clampMinutes(mm) {
  // If you want to enforce a maximum minutes, adjust here.
  if (isNaN(mm)) return 0;
  return Math.max(0, mm);
}

function normalizeValue(raw) {
  if (!raw) return '';
  const value = raw.trim();

  // Already valid, but we still enforce ranges
  if (VALID_PATTERN.test(value)) {
    const [mm, ssMs] = value.split(':');
    const [ss, ms] = ssMs.split('.');
    const mmN = clampMinutes(parseInt(mm, 10));
    const ssN = clampSeconds(parseInt(ss, 10));
    const msN = clampMillis(parseInt(ms, 10));
    return `${String(mmN).padStart(2, '0')}:${String(ssN).padStart(2, '0')}.${String(msN).padStart(6, '0')}`;
  }

  // 1) seconds.millis (e.g., "12.345", "5.3", "75.999123")
  //    NOTE: We keep the "carry into minutes" behavior here.
  const secMs = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value);
  if (secMs) {
    let secs = parseInt(secMs[1], 10);
    let ms = clampMillis(parseInt((secMs[2] || '0').padEnd(6, '0').slice(0, 6), 10));

    const mm = clampMinutes(Math.floor(secs / 60));
    const ss = clampSeconds(secs % 60);

    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(6, '0')}`;
  }

  // 2) m:s.ms (e.g., "1:2.3", "03:5.12", "01:20.300123")
  const msMixed = /^(\d{1,2}):(\d{1,2})\.(\d{1,6})$/.exec(value);
  if (msMixed) {
    const mm = clampMinutes(parseInt(msMixed[1], 10));
    const ss = clampSeconds(parseInt(msMixed[2], 10));
    const ms = clampMillis(parseInt(msMixed[3].padEnd(6, '0').slice(0, 6), 10));
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(6, '0')}`;
  }

  // 3) m.s.ms (e.g., "1.2.3", "01:20.300")
  const msMixed1 = /^(\d{1,2})\.(\d{1,2})\.(\d{1,6})$/.exec(value);
  if (msMixed1) {
    const mm = clampMinutes(parseInt(msMixed1[1], 10));
    const ss = clampSeconds(parseInt(msMixed1[2], 10));
    const ms = clampMillis(parseInt(msMixed1[3].padEnd(6, '0').slice(0, 6), 10));
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(6, '0')}`;
  }

  // 2a) m:s (no milliseconds) -> pad and add .000000 (e.g., "1:2" -> "01:02.000000")
  const msMissing = /^(\d{1,2}):(\d{1,2})$/.exec(value);
  if (msMissing) {
    const mm = clampMinutes(parseInt(msMissing[1], 10));
    const ss = clampSeconds(parseInt(msMissing[2], 10));
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.000000`;
  }

  // 4) digits only (length 5–13): assume mm ss mmmmss -> "0123456" => 01:23.456000
  if (/^\d{5,13}$/.test(value)) {
    const d = value.padStart(13, '0');
    const mm = clampMinutes(parseInt(d.slice(0, -7), 10));
    const ss = clampSeconds(parseInt(d.slice(-7, -5), 10));
    const ms = clampMillis(parseInt(d.slice(-5), 10));
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(6, '0')}`;
  }

  // Can't parse: return original so validation can show error
  return value;
}

//      // String-level + range-level validity
function setValidity(el) {
  const v = el.value.trim();
  if (v === '') {
    el.setCustomValidity('');
    return;
  }
  if (!VALID_PATTERN.test(v)) {
    el.setCustomValidity('Use mm:ss.mmmmmm (e.g., 00:12.345678)');
    return;
  }
  // Range check: mm>=0, 0<=ss<=59, 0<=ms<=999999
  const [mmStr, ssMsStr] = v.split(':');
  const [ssStr, msStr] = ssMsStr.split('.');
  const mm = parseInt(mmStr, 10);
  const ss = parseInt(ssStr, 10);
  const ms = parseInt(msStr, 10);

  if (isNaN(mm) || isNaN(ss) || isNaN(ms)) {
    el.setCustomValidity('Use mm:ss.mmmmmm (e.g., 00:12.345678)');
    return;
  }
  if (mm < 0) {
    el.setCustomValidity('Minutes cannot be negative.');
    return;
  }
  if (ss < 0 || ss > 59) {
    el.setCustomValidity('Seconds must be between 00 and 59.');
    return;
  }
  if (ms < 0 || ms > 999999) {
    el.setCustomValidity('Milliseconds must be between 000000 and 999999.');
    return;
  }
  el.setCustomValidity('');
}


// Form Navigation Related.


// Configuration: set to true to wrap from last to first row (and vice versa)
const WRAP_AROUND = false;

// Focusable elements we support
const focusablesSelector = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [contenteditable="true"]';

// Utility: is element focusable and visible
function isFocusable(el) {
  if (!el) return false;
  const disabled = el.disabled || el.getAttribute('disabled') !== null;
  // offsetParent === null covers display:none and visibility hidden ancestors
  const hidden = el.hidden || el.offsetParent === null;
  const tabOk = el.tabIndex !== -1;
  return !disabled && !hidden && tabOk;
}

// Get the current cell and its column index
function getCellAndColIndex(el) {
  const cell = el.closest('td, th');
  if (!cell) return { cell: null, colIndex: -1 };
  const row = cell.parentElement;
  // Some rows may have non-cell children; filter by tagName
  const cells = Array.from(row.children).filter(c => c.tagName === 'TD' || c.tagName === 'TH');
  const colIndex = cells.indexOf(cell);
  return { cell, colIndex };
}

// Find a focusable target within the given row and column index
function findFocusableInRow(row, colIndex, fieldIndex = 0) {
  const cells = Array.from(row.children).filter(c => c.tagName === 'TD' || c.tagName === 'TH');
  const targetCell = cells[colIndex];
  if (!targetCell) return null;

  // Prefer the first focusable element in that cell
  const candidate = targetCell.querySelectorAll(focusablesSelector)[fieldIndex];
  return isFocusable(candidate) ? candidate : null;
}

// Find body rows (ignore thead/tfoot)
function getBodyRows(table) {
  // Use all TBODY sections (supports multiple TBODYs)
  const bodies = table.tBodies.length ? Array.from(table.tBodies) : [table.querySelector('tbody')].filter(Boolean);
  return bodies.flatMap(tb => Array.from(tb.rows));
}


function SetTableNavigation(table) {
  if (!table || table.dataset.navigationReady === 'true') return;
  table.dataset.navigationReady = 'true';
  if (table.id === 'tblHeatDetails') {
    table.addEventListener('keydown', event => {
      if (!event.ctrlKey || event.metaKey || event.altKey || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const current = event.target.closest('input,select,textarea');
      const row = current?.closest('tr.heat-swimmer-row');
      const heat = row?.closest('table.heat-swimmer-table');
      if (!current || !row || !heat) return;
      const rows = Array.from(heat.querySelectorAll('tbody tr.heat-swimmer-row'));
      const rowIndex = rows.indexOf(row);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      let target = null;
      if (event.shiftKey) {
        const heats = Array.from(table.querySelectorAll('table.heat-swimmer-table'));
        const heatIndex = heats.indexOf(heat);
        for (let i = heatIndex + step; i >= 0 && i < heats.length; i += step) {
          target = heats[i].querySelector('input.heat-time-input, input[id*="SwimTime"], input[type="text"]');
          if (target) break;
        }
      } else {
        const column = Array.from(row.cells).indexOf(current.closest('td'));
        for (let i = rowIndex + step; i >= 0 && i < rows.length; i += step) {
          const cell = rows[i].cells[column];
          target = cell?.querySelector(focusablesSelector);
          if (target) break;
        }
      }
      if (target) { event.preventDefault(); event.stopPropagation(); target.focus(); target.select?.(); }
    }, { capture: true });
  }
  // Swimmer controls, including nested registration tables, retain native editing keys.
  // Alt+arrows move between visible cells of the outer swimmer grid.
  if (table.id === 'tblSwDetails') {
    table.addEventListener('keydown', e => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const current = e.target;
      const row = current.closest('tr[id^="tblSwimmersRow"]');
      const cell = current.closest('td');
      if (!row || row.closest('table') !== table || !cell) return;
      const outerCell = cell.parentElement === row ? cell : current.closest('table')?.closest('td');
      if (!outerCell || outerCell.parentElement !== row) return;
      const rows = Array.from(table.rows).filter(item => item.id.startsWith('tblSwimmersRow') && item.getClientRects().length);
      const rowIndex = rows.indexOf(row);
      const column = Array.from(row.cells).indexOf(outerCell);
      const controls = element => Array.from(element.querySelectorAll(focusablesSelector))
        .filter(control => control.closest('tr[id^="tblSwimmersRow"]') === element.closest('tr[id^="tblSwimmersRow"]') && isFocusable(control));
      const field = Math.max(0, controls(outerCell).indexOf(current));
      let target = null;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        for (let i = rowIndex + step; i >= 0 && i < rows.length; i += step) {
          const candidates = rows[i].cells[column] ? controls(rows[i].cells[column]) : [];
          target = candidates[field] || candidates[0];
          if (target) break;
        }
      } else {
        const step = e.key === 'ArrowRight' ? 1 : -1;
        for (let i = column + step; i >= 0 && i < row.cells.length; i += step) {
          target = controls(row.cells[i])[0];
          if (target) break;
        }
      }
      if (target) { e.preventDefault(); e.stopPropagation(); target.focus(); }
    }, { capture: true });
    return;
  }
  if (table.closest('#tblSwDetails')) return;
  // Keydown handler: move focus in same column
  table.addEventListener('keydown', function (e) {
    const current = document.activeElement;
    if (!current || !table.contains(current)) return;

    const isDown = e.key === 'ArrowDown';
    const isUp = e.key === 'ArrowUp';
    const isHome = e.key === 'Home';
    const isEnd = e.key === 'End';

    // Only handle our keys
    if (!isDown && !isUp && !isHome && !isEnd) return;

    // Stop the page from scrolling on Arrow Up/Down
    e.preventDefault();

    const { cell, colIndex } = getCellAndColIndex(current);
    if (colIndex < 0) return;
    const fieldIndex = Math.max(0, Array.from(cell.querySelectorAll(focusablesSelector)).indexOf(current));

    const rowEl = current.closest('tr');
    const bodyRows = getBodyRows(table);
    const rowIndex = bodyRows.indexOf(rowEl);
    if (rowIndex === -1) return;

    let targetIndex = rowIndex;

    if (isHome) {
      targetIndex = 0;
    } else if (isEnd) {
      targetIndex = bodyRows.length - 1;
    } else if (isDown) {
      targetIndex = rowIndex + 1;
    } else if (isUp) {
      targetIndex = rowIndex - 1;
    }

    // Handle wrap-around if enabled
    if (WRAP_AROUND) {
      if (targetIndex < 0) targetIndex = bodyRows.length - 1;
      if (targetIndex >= bodyRows.length) targetIndex = 0;
    }

    // Move stepwise until we find a focusable target in same column
    while (targetIndex >= 0 && targetIndex < bodyRows.length) {
      const target = findFocusableInRow(bodyRows[targetIndex], colIndex, fieldIndex);
      if (target) {
        target.focus();
        return;
      }
      // If the cell in that row is not focusable, keep going
      if (isDown || isHome) targetIndex++;
      else if (isUp || isEnd) targetIndex--;
    }
    // If we get here, no target found; do nothing.
  }, { capture: true });

  // Optional: make entire cell clickable to focus the first field inside
  table.addEventListener('click', (e) => {
    if (e.target.closest(focusablesSelector + ', button, a')) return;
    const cell = e.target.closest('td, th');
    if (!cell || !table.contains(cell)) return;
    const el = cell.querySelector(focusablesSelector);
    if (isFocusable(el)) {
      el.focus();
    }
  });
}


  function showToast(message, { type = 'info', duration = 3200, persistent = false } = {}) {
    const el = document.getElementById('app-toast');
    if (!el) return;
    clearTimeout(el.__timer);
    el.classList.remove('success', 'error', 'loading', 'show');

    // Keep message text separate from markup, including for loading messages.
    el.textContent = '';
    if (type === 'loading') {
      const row = document.createElement('span');
      row.className = 'row';
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      spinner.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.textContent = message;
      row.append(spinner, text);
      el.appendChild(row);
      el.classList.add('loading');
    } else {
      el.textContent = message;
      if (type === 'success') el.classList.add('success');
      else if (type === 'error') el.classList.add('error');
    }
    if (type === 'error' && persistent) {
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'toast-dismiss';
      dismiss.textContent = '×';
      dismiss.setAttribute('aria-label', 'Dismiss error message');
      dismiss.addEventListener('click', hideToast);
      el.appendChild(dismiss);
    }
    el.classList.add('show');

    // Pages may opt in to an expiry for persistent errors; loading stays visible.
    const errorDuration = Number(el.dataset.errorDuration);
    if (!persistent || (type === 'error' && errorDuration > 0)) {
      el.__timer = setTimeout(hideToast, persistent ? errorDuration : duration);
    }
  }

  function hideToast() {
    const el = document.getElementById('app-toast');
    if (!el) return;
    el.classList.remove('show', 'success', 'error', 'loading');
    clearTimeout(el.__timer);
  }

// Helper: normalize various inputs to "HH:MM"
function normalizeTime(value) {
  if (value == null) return '';
  const s = String(value).trim();

  // Accept numeric timestamp YYYYMMDDHHMMSS (14 digits) -> HH:MM
  const tsMatch = /^\d{14}$/.exec(s);
  if (tsMatch) {
    const hh = s.substr(8, 2);
    const mm = s.substr(10, 2);
    return `${hh}:${mm}`;
  }

  // Accept "HH:MM" or "HH:MM:SS" -> keep HH:MM
  const iso = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (iso) return `${iso[1]}:${iso[2]}`;

  // Optional: convert "h:mm AM/PM" ? 24h
  const ampm = s.match(/^(\d{1,2}):(\d{2})\s*([APap][Mm])$/);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const mm = ampm[2];
    const mer = ampm[3].toUpperCase();
    if (mer === 'PM' && h !== 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${mm}`;
  }

  return ''; // Unknown format ? leave blank
}


    async function ExecuteRestLocalCommands(
        baseUrl,
        busyKey = "ExecuteRestLocalCommands",
        pathOrCmd,
        {
          method = 'GET',
          query = undefined,
          body = undefined,
          timeoutMs = 15000,
          expectJson = true,
          headers = {},
          silentStatuses = []
        } = {},

      ) {

        const abortController = new AbortController();
        const { signal } = abortController;

        // Show busy UI + toast
        showhide("BusyIndicatorpop", busyKey);
        showToast(busyKey + " in progress…", { type: 'loading', persistent: true });

        // Build URL safely
        let urlToSend;
        try {
          const tail = (pathOrCmd || "").replace(/^\/+/, "");
          urlToSend = String(baseUrl || "");
          if (tail) {
            const u = new URL(urlToSend, window.location.origin);
            u.pathname = `${u.pathname.replace(/\/+$/, "")}/${tail}`;
            urlToSend = u.toString();
          }

          if (method === 'GET' && query && typeof query === 'object') {
            const u = new URL(urlToSend, window.location.origin);
            Object.entries(query).forEach(([k, v]) => {
              if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
            });
            urlToSend = u.toString();
          }
        } catch {
          urlToSend = String(baseUrl || "") + String(pathOrCmd || "");
        }

        // Timeout guard
        const timeoutId = setTimeout(() => {
          abortController.abort(new Error("Request timed out"));
        }, timeoutMs);

        try {
          const fetchOptions = {
            method,
            signal,
            headers: {
              ...(method === 'PUT' && typeof body === 'object' ? { 'Content-Type': 'application/json' } : {}),
              ...headers
            }
          };
          if (method === 'PUT') {
            fetchOptions.body = typeof body === 'string' ? body : JSON.stringify(body ?? {});
          }

          const response = await fetch(urlToSend, fetchOptions);

          if (!response.ok) {
            if (silentStatuses.includes(response.status)) {
              hideToast();
              return { ok: false, error: `HTTP ${response.status}`, status: response.status, url: urlToSend };
            }
            const text = await response.text().catch(() => "");
            const errMsg = `HTTP ${response.status} ${response.statusText}${text ? " — " + text : ""}`;
            hideToast();
            showToast(errMsg, { type: 'error' });
            return { ok: false, error: errMsg, status: response.status, url: urlToSend };
          }

          let localCopy;
          if (method === 'PUT' && typeof mirrorFirebaseUpload === 'function' &&
              typeof FirebaseURLToWrite !== 'undefined' && urlToSend.startsWith(FirebaseURLToWrite)) {
            localCopy = await mirrorFirebaseUpload(urlToSend);
          }
          const data = expectJson ? await response.json() : await response.text();

          hideToast();
          if (localCopy && !localCopy.ok) {
            showToast('Cloud saved, but local copy failed: ' + localCopy.error, { type: 'error', persistent: true });
          } else {
            showToast(method === 'PUT' ? "Update sent successfully." : busyKey + " is Complete.", { type: 'success' });
          }

          return { ok: true, data, status: response.status, url: urlToSend, localCopy };
        } catch (error) {
          const errText = (error && error.message) ? error.message : String(error);
          const isTimeout = /timed out/i.test(errText) || (error?.name === 'AbortError');

          hideToast();
          showToast(isTimeout ? "Request timed out." : `Request failed: ${errText}`, { type: 'error' });

          return { ok: false, error: errText, url: urlToSend };
        } finally {
          clearTimeout(timeoutId);
          showhide("BusyIndicatorpop");
        }
      }

