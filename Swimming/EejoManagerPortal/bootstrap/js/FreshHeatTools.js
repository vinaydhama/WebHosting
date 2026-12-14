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

  function planFreshHeats(eventIds, entries, boardCount, boardStart) {
    if (!Number.isInteger(boardCount) || boardCount < 1 || boardCount > 100) throw new Error('Enter a board count between 1 and 100.');
    if (!Number.isInteger(boardStart) || boardStart < 0 || boardStart > 1000) throw new Error('Enter a valid starting board number.');
    const events = new Set(eventIds);
    if (events.size !== eventIds.length) throw new Error('Duplicate event IDs must be corrected before generating heats.');
    if (!entries.length) throw new Error('No available swimmer entries were found. No heats were changed.');
    const seen = new Set();
    entries.forEach(entry => {
      if (!entry.name || !entry.eventId || !events.has(entry.eventId)) throw new Error('An available swimmer entry has a missing name or an event not in the current event list. Correct it before generating heats.');
      const key = JSON.stringify([entry.eventId, entry.name.toLocaleLowerCase()]);
      if (seen.has(key)) throw new Error(`Duplicate entry for ${entry.name} in ${entry.eventId}.`);
      seen.add(key);
    });
    const heats = [];
    eventIds.forEach(eventId => {
      const swimmers = entries.filter(entry => entry.eventId === eventId).map((entry, order) => ({ ...entry, order, time:seedTime(entry.bestTime) }))
        .sort((a, b) => a.time - b.time || a.order - b.order);
      const count = Math.ceil(swimmers.length / boardCount);
      const generated = Array.from({ length:count }, (_, index) => ({ eventId, ID:`${eventId}_${index + 1}`, HeatStatus:0, Boardinfo:[] }));
      swimmers.forEach((swimmer, index) => generated[index % count].Boardinfo.push({ BoardID:0, BoardStatus:0, SwimStatus:0, SwimTimings:'00:00.000000', SwimerID:swimmer.name, SwimerName:swimmer.name, ClubName:swimmer.club || '' }));
      generated.forEach(heat => {
        const boards = heat.Boardinfo;
        const left = [];
        for (let i = boards.length - 2; i >= 0; i -= 2) left.push(i);
        const right = boards.map((_, i) => i).filter(i => !left.includes(i));
        heat.Boardinfo = [...left, ...right].map((index, lane) => ({ ...boards[index], BoardID:boardStart + lane }));
        heats.push(heat);
      });
    });
    return heats;
  }
  return { seedTime, planFreshHeats };
});
