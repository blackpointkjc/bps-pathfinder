// Embedded in the standalone print window; no application data is changed.
// Browsers cannot verify that the printer actually produced paper.
export function installSummonsPrintWizard() {
  const sheets = Array.from(document.querySelectorAll('.sheet[data-group]'));
  const tabs = Array.from(document.querySelectorAll('[data-select]'));
  const byId = id => document.getElementById(id);
  const printButton = byId('print-copies');
  const nextButton = byId('confirm-next');
  const cancelButton = byId('cancel-confirmation');
  const progress = byId('print-progress');
  const warning = byId('fit-warning');
  const confirmed = new Set();
  const ready = new Set();
  const loading = new Set();
  const failed = new Set();
  let current = 0, busy = false, awaitingConfirmation = false;
  const title = document.title;
  const name = () => sheets[current].dataset.label;
  function fitVisible() {
    const issues = new Set();
    sheets[current].querySelectorAll('.fit-text').forEach(el => {
      el.classList.remove('fit-error');
      if (!el.dataset.baseSize) el.dataset.baseSize = String(parseFloat(getComputedStyle(el).fontSize));
      let size = Number(el.dataset.baseSize);
      el.style.fontSize = size + 'px';
      while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && size > 6) {
        size = Math.max(6, size - .25);
        el.style.fontSize = size + 'px';
      }
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
        el.classList.add('fit-error');
        issues.add(el.dataset.fitLabel || 'Recorded field');
      }
    });
    warning.textContent = issues.size ? 'These fields are too long for one page: ' + [...issues].join(', ') : failed.has(current) ? 'Artwork did not load. Reload the print preview before retrying.' : '';
    warning.hidden = !warning.textContent;
    printButton.disabled = busy || !ready.has(current) || !!issues.size;
    return issues.size === 0;
  }
  function prepare(index) {
    if (ready.has(index) || loading.has(index) || failed.has(index)) return;
    loading.add(index);
    Promise.all(Array.from(sheets[index].querySelectorAll('img')).map(img => img.decode())).then(() => {
      loading.delete(index); ready.add(index); if (current===index) refresh();
    }).catch(() => {
      loading.delete(index); failed.add(index); if (current===index) refresh();
    });
  }
  function refresh() {
    sheets.forEach((sheet, i) => {
      sheet.hidden = i !== current;
      sheet.classList.toggle('last-selected', i === current);
    });
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-pressed', String(i === current));
      tab.disabled = busy || awaitingConfirmation;
      tab.textContent = sheets[i].dataset.label + (confirmed.has(i) ? ' ✓' : '');
    });
    document.title = title + ' — ' + name();
    printButton.textContent = busy ? 'Opening print dialog…' : !ready.has(current) ? (failed.has(current) ? 'Artwork unavailable' : 'Loading copy…') : (awaitingConfirmation ? 'Print again: ' : 'Print: ') + name();
    nextButton.hidden = !awaitingConfirmation;
    nextButton.disabled = busy;
    cancelButton.hidden = !awaitingConfirmation;
    cancelButton.disabled = busy;
    nextButton.textContent = sheets.every((_,i) => i===current || confirmed.has(i)) ? 'Confirm printed & finish' : 'Confirm printed → Next copy';
    progress.textContent = awaitingConfirmation
      ? 'Check the paper. Confirm only if this copy printed successfully. If canceled or failed, print again.'
      : confirmed.size === sheets.length ? 'All copies confirmed printed. Select any copy to reprint.'
      : 'Copy ' + (current + 1) + ' of ' + sheets.length + ' · ' + confirmed.size + ' confirmed printed. Review this copy, then open its print dialog.';
    fitVisible();
    prepare(current);
  }
  function select(index) {
    if (busy || awaitingConfirmation || !sheets[index]) return;
    current = index;
    refresh();
  }
  function printCopy() {
    if (busy || !ready.has(current) || !fitVisible()) return;
    busy = true;
    refresh();
    try {
      // Invoke the native print dialog directly from the approved click.
      window.print();
      awaitingConfirmation = true;
    } catch {
      alert('Unable to open the print dialog or load the summons artwork. Try again.');
    } finally {
      busy = false;
      refresh();
    }
  }
  function confirmNext() {
    if (busy || !awaitingConfirmation) return;
    confirmed.add(current);
    awaitingConfirmation = false;
    const remaining = sheets.findIndex((_, i) => !confirmed.has(i) && i > current);
    if (remaining !== -1) current = remaining;
    else {
      const firstRemaining = sheets.findIndex((_, i) => !confirmed.has(i));
      if (firstRemaining !== -1) current = firstRemaining;
    }
    refresh();
  }
  tabs.forEach((tab, i) => tab.addEventListener('click', () => select(i)));
  printButton.addEventListener('click', printCopy);
  nextButton.addEventListener('click', confirmNext);
  cancelButton.addEventListener('click', () => {
    if (!busy) { awaitingConfirmation = false; refresh(); }
  });
  window.addEventListener('resize', fitVisible);
  if (document.fonts) document.fonts.ready.then(fitVisible);
  refresh();
}
