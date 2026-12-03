const crypto = require('crypto');
const fs = require('fs');
const express = require('express');
const multer  = require('multer');
const QRCode  = require('qrcode');
const { deletePDF, UPLOAD_DIR } = require('../storage');
const {
  addPdf, addVersion, setActiveVersion, deleteVersion, renamePdf,
  getPdf, getAllPdfs, deletePdf: deleteDbEntry,
} = require('../db');
const { requireAuth } = require('../middleware');
const config = require('../config');
const router = express.Router();

// User-facing messages are keyed by short codes so URLs never carry free text.
const NOTICES = {
  uploaded: 'PDF hochgeladen.',
  replaced: 'Neue Version hochgeladen.',
  renamed: 'Umbenannt.',
  activated: 'Version aktiviert.',
  'version-deleted': 'Version gelöscht.',
  deleted: 'PDF gelöscht.',
};

const ERRORS = {
  'no-file': 'Bitte wähle zuerst eine PDF-Datei aus.',
  'not-pdf': 'Nur PDF-Dateien sind erlaubt.',
  'too-large': 'Die Datei ist zu groß (maximal 100 MB).',
  'upload-failed': 'Hochladen fehlgeschlagen. Bitte erneut versuchen.',
  'replace-failed': 'Ersetzen fehlgeschlagen.',
  'action-failed': 'Aktion fehlgeschlagen. Bitte erneut versuchen.',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const uuid = crypto.randomUUID();
      req.generatedVersionUuid = uuid;
      cb(null, `${uuid}.pdf`);
    },
  }),
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    cb(ok ? null : Object.assign(new Error('not-pdf'), { code: 'NOT_PDF' }), ok);
  },
  limits: { fileSize: 100 * 1024 * 1024 },
});

// The browser-declared type and the file name can both be faked, so check the content too.
function hasPdfHeader(filePath) {
  const buf = Buffer.alloc(5);
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const n = fs.readSync(fd, buf, 0, 5, 0);
    return n === 5 && buf.toString('latin1') === '%PDF-';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Runs multer and turns its errors into a redirect with a message, instead of a 500 page.
function uploadSingle(back) {
  const handler = upload.single('pdf');
  return (req, res, next) =>
    handler(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') return res.redirect(`${back}?error=too-large`);
        if (err.code === 'NOT_PDF') return res.redirect(`${back}?error=not-pdf`);
        console.error('Upload error:', err.message);
        return res.redirect(`${back}?error=upload-failed`);
      }
      if (req.file && !hasPdfHeader(req.file.path)) {
        deletePDF(req.generatedVersionUuid);
        return res.redirect(`${back}?error=not-pdf`);
      }
      next();
    });
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const entries = getAllPdfs();
    const pdfs = await Promise.all(
      entries.map(async (entry) => {
        const viewUrl   = `${config.baseUrl}/view/${entry.uuid}`;
        const qrDataUrl = await QRCode.toDataURL(viewUrl, { width: 200, margin: 1 });
        return { ...entry, viewUrl, qrDataUrl };
      })
    );
    res.render('index', {
      user: req.user,
      pdfs,
      notice: NOTICES[req.query.notice] || null,
      error: ERRORS[req.query.error] || null,
    });
  } catch (err) {
    console.error('Error loading PDFs:', err);
    res.status(500).render('error', { message: 'Could not load PDF list.' });
  }
});

router.post('/upload', requireAuth, uploadSingle('/'), (req, res) => {
  if (!req.file) return res.redirect('/?error=no-file');
  try {
    addPdf(crypto.randomUUID(), req.generatedVersionUuid, req.file.originalname);
  } catch (err) {
    console.error('Upload error:', err.message);
    deletePDF(req.generatedVersionUuid);
    return res.redirect('/?error=upload-failed');
  }
  res.redirect('/?notice=uploaded');
});

router.post('/replace/:uuid', requireAuth, uploadSingle('/'), (req, res) => {
  if (!req.file) return res.redirect('/?error=no-file');
  try {
    addVersion(req.params.uuid, req.generatedVersionUuid, req.file.originalname);
  } catch (err) {
    console.error('Replace error:', err.message);
    deletePDF(req.generatedVersionUuid);
    return res.redirect('/?error=replace-failed');
  }
  res.redirect('/?notice=replaced');
});

router.post('/rename/:uuid', requireAuth, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.redirect('/');
  try {
    renamePdf(req.params.uuid, name);
  } catch (err) {
    console.error('Rename error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=renamed');
});

router.post('/activate/:uuid/:versionUuid', requireAuth, (req, res) => {
  try {
    setActiveVersion(req.params.uuid, req.params.versionUuid);
  } catch (err) {
    console.error('Activate error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=activated');
});

router.post('/delete-version/:uuid/:versionUuid', requireAuth, (req, res) => {
  const { uuid, versionUuid } = req.params;
  try {
    deleteVersion(uuid, versionUuid);
    deletePDF(versionUuid);
  } catch (err) {
    console.error('Delete version error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=version-deleted');
});

router.post('/delete/:uuid', requireAuth, (req, res) => {
  try {
    const versionUuids = deleteDbEntry(req.params.uuid);
    for (const vUuid of versionUuids) deletePDF(vUuid);
  } catch (err) {
    console.error('Delete error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=deleted');
});

router.get('/view/:uuid', (req, res) => {
  const entry = getPdf(req.params.uuid);
  if (!entry) return res.status(404).render('error', { message: 'PDF nicht gefunden.' });
  res.render('viewer', {
    filename: entry.filename,
    pdfUrl: `/pdf/${entry.uuid}`,
    isAuthenticated: req.isAuthenticated(),
  });
});

module.exports = router;
