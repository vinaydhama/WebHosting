(function (root) {
  'use strict';

  function filename(meet, now = new Date()) {
    let name = String(meet?.MeetName || meet?.HeatName || meet?.FireBaseName || 'Meet')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
    if (!name || /^\.+$/.test(name)) name = 'Meet';
    name = name.slice(0, 150).replace(/[. ]+$/g, '') || 'Meet';
    const pad = number => String(number).padStart(2, '0');
    const timestamp = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate()), pad(now.getHours()), pad(now.getMinutes()), pad(now.getSeconds())].join('_');
    return `${name}_${timestamp}.json`;
  }

  function downloadText(body, filenameValue) {
    const url = root.URL.createObjectURL(new root.Blob([body], { type:'application/json' }));
    let link;
    try {
      link = root.document.createElement('a');
      link.href = url;
      link.download = filenameValue;
      root.document.body.appendChild(link);
      link.click();
    } finally {
      if (link) link.remove();
      root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
    }
    return filenameValue;
  }

  root.EejoLocalJsonDownload = { filename, downloadText };
})(window);