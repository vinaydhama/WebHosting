(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoFreshHeatTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function seedTime(value) {
    const text = String(value ?? '').trim();
    if (!text) return Infinity;
    const match = /^(\d+):([0-5]?\d)(?:\.(\d+))?$/.exec(text);
    const numeric = match ? Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number('0.' + match[3]) : 0)
      : /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
    return Number.isFinite(numeric) && numeric > 0 ? numeric : Infinity;
  }

  function planFreshHeats(eventIds, entries, boardCount, boardStart, eventRows = []) {
    const errors = [];
    const parsedBoardCount = typeof boardCount === 'string' && /^\d+$/.test(boardCount) ? Number(boardCount) : boardCount;
    const parsedBoardStart = typeof boardStart === 'string' && /^\d+$/.test(boardStart) ? Number(boardStart) : boardStart;
    if (!Number.isInteger(parsedBoardCount) || parsedBoardCount < 1 || parsedBoardCount > 100) errors.push(`Board count must be a whole number between 1 and 100 (received "${boardCount}").`);
    if (!Number.isInteger(parsedBoardStart) || parsedBoardStart < 0 || parsedBoardStart > 1000) errors.push(`Starting board number must be a whole number between 0 and 1000 (received "${boardStart}").`);
    const events = new Set(eventIds);
    if (events.size !== eventIds.length) {
      const positions = new Map();
      eventIds.forEach((id, index) => {
        const rows = positions.get(id) || [];
        rows.push(eventRows[index] ?? index + 1);
        positions.set(id, rows);
      });
      const duplicates = [...positions].filter(([, rows]) => rows.length > 1);
      const details = duplicates.map(([id, rows]) => `${id} (Event rows ${rows.join(', ')})`).join('\n');
      errors.push(`Duplicate event IDs must be corrected before generating heats:\n${details}\nOpen the Event panel and remove or correct duplicate rows.`);
    }
    if (!entries.length) errors.push('No available swimmer entries were found. No heats were changed.');
    const entryGroups = new Map();
    entries.forEach((entry, index) => {
      const location = entry.swimmerRow != null ? `Swimmer row ${entry.swimmerRow}` : `Swimmer entry ${index + 1}`;
      const slot = entry.eventRow != null ? `, event row ${entry.eventRow}` : '';
      const swimmer = entry.name ? ` (${entry.name})` : '';
      if (!entry.name) {
        errors.push(`${location}${slot}: swimmer name is missing for event ${entry.eventId || entry.storedEventId || '(not selected)'}. Correct the swimmer details before generating heats.`);
        return;
      }
      if (!entry.eventId) {
        errors.push(`${location}${swimmer}${slot}: event ${entry.storedEventId || '(not selected)'} is not in the current event list or has not been selected. Correct the swimmer's event before generating heats.`);
        return;
      }
      if (!events.has(entry.eventId)) {
        errors.push(`${location}${swimmer}${slot}: event ${entry.eventId} is not in the current event list. Correct the swimmer's event before generating heats.`);
        return;
      }
      const key = JSON.stringify([entry.eventId, entry.name.toLocaleLowerCase()]);
      const group = entryGroups.get(key) || { name:entry.name, eventId:entry.eventId, locations:[] };
      group.name = entry.name;
      group.locations.push(`${location}${slot}`);
      entryGroups.set(key, group);
    });
    entryGroups.forEach(({ name, eventId, locations }) => {
      const locationList = locations.length === 2 ? locations.join(' and ') : `${locations.slice(0, -1).join(', ')}, and ${locations.at(-1)}`;
      if (locations.length > 1) errors.push(`Duplicate entry for ${name} in ${eventId}: ${locationList}. Remove the extra swimmer/event entr${locations.length > 2 ? 'ies' : 'y'}.`);
    });
    if (errors.length) throw new Error(errors.join('\n\n'));
    const heats = [];
    eventIds.forEach(eventId => {
      const swimmers = entries.filter(entry => entry.eventId === eventId).map((entry, order) => ({ ...entry, order, time:seedTime(entry.bestTime) }))
        .sort((a, b) => a.time - b.time || a.order - b.order);
      const count = Math.ceil(swimmers.length / parsedBoardCount);
      const generated = Array.from({ length:count }, (_, index) => ({ eventId, ID:`${eventId}_${index + 1}`, HeatStatus:0, Boardinfo:[] }));
      swimmers.forEach((swimmer, index) => generated[index % count].Boardinfo.push({ BoardID:0, BoardStatus:0, SwimStatus:0, SwimTimings:'00:00.000000', SwimerID:swimmer.name, SwimerName:swimmer.name, ClubName:swimmer.club || '' }));
      generated.forEach(heat => {
        const boards = heat.Boardinfo;
        const left = [];
        for (let i = boards.length - 2; i >= 0; i -= 2) left.push(i);
        const right = boards.map((_, i) => i).filter(i => !left.includes(i));
        heat.Boardinfo = [...left, ...right].map((index, lane) => ({ ...boards[index], BoardID:parsedBoardStart + lane }));
        heats.push(heat);
      });
    });
    return heats;
  }
  return { seedTime, planFreshHeats };
});
