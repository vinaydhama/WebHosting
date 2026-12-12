/* Snapshot-based execution timeline. No meet records are modified by this report. */
(function (root) {
  'use strict';
  const DAY = 86400;
  const entries = value => value && typeof value === 'object'
    ? Object.entries(value).filter(([key, item]) => key !== 'length' && item && typeof item === 'object') : [];

  function parseClock(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim() === '0') return null;
    const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/);
    if (!match) return null;
    const [, hours, minutes, seconds = '0', fraction = '0'] = match;
    if (+hours > 23 || +minutes > 59 || +seconds > 59) return null;
    return +hours * 3600 + +minutes * 60 + +seconds + Number(`0.${fraction}`);
  }

  function clock(value) {
    if (!Number.isFinite(value)) return '—';
    const total = Math.round(value);
    const days = Math.floor(total / DAY);
    const time = ((total % DAY) + DAY) % DAY;
    const parts = [Math.floor(time / 3600), Math.floor(time % 3600 / 60), time % 60];
    return parts.map(part => String(part).padStart(2, '0')).join(':') + (days > 0 ? ` (+${days}d)` : '');
  }

  function duration(value) {
    const total = Math.round(value);
    return total >= 3600 ? `${Math.floor(total / 3600)}h ${Math.floor(total % 3600 / 60)}m`
      : `${Math.floor(total / 60)}m ${total % 60}s`;
  }

  function buildModel(data, options = {}, now = new Date()) {
    const turnaround = Math.max(0, Number(options.turnaround) || 0);
    const fallback = Math.max(1, Number(options.fallbackDuration) || 120);
    const breakSeconds = Math.max(0, Number(options.breakSeconds) || 0);
    const breakAfter = Math.max(0, Math.floor(Number(options.breakAfter) || 0));
    const eventList = Array.isArray(data?.EventList) ? data.EventList.map(String) : [];
    const eventEntries = entries(data?.EventDetails);
    const order = event => {
      const index = eventList.indexOf(String(event[1].eventID ?? event[0]));
      return index < 0 ? eventList.length : index;
    };
    eventEntries.sort((a, b) => order(a) - order(b));
    const rows = [];
    eventEntries.forEach(([eventKey, event], eventIndex) => {
      const eventID = String(event.eventID ?? eventKey);
      const displayIndex = eventList.indexOf(eventID);
      entries(event.HeatList).forEach(([heatKey, heat]) => {
        const heatID = String(heat.HeatID ?? heatKey);
        let label = heatID;
        if (typeof root.formatSwimmingEvent === 'function') {
          label = root.formatSwimmingEvent(heatID, eventList).fullname.trim();
        }
        const start = parseClock(heat.HeatStartTime);
        let end = parseClock(heat.HeatEndTime);
        // Only accept a backwards clock as overnight when it crosses midnight plausibly.
        if (start !== null && end !== null && end < start && start >= 18 * 3600 && end <= 6 * 3600) end += DAY;
        const valid = start !== null && end !== null && end > start;
        const completed = Number(heat.HeatStatus) === 3;
        const warning = (start !== null || end !== null || completed) && !valid;
        const category = heatID.replace(/_\d+$/, '').split('_').slice(0, 2).join('_');
        rows.push({ key: JSON.stringify([eventID, heatID]), eventID, eventKey: String(eventKey), heatID,
          label: `Event ${displayIndex < 0 ? eventIndex + 1 : displayIndex + 1} · ${label}`,
          heat, category, start: valid ? start : null, end: valid ? end : null,
          actual: valid && completed, completed, warning: warning || (valid && !completed), predicted: false });
      });
    });

    // Merge provenance links logical heats into one physical race, even before results exist.
    const parents = new Map(rows.map(row => [row.key, row.key]));
    const lookup = new Map();
    rows.forEach(row => {
      lookup.set(row.key, row);
      lookup.set(JSON.stringify([row.eventKey, row.heatID]), row);
    });
    const find = key => {
      let parent = key;
      while (parents.get(parent) !== parent) parent = parents.get(parent);
      return parent;
    };
    rows.forEach(row => entries(row.heat.BoardList).forEach(([, board]) => {
      if (board.OriginEventID == null || !board.OriginHeatID) return;
      const source = lookup.get(JSON.stringify([String(board.OriginEventID), String(board.OriginHeatID)]));
      if (source) parents.set(find(source.key), find(row.key));
    }));
    const groups = new Map();
    rows.forEach(row => {
      const key = find(row.key);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    // Provenance groups pending sources, but must never erase distinct observed races.
    const races = [];
    const intervals = new Map();
    let duplicateIntervals = 0;
    let provenanceConflicts = 0;
    groups.forEach(group => {
      const observed = new Map();
      group.filter(row => row.actual).forEach(row => {
        const key = `${row.start}/${row.end}`;
        if (!observed.has(key)) observed.set(key, []);
        observed.get(key).push(row);
      });
      if (observed.size > 1) provenanceConflicts++;
      if (!observed.size) {
        races.push({ rows: group, completed: group.some(row => row.completed), start: null, end: null });
        return;
      }
      observed.forEach((members, key) => {
        let race = intervals.get(key);
        if (race) duplicateIntervals += members.length;
        else {
          duplicateIntervals += members.length - 1;
          race = { rows: [], completed: true, start: members[0].start, end: members[0].end };
          races.push(race);
          intervals.set(key, race);
        }
        race.rows.push(...members);
      });
      const first = intervals.get(observed.keys().next().value);
      first.rows.push(...group.filter(row => !row.actual));
    });
    races.forEach((race, index) => race.rows.forEach(row => {
      row.raceID = index;
      row.merged = race.rows.length > 1;
      row.completed = race.completed;
      row.start = race.start;
      row.end = race.end;
      row.actual = race.completed && race.end !== null;
      row.warning = row.warning || (race.completed && race.end === null);
    }));
    const recorded = races.filter(race => race.completed && race.end !== null);
    const latestEnd = recorded.length ? Math.max(...recorded.map(race => race.end)) : null;
    const observations = recorded.map(race => ({ seconds: race.end - race.start, category: race.rows[0].category }));
    const average = values => values.reduce((total, sample) => total + sample.seconds, 0) / values.length;
    const typical = observations.length ? average(observations) : fallback;
    const dayOffset = latestEnd === null ? 0 : Math.floor(latestEnd / DAY) * DAY;
    const entered = value => {
      const time = parseClock(value);
      return time === null ? null : time + dayOffset;
    };
    const current = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + dayOffset;
    const asOf = Math.max(current, latestEnd ?? 0, entered(options.asOf) ?? 0);
    const forecastStart = Math.max(asOf, entered(options.start) ?? 0);
    let cursor = forecastStart;
    let scheduled = 0;
    let breakSlot = null;
    races.forEach(race => {
      if (race.completed) return;
      if (breakSeconds > 0 && scheduled === breakAfter) {
        breakSlot = { start: cursor, end: cursor + breakSeconds, after: scheduled };
        cursor = breakSlot.end;
      }
      if (scheduled > 0 || latestEnd !== null) cursor += turnaround;
      const sameCategory = observations.filter(sample => sample.category === race.rows[0].category);
      const seconds = sameCategory.length ? average(sameCategory) : typical;
      race.start = cursor;
      race.end = cursor + seconds;
      race.predicted = true;
      race.rows.forEach(row => {
        row.start = cursor;
        row.end = cursor + seconds;
        row.predicted = true;
        row.basis = sameCategory.length ? 'same distance/stroke average' : observations.length ? 'all recorded races average' : 'fallback duration';
      });
      cursor += seconds;
      scheduled++;
    });
    const slots = rows.filter(row => row.start !== null && row.end !== null);
    const min = slots.length ? Math.min(...slots.map(row => row.start), ...(breakSlot ? [breakSlot.start] : [])) : 0;
    const max = slots.length ? Math.max(...slots.map(row => row.end), ...(breakSlot ? [breakSlot.end] : []), min + 1) : 1;
    const completed = races.filter(race => race.completed).length;
    const missingTimes = completed - recorded.length;
    const target = entered(options.target) ?? (18 * 3600 + dayOffset);
    const earliestStart = recorded.length ? Math.min(...recorded.map(race => race.start)) : null;
    const planStart = entered(options.planStart) ?? earliestStart ?? forecastStart;
    const planValid = target > planStart;
    const baselineAt = time => planValid ? races.length * Math.max(0, Math.min(1, (time - planStart) / (target - planStart))) : null;
    const expected = baselineAt(asOf);
    const completedAtSnapshot = completed;
    const finish = scheduled ? cursor : latestEnd;
    const futureBreak = breakSlot ? Math.max(0, Math.min(target, breakSlot.end) - Math.max(forecastStart, breakSlot.start)) : 0;
    const availableSeconds = Math.max(0, target - forecastStart - futureBreak);
    const requiredPerHalfHour = scheduled === 0 ? 0 : availableSeconds > 0 ? scheduled * 1800 / availableSeconds : null;
    const recentOutput = recorded.filter(race => race.end >= asOf - 1800 && race.end < asOf).length;
    const bucketStart = Math.floor(Math.min(earliestStart ?? asOf, planStart, asOf, target) / 1800) * 1800;
    const bucketEnd = Math.floor(Math.max(finish ?? asOf, asOf, target, planStart) / 1800) * 1800 + 1800;
    const buckets = [];
    let actualCumulative = 0;
    let forecastCumulative = 0;
    for (let start = bucketStart; start < bucketEnd; start += 1800) {
      const end = start + 1800;
      const actualRaces = recorded.filter(race => race.end >= start && race.end < end);
      const projectedRaces = races.filter(race => race.predicted && race.end >= start && race.end < end);
      actualCumulative += actualRaces.length;
      forecastCumulative += projectedRaces.length;
      buckets.push({ start, end, actual: actualRaces.length, projected: projectedRaces.length,
        actualCumulative, forecastCumulative: actualCumulative + forecastCumulative + (end > asOf ? missingTimes : 0),
        baseline: baselineAt(end), partial: start <= asOf && asOf < end,
        raceIDs: [...actualRaces, ...projectedRaces].map(race => races.indexOf(race)) });
    }
    return { rows, races, min, max, scheduled, breakSlot, typical, sampleCount: observations.length,
      completed, total: races.length, missingTimes, recorded: recorded.length, duplicateIntervals, provenanceConflicts,
      asOf, forecastStart, target, planStart, planValid, planStartFallback: earliestStart === null && entered(options.planStart) === null,
      expected, progressVariance: expected === null ? null : completedAtSnapshot - expected,
      finishVariance: finish === null ? null : finish - target, requiredPerHalfHour, availableSeconds,
      recentOutput, buckets, baselineAt,
      warnings: rows.filter(row => row.warning).length,
      finish, turnaround,
      breakNotApplied: breakSeconds > 0 && !breakSlot };
  }

  function drawChart(report, model, make, selectBucket) {
    const panel = make('section', null, 'execution-chart-panel');
    panel.appendChild(make('h4', 'Race output and finish plan'));
    const controls = make('div', null, 'execution-chart-controls hide-on-print');
    const outputButton = make('button', '30-minute output');
    const cumulativeButton = make('button', 'Cumulative progress');
    const reset = make('button', 'Reset selection');
    [outputButton, cumulativeButton, reset].forEach(button => {
      button.type = 'button';
      controls.appendChild(button);
    });
    panel.appendChild(controls);
    panel.appendChild(make('p', 'Solid green = completed; dashed blue = forecast; orange line = required plan. Select a time window to filter the race timeline. Tab to a window, then Enter or Space to select it.', 'execution-note'));
    const viewport = make('div', null, 'execution-chart-scroll');
    panel.appendChild(viewport);
    const details = make('p', 'Hover or focus a window for counts. No time window selected.', 'execution-chart-details');
    details.setAttribute('role', 'status');
    details.setAttribute('aria-live', 'polite');
    panel.appendChild(details);
    report.appendChild(panel);
    let cumulative = false;
    let selected = null;
    const describe = bucket => `${clock(bucket.start)}–${clock(bucket.end)} (finish time, end excluded)${bucket.partial ? ' · current partial window' : ''}: ${bucket.actual} completed, ${bucket.projected} forecast. Timed cumulative: ${bucket.actualCumulative}; cumulative including forecast: ${bucket.forecastCumulative}. Required plan at window end: ${bucket.baseline === null ? 'unavailable' : bucket.baseline.toFixed(1)} races.`;
    function paint() {
      viewport.replaceChildren();
      outputButton.setAttribute('aria-pressed', String(!cumulative));
      cumulativeButton.setAttribute('aria-pressed', String(cumulative));
      const svg = (tag, attrs = {}, text) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
        if (text != null) node.textContent = text;
        return node;
      };
      const width = Math.max(850, model.buckets.length * 52);
      const left = 55, right = width - 25, top = 35, bottom = 265;
      const first = model.buckets[0].start, last = model.buckets.at(-1).end;
      const peak = cumulative ? Math.max(1, model.total) : Math.max(1, ...model.buckets.map(bucket => bucket.actual + bucket.projected));
      const x = time => left + (time - first) / (last - first) * (right - left);
      const y = count => bottom - count / peak * (bottom - top);
      const chart = svg('svg', { viewBox: `0 0 ${width} 325`, role: 'group', 'aria-labelledby': 'execution-chart-title execution-chart-desc', class: 'execution-chart', style: `min-width:${width}px` });
      chart.appendChild(svg('title', { id: 'execution-chart-title' }, cumulative ? 'Cumulative completed and forecast physical races against required plan' : 'Physical races completed and forecast in each 30-minute window'));
      chart.appendChild(svg('desc', { id: 'execution-chart-desc' }, 'Finish times are grouped in half-open local-clock windows. Green is recorded, dashed blue is estimated. Red marks the target. Each window is keyboard selectable. Completed races without times are not placed in output bars.'));
      viewport.appendChild(chart);
      for (let tick = 0; tick <= 4; tick++) {
        const count = peak * tick / 4;
        chart.appendChild(svg('line', { x1: left, x2: right, y1: y(count), y2: y(count), class: 'execution-grid' }));
        chart.appendChild(svg('text', { x: left - 8, y: y(count) + 4, 'text-anchor': 'end' }, Number(count.toFixed(1))));
      }
      chart.appendChild(svg('text', { x: left, y: 18 }, cumulative ? 'Cumulative physical races' : 'Physical races / 30 minutes'));
      model.buckets.forEach((bucket, index) => {
        const group = svg('g', { tabindex: 0, role: 'button', 'aria-label': describe(bucket), 'aria-pressed': String(selected === index), class: `execution-bucket${bucket.partial ? ' partial' : ''}${selected === index ? ' selected' : ''}` });
        group.appendChild(svg('title', {}, describe(bucket)));
        group.appendChild(svg('rect', { x: x(bucket.start) + 1, y: top, width: x(bucket.end) - x(bucket.start) - 2, height: bottom - top, class: 'execution-bucket-hit' }));
        if (!cumulative) {
          const barWidth = (x(bucket.end) - x(bucket.start)) * 0.32;
          group.appendChild(svg('rect', { x: x(bucket.start) + 5, y: y(bucket.actual), width: barWidth, height: bottom - y(bucket.actual), class: 'execution-actual' }));
          group.appendChild(svg('rect', { x: x(bucket.start) + 7 + barWidth, y: y(bucket.projected), width: barWidth, height: bottom - y(bucket.projected), class: 'execution-projected' }));
        }
        group.appendChild(svg('text', { x: x(bucket.start) + 3, y: bottom + 20 }, clock(bucket.start).slice(0, 5)));
        if (bucket.partial) group.appendChild(svg('text', { x: x(bucket.start) + 3, y: bottom + 38 }, 'partial'));
        const inspect = () => { details.textContent = describe(bucket) + (selected === index ? ' Selected.' : ''); };
        const activate = () => {
          selected = selected === index ? null : index;
          selectBucket(selected === null ? null : bucket);
          // Keep the focused SVG control in place when selection changes.
          Array.from(chart.querySelectorAll('.execution-bucket')).forEach((node, i) => {
            node.setAttribute('aria-pressed', String(selected === i));
            node.classList.toggle('selected', selected === i);
          });
          details.textContent = selected === null ? 'No time window selected. All races shown.' : describe(bucket) + ' Selected.';
        };
        group.addEventListener('mouseenter', inspect);
        group.addEventListener('focus', inspect);
        group.addEventListener('click', activate);
        group.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); }
        });
        chart.appendChild(group);
      });
      const line = (points, className, step = false) => {
        let path = '';
        points.forEach(([time, count], index) => {
          path += index === 0 ? `M${x(time)},${y(count)}` : step ? `H${x(time)}V${y(count)}` : `L${x(time)},${y(count)}`;
        });
        chart.appendChild(svg('path', { d: path, class: className, fill: 'none', 'pointer-events': 'none' }));
      };
      if (cumulative) {
        const actual = model.races.filter(race => race.completed && race.end !== null).sort((a, b) => a.end - b.end);
        const points = [[first, 0], ...actual.map((race, i) => [race.end, i + 1]), [model.asOf, model.recorded], [model.asOf, model.completed]];
        line(points, 'execution-actual-line', true);
        const predicted = model.races.filter(race => race.predicted).sort((a, b) => a.end - b.end);
        line([[model.asOf, model.completed], ...predicted.map((race, i) => [race.end, model.completed + i + 1])], 'execution-forecast-line', true);
        if (model.planValid) line([[first, model.baselineAt(first)], [model.planStart, 0], [model.target, model.total], [last, model.total]], 'execution-plan-line');
      }
      chart.appendChild(svg('line', { x1: x(model.target), x2: x(model.target), y1: top, y2: bottom, class: 'execution-target' }));
      chart.appendChild(svg('text', { x: x(model.target), y: 30, 'text-anchor': 'middle', class: 'execution-target-label' }, `Target ${clock(model.target)}`));
      chart.appendChild(svg('line', { x1: x(model.asOf), x2: x(model.asOf), y1: top, y2: bottom, class: 'execution-snapshot' }));
    }
    outputButton.addEventListener('click', () => { cumulative = false; paint(); });
    cumulativeButton.addEventListener('click', () => { cumulative = true; paint(); });
    reset.addEventListener('click', () => {
      selected = null;
      selectBucket(null);
      details.textContent = 'No time window selected. All races shown.';
      paint();
    });
    paint();
  }

  function render(container, data, options, now = new Date()) {
    const model = buildModel(data, options, now);
    const make = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text != null) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const report = make('section', null, 'execution-report');
    report.id = 'heat-execution-progress';
    container.appendChild(report);
    report.appendChild(make('h3', 'Heat Execution Progress'));
    if (!model.rows.length) {
      report.appendChild(make('p', data ? 'No heats found in this meet.' : 'Load a meet using File before generating this report.', 'execution-warning'));
      return model;
    }
    const summary = make('div', null, 'execution-summary');
    const signedDuration = seconds => `${duration(Math.abs(seconds))} ${seconds > 0 ? 'late' : seconds < 0 ? 'early' : 'on target'}`;
    [[`${model.completed} / ${model.total}`, 'Physical races completed'],
      [String(model.scheduled), 'Remaining races (merged heats count once)'],
      [duration(model.typical), `Typical race · ${model.sampleCount} recorded intervals`],
      [clock(model.finish), model.scheduled ? 'Probable finish (estimate)' : 'Last recorded finish'],
      [model.finishVariance === null ? 'Unknown' : signedDuration(model.finishVariance), `Finish vs ${clock(model.target)} target`],
      [model.progressVariance === null ? 'No valid plan' : `${Math.abs(model.progressVariance).toFixed(1)} ${model.progressVariance >= 0 ? 'ahead' : 'behind'}`, `Races vs straight-line plan · expected ${model.expected === null ? '—' : model.expected.toFixed(1)}`],
      [model.requiredPerHalfHour === null ? 'No time available' : model.requiredPerHalfHour.toFixed(1), 'Required races / 30 min · future break excluded'],
      [String(model.recentOutput), 'Observed finishes · rolling previous 30 min (end excluded)'],
      [String(model.missingTimes), 'Completed races without valid times (not in bars)']].forEach(([value, title]) => {
      const item = make('div', title);
      item.prepend(make('strong', value));
      summary.appendChild(item);
    });
    report.appendChild(summary);
    report.appendChild(make('p', `Snapshot as of ${clock(model.asOf)} · Forecast begins no earlier than ${clock(model.forecastStart)} · Plan starts ${clock(model.planStart)} and ends ${clock(model.target)}. Refresh from File to load new results, then Recalculate to update this snapshot. This is not a live timer.`, 'execution-note'));
    report.appendChild(make('p', 'Probable finish is an estimate, not a guarantee. Remaining physical races follow program order, using same distance/stroke average, then overall average, then fallback duration. Turnaround is added before the next race when previous results exist and between remaining races; one optional break is added. Only status 3 means completed; loaded-to-start status 4 is still remaining.', 'execution-note'));
    report.appendChild(make('p', 'All totals count physical races, not merged source heats. Times are local clock times; +1d indicates an overnight finish. Time-only records cannot identify separate meet days. Identical completed start/end intervals count once under a single-pool, single-day assumption: simultaneous races in other pools or days cannot be distinguished. Distinct intervals are never replaced by merge links. Bars count race finishes in [start, end) windows, including zero-output windows; the current window is partial. Completed races without valid times are excluded from bars and duration samples, but included in totals and cumulative progress at the snapshot.', 'execution-note'));
    if (model.planStartFallback) report.appendChild(make('p', 'No recorded start: the plan starts at the forecast start. Enter the planned meet start for a meaningful ahead/behind comparison. Forecast uses fallback duration until completed race times are available.', 'execution-warning'));
    if (!model.planValid) report.appendChild(make('p', 'Plan start must be before the target. Required-plan comparison is unavailable.', 'execution-warning'));
    if (model.scheduled && model.target <= model.asOf) report.appendChild(make('p', 'The target has passed with races remaining. Choose a later target only if the planned end has changed.', 'execution-warning'));
    if (model.duplicateIntervals) report.appendChild(make('p', `${model.duplicateIntervals} duplicate completed interval(s) counted once. Check the single-pool/day assumption.`, 'execution-warning'));
    if (model.provenanceConflicts) report.appendChild(make('p', `${model.provenanceConflicts} merge group(s) contain distinct completed intervals; each interval is retained as a separate physical race.`, 'execution-warning'));
    if (model.warnings) report.appendChild(make('p', `${model.warnings} heat(s) have missing or invalid execution times. Estimates are not live timer status.`, 'execution-warning'));
    if (model.breakNotApplied) report.appendChild(make('p', 'Break not scheduled: its position must be before one of the remaining races.', 'execution-warning'));
    const timelineRows = [];
    const filterStatus = make('p', 'Timeline: all physical races shown.', 'execution-note');
    filterStatus.setAttribute('role', 'status');
    drawChart(report, model, make, bucket => {
      let shown = 0;
      timelineRows.forEach(({ tr, raceID, start, end }) => {
        const visible = !bucket || bucket.raceIDs.includes(raceID) || (raceID === null && start < bucket.end && end > bucket.start);
        tr.hidden = !visible;
        if (visible && raceID !== null) shown++;
      });
      filterStatus.textContent = bucket ? `Timeline: ${shown} physical races finishing ${clock(bucket.start)}–${clock(bucket.end)} (end excluded). Reset selection to show races without times.` : 'Timeline: all physical races shown.';
    });
    report.appendChild(filterStatus);
    const legend = make('div', null, 'execution-legend');
    [['Recorded', ''], ['Estimated', 'predicted'], ['Break', 'break']].forEach(([text, cls]) => legend.appendChild(make('span', text, `execution-key ${cls}`)));
    report.appendChild(legend);
    const table = make('table', null, 'execution-table');
    table.setAttribute('aria-label', 'Heat names versus start and end times, with estimated remaining schedule');
    const thead = make('thead');
    const heading = make('tr');
    ['Physical race / source heats', 'State', 'Start', 'End', 'Duration', 'Execution timeline'].forEach(text => heading.appendChild(make('th', text)));
    const axis = make('div', null, 'execution-axis');
    for (let i = 0; i <= 2; i++) axis.appendChild(make('span', clock(model.min + (model.max - model.min) * i / 2)));
    heading.lastChild.appendChild(axis);
    thead.appendChild(heading);
    table.appendChild(thead);
    const tbody = make('tbody');
    let breakDrawn = false;
    function addRow(label, state, start, end, kind, note, raceID = null) {
      const tr = make('tr');
      [label, state, clock(start), clock(end), start !== null && end !== null ? duration(end - start) : '—'].forEach(text => tr.appendChild(make('td', text)));
      const td = make('td');
      if (start !== null && end !== null) {
        const track = make('div', null, 'execution-track');
        const bar = make('span', null, `execution-bar ${kind}`);
        bar.style.left = `${100 * (start - model.min) / (model.max - model.min)}%`;
        bar.style.width = `${100 * (end - start) / (model.max - model.min)}%`;
        bar.title = `${label}: ${clock(start)} – ${clock(end)}${note ? ` (${note})` : ''}`;
        track.appendChild(bar);
        td.appendChild(track);
      }
      if (note) tr.title = note;
      tr.appendChild(td);
      tbody.appendChild(tr);
      timelineRows.push({ tr, raceID, start, end });
    }
    model.races.forEach((race, raceID) => {
      const row = race.rows[0];
      if (!breakDrawn && model.breakSlot && row.predicted && row.start >= model.breakSlot.end) {
        addRow('Scheduled break', `After ${model.breakSlot.after} remaining races`, model.breakSlot.start, model.breakSlot.end, 'break');
        breakDrawn = true;
      }
      const state = row.actual ? 'Recorded' : row.completed ? 'Completed · times missing' : row.warning ? 'Estimated · check times' : 'Estimated';
      addRow(race.rows.map(source => source.label).join(' / '), state + (row.merged ? ' · merged sources' : ''), row.start, row.end, row.predicted ? 'predicted' : '', row.basis, raceID);
    });
    table.appendChild(tbody);
    report.appendChild(table);
    return model;
  }

  root.HeatExecutionProgress = { buildModel, render, parseClock, clock };
})(globalThis);