/* PDF Share – shared UI behaviour (no framework, no build step). */
(function () {
  'use strict';

  /* ── Theme ─────────────────────────────────────────────── */
  var ICON_DARK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  var ICON_LIGHT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function updateThemeButton() {
    var btn = document.getElementById('theme-btn');
    if (!btn) return;
    var dark = currentTheme() === 'dark';
    btn.innerHTML = dark ? ICON_DARK : ICON_LIGHT;
    btn.setAttribute('aria-label', dark ? 'Helles Design aktivieren' : 'Dunkles Design aktivieren');
    btn.setAttribute('title', btn.getAttribute('aria-label'));
  }

  window.toggleTheme = function () {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* storage may be blocked */ }
    updateThemeButton();
  };

  /* ── Dialogs ───────────────────────────────────────────── */
  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    var focusTarget = dialog.querySelector('[data-autofocus]') || dialog.querySelector('input[type="text"]');
    if (focusTarget) { focusTarget.focus(); if (focusTarget.select) focusTarget.select(); }
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-dialog-open]');
    if (opener) {
      e.preventDefault();
      openDialog(document.getElementById(opener.getAttribute('data-dialog-open')));
      return;
    }
    var closer = e.target.closest('[data-dialog-close]');
    if (closer) {
      closeDialog(closer.closest('dialog'));
      return;
    }
    // Click on the backdrop (the dialog element itself, not its content) closes it.
    if (e.target.tagName === 'DIALOG' && e.target.classList.contains('pdf-dialog')) {
      closeDialog(e.target);
    }
  });

  /* ── Confirmation before destructive actions ───────────── */
  var pendingForm = null;
  var confirmDialog = document.getElementById('confirm-dialog');
  var confirmMessage = document.getElementById('confirm-message');
  var confirmOk = document.getElementById('confirm-ok');

  if (confirmDialog && confirmOk) {
    confirmOk.addEventListener('click', function () {
      var form = pendingForm;
      pendingForm = null;
      closeDialog(confirmDialog);
      if (form) {
        form.setAttribute('data-confirmed', 'true');
        form.requestSubmit();
      }
    });
    confirmDialog.addEventListener('close', function () { pendingForm = null; });
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;

    // Destructive actions: ask first, then submit for real.
    if (form.hasAttribute('data-confirm') && form.getAttribute('data-confirmed') !== 'true') {
      if (!confirmDialog) return; // no dialog on this page: submit normally
      e.preventDefault();
      pendingForm = form;
      confirmMessage.textContent = form.getAttribute('data-confirm');
      openDialog(confirmDialog);
      return;
    }
    form.removeAttribute('data-confirmed');

    // Uploads: show progress and stop double submits.
    if (form.hasAttribute('data-busy')) {
      var btn = form.querySelector('button[type="submit"]');
      if (btn) {
        btn.disabled = true;
        btn.textContent = btn.getAttribute('data-busy-text') || 'Wird hochgeladen…';
      }
    }
  });

  /* ── File inputs: show the chosen file name ───────────── */
  function bindFileInput(input, labelEl, emptyText, onChange) {
    input.addEventListener('change', function () {
      var name = input.files && input.files[0] ? input.files[0].name : '';
      labelEl.textContent = name || emptyText;
      if (onChange) onChange(!!name);
    });
  }

  var mainInput = document.getElementById('pdf-input');
  if (mainInput) {
    var zone = document.getElementById('upload-zone');
    var zoneLabel = document.getElementById('zone-label');
    var uploadBtn = document.getElementById('upload-btn');
    var zoneDefault = zoneLabel.textContent;
    var buttonDefault = uploadBtn.textContent;

    function isPdf(file) {
      return /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    }

    // Shows the selection: one name, or a count when several PDFs are chosen.
    function updateUploadState() {
      var n = mainInput.files ? mainInput.files.length : 0;
      if (n === 0) {
        zoneLabel.textContent = zoneDefault;
        uploadBtn.textContent = buttonDefault;
      } else if (n === 1) {
        zoneLabel.textContent = mainInput.files[0].name;
        uploadBtn.textContent = buttonDefault;
      } else {
        zoneLabel.textContent = n + ' PDFs ausgewählt';
        uploadBtn.textContent = n + ' PDFs hochladen';
      }
      uploadBtn.disabled = n === 0;
    }

    mainInput.addEventListener('change', updateUploadState);
    if (zone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('drag-over'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('drag-over'); });
      });
      zone.addEventListener('drop', function (e) {
        var all = Array.prototype.slice.call(e.dataTransfer.files);
        var pdfs = all.filter(isPdf);
        if (pdfs.length === 0) {
          showToast('Nur PDF-Dateien sind erlaubt.', 'error');
          return;
        }
        var dt = new DataTransfer();
        pdfs.forEach(function (f) { dt.items.add(f); });
        mainInput.files = dt.files;
        mainInput.dispatchEvent(new Event('change'));
        if (pdfs.length < all.length) {
          var skipped = all.length - pdfs.length;
          showToast(skipped + (skipped === 1 ? ' Datei wurde' : ' Dateien wurden') + ' übersprungen (keine PDF).', 'error');
        }
      });
    }
  }

  document.querySelectorAll('.replace-file-input').forEach(function (input) {
    var label = input.closest('.file-picker');
    var text = label && label.querySelector('.file-picker-text');
    var submit = input.closest('form').querySelector('button[type="submit"]');
    if (text) bindFileInput(input, text, 'PDF auswählen…', function (has) { submit.disabled = !has; });
    if (submit) submit.disabled = true;
  });

  /* ── Copy link ─────────────────────────────────────────── */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    // Fallback for plain-http pages, where the async clipboard API is unavailable.
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var original = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', original);
    copyText(btn.getAttribute('data-copy')).then(function () {
      btn.textContent = 'Kopiert ✓';
      showToast('Link kopiert.', 'ok');
    }, function () {
      showToast('Link konnte nicht kopiert werden.', 'error');
    }).finally(function () {
      setTimeout(function () { btn.textContent = original; }, 1600);
    });
  });

  /* ── QR download ───────────────────────────────────────── */
  window.downloadQR = function (btn) {
    var card = btn.closest('.pdf-card');
    var img = card.querySelector('.qr-image');
    var title = img.dataset.filename.replace(/\.pdf$/i, '');
    var pad = 16, qs = 190, fh = 22;
    var c = document.createElement('canvas');
    c.width = qs + pad * 2;
    c.height = qs + pad * 2 + fh;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    var qi = new Image();
    qi.onload = function () {
      ctx.drawImage(qi, pad, pad, qs, qs);
      ctx.fillStyle = '#1a1e2b';
      ctx.font = '600 13px -apple-system, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var t = title, mw = c.width - pad * 2;
      while (ctx.measureText(t).width > mw && t.length > 1) t = t.slice(0, -1);
      if (t !== title) t += '…';
      ctx.fillText(t, c.width / 2, qs + pad + fh / 2);
      var a = document.createElement('a');
      a.download = title + '_qr.png';
      a.href = c.toDataURL('image/png');
      a.click();
    };
    qi.src = img.src;
  };

  /* ── Search and sort (client side) ─────────────────────── */
  var grid = document.getElementById('pdf-grid');
  var search = document.getElementById('pdf-search');
  var sort = document.getElementById('pdf-sort');
  var count = document.getElementById('pdf-count');
  var noResults = document.getElementById('pdf-no-results');

  function applyFilterAndSort() {
    if (!grid) return;
    var cards = Array.prototype.slice.call(grid.querySelectorAll('.pdf-card'));
    var q = search ? search.value.trim().toLowerCase() : '';
    var mode = sort ? sort.value : 'newest';

    cards.sort(function (a, b) {
      if (mode === 'name-asc') return a.dataset.name.localeCompare(b.dataset.name);
      if (mode === 'name-desc') return b.dataset.name.localeCompare(a.dataset.name);
      if (mode === 'oldest') return Number(a.dataset.date) - Number(b.dataset.date);
      return Number(b.dataset.date) - Number(a.dataset.date);
    });

    var visible = 0;
    cards.forEach(function (card) {
      grid.appendChild(card);
      var match = !q || card.dataset.name.indexOf(q) !== -1;
      card.hidden = !match;
      if (match) visible++;
    });

    if (count) count.textContent = visible === cards.length
      ? cards.length + (cards.length === 1 ? ' PDF' : ' PDFs')
      : visible + ' von ' + cards.length + ' PDFs';
    if (noResults) noResults.hidden = visible !== 0 || cards.length === 0;
  }

  if (grid) {
    if (search) search.addEventListener('input', applyFilterAndSort);
    if (sort) sort.addEventListener('change', applyFilterAndSort);
    applyFilterAndSort();
  }

  /* ── Toasts ────────────────────────────────────────────── */
  var toastTimer = null;
  function showToast(message, kind) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = 'toast toast-' + (kind || 'ok') + ' toast-visible';
    toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('toast-visible'); }, 4500);
  }
  window.showToast = showToast;

  // Flash messages from the server (?notice= / ?error=) are shown once, then removed from the URL.
  var toastEl = document.getElementById('toast');
  if (toastEl && toastEl.textContent.trim()) {
    toastEl.classList.add('toast-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('toast-visible'); }, 4500);
    if (window.history && history.replaceState) history.replaceState(null, '', '/');
  }

  /* ── Password visibility toggle (login) ───────────────── */
  document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.getAttribute('data-toggle-password'));
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Passwort verbergen' : 'Passwort anzeigen');
      btn.textContent = show ? 'Verbergen' : 'Anzeigen';
    });
  });

  document.querySelectorAll('#theme-btn').forEach(function (btn) {
    btn.addEventListener('click', window.toggleTheme);
  });

  updateThemeButton();
})();
