/* OCR runs locally in the browser. The OCR library and language data are downloaded on demand. */
const PaymentReceipt = (() => {
  let libraryPromise;

  function loadLibrary() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!libraryPromise) {
      libraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
        script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('OCR library unavailable'));
        script.onerror = () => reject(new Error('OCR library unavailable'));
        document.head.appendChild(script);
      }).catch(error => { libraryPromise = null; throw error; });
    }
    return libraryPromise;
  }

  function extract(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean);
    const content = lines.join('\n');
    const amountMatch = content.match(/(?:₹|\bINR\b|\bRs\.?\s*)(?:\s*[:\-]?\s*)(\d[\d,]*(?:\.\d{1,2})?)/i) ||
      content.match(/\b(?:amount(?:\s+paid)?|paid|total(?:\s+amount)?)\b\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?![\d/:])/i);
    // OCR sometimes omits the rupee sign. Only use an unlabelled amount when a
    // single formatted number appears near the start, before any account details.
    const headerLines = [];
    for (const line of lines.slice(0, 12)) {
      if (/\b(?:account|transaction\s*(?:id|no|number)|utr|reference\s*(?:id|no|number))\b/i.test(line)) break;
      headerLines.push(line);
    }
    const formattedAmounts = headerLines.flatMap(line => {
      const match = line.match(/^\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{2})?|\d+\.\d{2})\s*$/);
      return match ? [match[1]] : [];
    });
    const fallbackAmount = formattedAmounts.length === 1 ? formattedAmounts[0] : '';
    const transactionLabel = /\b(?:UPI\s*(?:transaction|txn)\s*(?:id|no\.?|number|reference)|(?:transaction|txn)\s*(?:id|no\.?|number|reference(?:\s*(?:id|no\.?|number))?)|UTR(?:\s*(?:id|no\.?|number))?|(?:UPI\s*)?reference\s*(?:id|no\.?|number)|UPI\s*(?:ref|reference)\s*(?:id|no\.?|number)?)\b/i;
    let transactionId = '';
    for (let i = 0; i < lines.length; i++) {
      const label = lines[i].match(transactionLabel);
      if (!label) continue;
      // Some apps put the Date & Time label alongside the transaction label, with values on the next row.
      const rest = lines[i].slice(label.index + label[0].length).replace(/\bdate\s*(?:&|and)\s*time\b/i, '').trim();
      const candidates = [rest];
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        if (/\b(?:to\s+upi|receiver|recipient|beneficiary|remarks?|from|sender|paid\s+by|debited\s+account)\b/i.test(lines[j]) || transactionLabel.test(lines[j])) break;
        candidates.push(lines[j].replace(/\bdate\s*(?:&|and)\s*time\b/i, '').trim());
      }
      for (const candidate of candidates) {
        const match = candidate.match(/^\s*[:#\-]?\s*([a-z0-9][a-z0-9_-]{5,63})(?=\s|$)/i);
        if (match && /\d/.test(match[1])) { transactionId = match[1]; break; }
      }
      if (transactionId) break;
    }
    // Bank SMS messages often label the numeric payment reference simply "UPI:".
    // Do not mistake a UPI address or a helpline number elsewhere in the message for it.
    if (!transactionId) {
      transactionId = content.match(/\bUPI\s*[:#]\s*(\d{6,32})(?![\w@-]|\.\w)/i)?.[1] || '';
    }
    const upiPattern = /[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9._-]*/ig;
    const receiverLabel = /\b(?:paid\s+to|sent\s+to|transferred\s+to|receiver|recipient|beneficiary|to\s+(?:upi|vpa)|to\b)/i;
    const senderLabel = /\b(?:from|sender|paid\s+by|payer|debited\s+from)\b/i;
    let receiverUpiId = '';
    for (let i = 0; i < lines.length; i++) {
      const label = lines[i].match(receiverLabel);
      if (!label) continue;
      const candidates = [lines[i].slice(label.index)];
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        if (senderLabel.test(lines[j]) || transactionLabel.test(lines[j])) break;
        candidates.push(lines[j]);
      }
      const match = candidates.join(' ').match(upiPattern);
      if (match) { receiverUpiId = match[0]; break; }
    }
    // A single unlabelled UPI ID is useful, but never treat an explicitly labelled sender as the receiver.
    if (!receiverUpiId) {
      const matches = [...content.matchAll(upiPattern)];
      if (matches.length === 1) {
        const index = lines.findIndex(line => line.includes(matches[0][0]));
        const context = [lines[index - 1] || '', lines[index] || ''].join(' ');
        if (!senderLabel.test(context)) receiverUpiId = matches[0][0];
      }
    }
    const datePattern = /\b(?:\d{4}[\/-]\d{1,2}[\/-]\d{1,2}|\d{1,2}[\/-]\d{1,2}[\/-](?:\d{4}|\d{2})|\d{1,2}[\/-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[\/-](?:\d{4}|\d{2})|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}(?:[\s,]+|\s*['’]\s*)(?:\d{4}|\d{2})|[a-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?[,]?\s+(?:\d{4}|\d{2}))\b/i;
    const timePattern = /\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?\b/i;
    const dateLines = lines.map((line, index) => ({ index, match: line.match(datePattern) })).filter(item => item.match);
    const datedLine = dateLines.find(item => lines.slice(Math.max(0, item.index - 2), item.index + 1).some(line => /\bdate\b/i.test(line))) || dateLines[0];
    const date = datedLine?.match[0] || '';
    let time = '';
    if (datedLine) {
      const line = lines[datedLine.index];
      const afterDate = line.slice(datedLine.match.index + date.length);
      const beforeDate = line.slice(0, datedLine.match.index);
      time = afterDate.match(timePattern)?.[0] || beforeDate.match(timePattern)?.[0] || '';
      // A time on the following line is accepted only when it starts that line.
      if (!time && lines[datedLine.index + 1]) {
        time = lines[datedLine.index + 1].match(/^\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)\b/i)?.[1] || '';
      }
    }
    return {
      amount: (amountMatch?.[1] || fallbackAmount).replace(/,/g, ''),
      transactionId,
      receiverUpiId,
      dateTime: [date, time].filter(Boolean).join(', ')
    };
  }

  async function recognize(file) {
    const tesseract = await loadLibrary();
    const worker = await tesseract.createWorker('eng');
    try {
      // Payment screenshots mix large amounts with small labels and may have two columns.
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      const result = await worker.recognize(file);
      const details = extract(result.data.text);
      // Sparse-text OCR can miss light text on a colored header. Retry that
      // region as a block if the payment date or time was not found.
      if ((!details.dateTime || !/\d{1,2}:\d{2}/.test(details.dateTime)) && typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file);
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = Math.max(1, Math.round(bitmap.height * 0.25));
          const context = canvas.getContext('2d');
          if (context) {
            context.drawImage(bitmap, 0, 0);
            await worker.setParameters({ tessedit_pageseg_mode: '6' });
            const header = extract((await worker.recognize(canvas)).data.text);
            if (!details.dateTime || (header.dateTime && header.dateTime.startsWith(details.dateTime))) {
              details.dateTime = header.dateTime || details.dateTime;
            }
            if (!details.amount) details.amount = header.amount;
          }
          bitmap.close();
        } catch (_) { /* Keep the first pass and allow manual entry. */ }
      }
      return details;
    } finally {
      await worker.terminate();
    }
  }

  return { extract, recognize };
})();