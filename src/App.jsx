import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FileText,
  FolderOpen,
  Languages,
  LockKeyhole,
  LoaderCircle,
  Minus,
  Moon,
  MoreHorizontal,
  Plus,
  RotateCw,
  ScanLine,
  Search,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
  WandSparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { openPdf, renderPage } from './lib/pdf.js';
import { preparePageContent } from './lib/page-content.js';
import { contentToBlocks, excerptAround } from './lib/reflow.js';
import { OCR_LANGUAGES } from './lib/ocr.js';
import {
  getDocument,
  listDocuments,
  removeDocument,
  saveDocument,
} from './lib/storage.js';

const INITIAL_FONT_SIZE = 19;
const PAGE_ZOOM_MIN = 0.75;
const PAGE_ZOOM_MAX = 2.25;

function readPreference(key, fallback) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function savePreference(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Reading remains available when private browsing disables local storage.
  }
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() || `pdf-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function metadataOnly(record) {
  if (!record) return null;
  const { file, ...metadata } = record;
  return metadata;
}

function formatFileSize(bytes = 0) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function relativeDate(timestamp) {
  if (!timestamp) return 'Just added';
  const age = Date.now() - timestamp;
  const day = 24 * 60 * 60 * 1000;
  if (age < day) return 'Opened today';
  if (age < 2 * day) return 'Opened yesterday';
  return `Opened ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(timestamp)}`;
}

function clampPage(value, total) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(total || 1, parsed));
}

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [screen, setScreen] = useState('library');
  const [activeDocument, setActiveDocument] = useState(null);
  const [pdfDocument, setPdfDocument] = useState(null);
  const [openingDocument, setOpeningDocument] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [toast, setToast] = useState(null);
  const [draggingFile, setDraggingFile] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [mode, setMode] = useState('original');
  const [readerTheme, setReaderTheme] = useState(() => readPreference('liquid-reader-theme', 'paper'));
  const [fontSize, setFontSize] = useState(() => Number(readPreference('liquid-reader-font', String(INITIAL_FONT_SIZE))) || INITIAL_FONT_SIZE);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [ocrLanguage, setOcrLanguage] = useState(() => readPreference('liquid-reader-ocr-language', 'eng'));
  const [sheet, setSheet] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const [pageContent, setPageContent] = useState(null);
  const [pageContentLoading, setPageContentLoading] = useState(false);
  const [pageContentError, setPageContentError] = useState('');
  const [ocrProgress, setOcrProgress] = useState(null);
  const [forceOcrRequest, setForceOcrRequest] = useState(null);
  const forceOcrId = useRef(0);
  const consumedOcrRequest = useRef(0);
  const [fullScan, setFullScan] = useState(null);
  const fullScanCancelled = useRef(false);
  const fullScanRunId = useRef(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchProgress, setSearchProgress] = useState(null);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const searchCancelled = useRef(false);
  const searchRunId = useRef(0);

  const fileInputRef = useRef(null);
  const pdfRef = useRef(null);
  const storedDocumentRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [stageWidth, setStageWidth] = useState(800);
  const [renderingPage, setRenderingPage] = useState(false);
  const toastTimer = useRef(null);

  const pageCount = pdfDocument?.numPages || activeDocument?.pageCount || 1;
  const isBookmarked = Boolean(activeDocument?.bookmarks?.includes(pageNumber));
  const activeLanguage = OCR_LANGUAGES.find((language) => language.id === ocrLanguage) || OCR_LANGUAGES[0];
  const blocks = useMemo(() => contentToBlocks(pageContent), [pageContent]);

  const showToast = useCallback((message, kind = 'info') => {
    setToast({ message, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  useEffect(() => {
    const onInstallAvailable = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onInstallAvailable);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallAvailable);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    listDocuments()
      .then((items) => { if (alive) setDocuments(items); })
      .catch((error) => {
        console.error('Could not read the local library.', error);
        if (alive) showToast('Your local library could not be opened. Check device storage.', 'error');
      })
      .finally(() => { if (alive) setLibraryLoading(false); });
    return () => { alive = false; };
  }, [showToast]);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    pdfRef.current?.destroy?.();
  }, []);

  const updateActiveMetadata = useCallback(async (patch) => {
    const current = storedDocumentRef.current;
    if (!current) return;
    const next = { ...current, ...patch };
    storedDocumentRef.current = next;
    try {
      await saveDocument(next);
      const metadata = metadataOnly(next);
      setActiveDocument(metadata);
      setDocuments((items) => {
        const exists = items.some((item) => item.id === metadata.id);
        return exists
          ? items.map((item) => item.id === metadata.id ? metadata : item)
          : [metadata, ...items];
      });
    } catch (error) {
      console.error('Could not save document progress.', error);
      showToast('Could not save your reading progress on this device.', 'error');
    }
  }, [showToast]);

  const openStoredDocument = useCallback(async (source) => {
    setOpeningDocument(true);
    setMoreOpen(false);
    setSheet(null);
    try {
      const record = source?.file ? source : await getDocument(source.id);
      if (!record?.file) throw new Error('This PDF is no longer stored on this device. Import it again to continue.');
      const pdf = await openPdf(record.file);
      if (pdfRef.current) {
        try { await pdfRef.current.destroy(); } catch { /* Old document is already closed. */ }
      }
      pdfRef.current = pdf;
      const lastPage = clampPage(record.lastPage || 1, pdf.numPages);
      const storedRotation = ((Number(record.rotation) || 0) % 360 + 360) % 360;
      const enriched = {
        ...record,
        pageCount: pdf.numPages,
        lastPage,
        rotation: storedRotation,
        bookmarks: Array.isArray(record.bookmarks) ? record.bookmarks : [],
        lastOpenedAt: Date.now(),
      };
      storedDocumentRef.current = enriched;
      await saveDocument(enriched);
      setActiveDocument(metadataOnly(enriched));
      setPdfDocument(pdf);
      setPageNumber(lastPage);
      setPageInput(String(lastPage));
      setMode('original');
      setZoom(1);
      setRotation(storedRotation);
      setPageContent(null);
      setPageContentError('');
      setOcrProgress(null);
      setFullScan(null);
      setScreen('reader');
      setDocuments((items) => {
        const metadata = metadataOnly(enriched);
        return items.some((item) => item.id === metadata.id)
          ? items.map((item) => item.id === metadata.id ? metadata : item)
          : [metadata, ...items];
      });
    } catch (error) {
      console.error('Could not open PDF.', error);
      showToast(error?.message || 'This PDF could not be opened.', 'error');
    } finally {
      setOpeningDocument(false);
    }
  }, [showToast]);

  const importFile = useCallback(async (file, extra = {}) => {
    if (!file) return;
    const looksLikePdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
    if (!looksLikePdf) {
      showToast('Please choose a PDF file.', 'error');
      return;
    }
    setFileBusy(true);
    try {
      const record = {
        id: makeId(),
        name: file.name || 'Untitled.pdf',
        size: file.size,
        type: 'application/pdf',
        file,
        addedAt: Date.now(),
        lastOpenedAt: Date.now(),
        lastPage: 1,
        pageCount: null,
        progress: 0,
        bookmarks: [],
        ...extra,
      };
      await saveDocument(record);
      const metadata = metadataOnly(record);
      setDocuments((items) => [metadata, ...items.filter((item) => item.id !== metadata.id)]);
      await openStoredDocument(record);
    } catch (error) {
      console.error('Could not add PDF to the local library.', error);
      showToast(error?.name === 'QuotaExceededError'
        ? 'There is not enough local storage for this PDF. Remove a document and try again.'
        : 'This PDF could not be saved on your device.', 'error');
    } finally {
      setFileBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [openStoredDocument, showToast]);

  const importSample = useCallback(async () => {
    const savedSample = documents.find((document) => document.isSample);
    if (savedSample) {
      await openStoredDocument(savedSample);
      return;
    }
    setFileBusy(true);
    try {
      const url = new URL('samples/liquid-guide.pdf', document.baseURI);
      const response = await fetch(url);
      if (!response.ok) throw new Error('The sample reader guide could not be loaded.');
      const blob = await response.blob();
      const file = new File([blob], 'Liquid PDF field guide.pdf', { type: 'application/pdf' });
      await importFile(file, { isSample: true });
    } catch (error) {
      console.error('Could not load the sample PDF.', error);
      showToast('The sample PDF could not be opened right now.', 'error');
    } finally {
      setFileBusy(false);
    }
  }, [documents, importFile, openStoredDocument, showToast]);

  const closeReader = useCallback(async () => {
    fullScanCancelled.current = true;
    fullScanRunId.current += 1;
    searchCancelled.current = true;
    searchRunId.current += 1;
    setSearching(false);
    setSearchProgress(null);
    setMoreOpen(false);
    setSheet(null);
    setMode('original');
    setRotation(0);
    setPageContent(null);
    setScreen('library');
    const current = pdfRef.current;
    pdfRef.current = null;
    setPdfDocument(null);
    storedDocumentRef.current = null;
    setActiveDocument(null);
    if (current) {
      try { await current.destroy(); } catch { /* Ignore close races while a canvas render is ending. */ }
    }
  }, []);

  const goToPage = useCallback((nextPage) => {
    const page = clampPage(nextPage, pageCount);
    setPageNumber(page);
    setPageInput(String(page));
    const progress = pageCount > 1 ? (page - 1) / (pageCount - 1) : 1;
    updateActiveMetadata({ lastPage: page, progress, pageCount, lastOpenedAt: Date.now() });
  }, [pageCount, updateActiveMetadata]);

  const toggleBookmark = useCallback(() => {
    if (!activeDocument) return;
    const existing = activeDocument.bookmarks || [];
    const next = isBookmarked
      ? existing.filter((page) => page !== pageNumber)
      : [...existing, pageNumber].sort((a, b) => a - b);
    updateActiveMetadata({ bookmarks: next });
    showToast(isBookmarked ? 'Bookmark removed.' : `Page ${pageNumber} bookmarked.`, 'success');
  }, [activeDocument, isBookmarked, pageNumber, showToast, updateActiveMetadata]);

  const rotateDocument = useCallback(() => {
    const nextRotation = (rotation + 90) % 360;
    setRotation(nextRotation);
    updateActiveMetadata({ rotation: nextRotation });
  }, [rotation, updateActiveMetadata]);

  const setLanguage = useCallback((language) => {
    setOcrLanguage(language);
    savePreference('liquid-reader-ocr-language', language);
    setSheet(null);
    showToast(`OCR language set to ${OCR_LANGUAGES.find((item) => item.id === language)?.label || language}.`);
  }, [showToast]);

  useEffect(() => {
    if (!pdfDocument || screen !== 'reader' || mode !== 'liquid' || !activeDocument?.id) return undefined;
    let alive = true;
    const request = forceOcrRequest;
    const forceOcr = Boolean(request && request.page === pageNumber && request.id !== consumedOcrRequest.current);
    if (forceOcr && request) consumedOcrRequest.current = request.id;
    setPageContent(null);
    setPageContentError('');
    setPageContentLoading(true);
    setOcrProgress(null);
    preparePageContent(pdfDocument, activeDocument.id, pageNumber, ocrLanguage, {
      forceOcr,
      rotation,
      onProgress: (progress) => {
        if (alive) setOcrProgress(progress);
      },
    })
      .then((content) => { if (alive) setPageContent(content); })
      .catch((error) => {
        console.error('Could not prepare liquid text.', error);
        if (alive) setPageContentError('This page could not be converted. Try scanning it again or view the original page.');
      })
      .finally(() => {
        if (alive) {
          setPageContentLoading(false);
          setOcrProgress(null);
        }
      });
    return () => { alive = false; };
  }, [activeDocument?.id, forceOcrRequest, mode, ocrLanguage, pageNumber, pdfDocument, rotation, screen]);

  useEffect(() => {
    if (!stageRef.current || screen !== 'reader') return undefined;
    const element = stageRef.current;
    const updateWidth = () => setStageWidth(element.clientWidth || window.innerWidth);
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(element);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [screen]);

  useEffect(() => {
    if (!pdfDocument || screen !== 'reader' || mode !== 'original' || !canvasRef.current) return undefined;
    let alive = true;
    let task;
    setRenderingPage(true);
    pdfDocument.getPage(pageNumber)
      .then((page) => {
        if (!alive || !canvasRef.current) return null;
        task = renderPage(page, canvasRef.current, { width: stageWidth - 48, zoom, maxScale: 1.05, rotation });
        return task.promise;
      })
      .then(() => { if (alive) setRenderingPage(false); })
      .catch((error) => {
        if (error?.name !== 'RenderingCancelledException') console.error('Could not render PDF page.', error);
        if (alive) setRenderingPage(false);
      });
    return () => {
      alive = false;
      try { task?.cancel(); } catch { /* No active render task. */ }
    };
  }, [mode, pageNumber, pdfDocument, rotation, screen, stageWidth, zoom]);

  useEffect(() => {
    if (!pdfDocument || screen !== 'reader') return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSheet(null);
        setMoreOpen(false);
        searchCancelled.current = true;
        searchRunId.current += 1;
        setSearching(false);
        setSearchProgress(null);
        return;
      }
      if (sheet || moreOpen) return;
      const targetTag = event.target?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        goToPage(pageNumber + 1);
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        goToPage(pageNumber - 1);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setSheet('search');
      }
      if (event.key === 'Escape') {
        setSheet(null);
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPage, moreOpen, pageNumber, pdfDocument, screen, sheet]);

  const startSearch = useCallback(async () => {
    const query = searchQuery.trim();
    if (!query || !pdfDocument || !activeDocument) return;
    const runId = ++searchRunId.current;
    searchCancelled.current = false;
    setHasSearched(true);
    setSearching(true);
    setSearchResults([]);
    setSearchProgress({ current: 0, total: pdfDocument.numPages, status: 'Looking through your document' });
    const found = [];
    const isCurrentRun = () => runId === searchRunId.current && !searchCancelled.current;
    try {
      for (let page = 1; page <= pdfDocument.numPages; page += 1) {
        if (!isCurrentRun()) break;
        setSearchProgress({ current: page, total: pdfDocument.numPages, status: `Reading page ${page} of ${pdfDocument.numPages}` });
        const content = await preparePageContent(pdfDocument, activeDocument.id, page, ocrLanguage, {
          rotation,
          onProgress: (progress) => {
            if (isCurrentRun()) {
              setSearchProgress({ current: page, total: pdfDocument.numPages, status: progress.status || `Reading page ${page}` });
            }
          },
        });
        if (!isCurrentRun()) break;
        if (content.text?.toLocaleLowerCase().includes(query.toLocaleLowerCase())) {
          found.push({ page, excerpt: excerptAround(content.text, query) });
          setSearchResults([...found]);
        }
      }
    } catch (error) {
      console.error('Search failed.', error);
      if (isCurrentRun()) showToast('Search stopped because a page could not be read.', 'error');
    } finally {
      if (runId === searchRunId.current) {
        setSearching(false);
        setSearchProgress(null);
      }
    }
  }, [activeDocument, ocrLanguage, pdfDocument, rotation, searchQuery, showToast]);

  const cancelSearch = useCallback(() => {
    searchCancelled.current = true;
    searchRunId.current += 1;
    setSearching(false);
    setSearchProgress(null);
  }, []);

  const startFullScan = useCallback(async () => {
    if (!pdfDocument || !activeDocument) return;
    const runId = ++fullScanRunId.current;
    const isCurrentRun = () => runId === fullScanRunId.current && !fullScanCancelled.current;
    fullScanCancelled.current = false;
    setMoreOpen(false);
    setFullScan({ active: true, done: 0, total: pdfDocument.numPages, page: 1, progress: 0, status: 'Getting ready' });
    try {
      for (let page = 1; page <= pdfDocument.numPages; page += 1) {
        if (!isCurrentRun()) break;
        setFullScan({ active: true, done: page - 1, total: pdfDocument.numPages, page, progress: 0.02, status: `Preparing page ${page}` });
        await preparePageContent(pdfDocument, activeDocument.id, page, ocrLanguage, {
          rotation,
          onProgress: (update) => {
            if (isCurrentRun()) {
              setFullScan({ active: true, done: page - 1, total: pdfDocument.numPages, page, progress: update.progress || 0.1, status: update.status || `Reading page ${page}` });
            }
          },
        });
        if (isCurrentRun()) {
          setFullScan({ active: true, done: page, total: pdfDocument.numPages, page, progress: 1, status: `Page ${page} ready` });
        }
      }
      if (runId !== fullScanRunId.current) return;
      if (fullScanCancelled.current) {
        setFullScan({ active: false, cancelled: true, done: 0, total: pdfDocument.numPages, page: 0, progress: 0, status: 'Scan paused' });
        showToast('Document scan paused. Completed pages are saved.', 'info');
      } else {
        setFullScan({ active: false, done: pdfDocument.numPages, total: pdfDocument.numPages, page: pdfDocument.numPages, progress: 1, status: 'All pages are ready' });
        showToast('Liquid text is ready across the whole document.', 'success');
      }
    } catch (error) {
      console.error('Full-document scan failed.', error);
      if (runId === fullScanRunId.current) {
        setFullScan({ active: false, error: true, done: 0, total: pdfDocument.numPages, page: 0, progress: 0, status: 'Scan could not finish' });
        showToast('The document scan could not finish. Try again when you have more time.', 'error');
      }
    }
  }, [activeDocument, ocrLanguage, pdfDocument, rotation, showToast]);

  const requestFullScanCancel = useCallback(() => {
    fullScanCancelled.current = true;
  }, []);

  const requestPageRescan = useCallback(() => {
    forceOcrId.current += 1;
    setForceOcrRequest({ page: pageNumber, id: forceOcrId.current });
    setMode('liquid');
    setMoreOpen(false);
  }, [pageNumber]);

  const copyCurrentText = useCallback(async () => {
    setMoreOpen(false);
    if (!pageContent?.text) {
      showToast('There is no text on this page to copy yet.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(pageContent.text);
      showToast('Page text copied to the clipboard.', 'success');
    } catch {
      showToast('Clipboard access is not available here.', 'error');
    }
  }, [pageContent, showToast]);

  const shareCurrentPage = useCallback(async () => {
    const text = pageContent?.text;
    if (!text) {
      showToast('Switch to Liquid mode first to share the page text.', 'info');
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ title: activeDocument?.name || 'Liquid PDF', text });
      } else {
        await navigator.clipboard.writeText(text);
        showToast('Page text copied so you can share it.', 'success');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') showToast('Sharing is not available right now.', 'error');
    }
  }, [activeDocument, pageContent, showToast]);

  const choosePageFromSheet = useCallback((page) => {
    goToPage(page);
    setSheet(null);
  }, [goToPage]);

  const handleDeleteDocument = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await removeDocument(deleteTarget.id);
      setDocuments((items) => items.filter((item) => item.id !== deleteTarget.id));
      showToast(`Removed “${deleteTarget.name}” from this device.`, 'success');
    } catch (error) {
      console.error('Could not remove PDF.', error);
      showToast('This PDF could not be removed.', 'error');
    } finally {
      setDeleteTarget(null);
    }
  }, [deleteTarget, showToast]);

  const onFilePicked = (event) => {
    const file = event.target.files?.[0];
    if (file) importFile(file);
    event.target.value = '';
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDraggingFile(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) importFile(file);
  };

  const openPicker = () => fileInputRef.current?.click();
  const installPwa = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') showToast('Liquid PDF was added to your home screen.', 'success');
    } catch {
      showToast('Use your browser menu to install Liquid PDF.', 'info');
    } finally {
      setInstallPrompt(null);
    }
  };

  return (
    <div className="app-root">
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept="application/pdf,.pdf"
        onChange={onFilePicked}
        aria-label="Choose a PDF"
      />

      {screen === 'library' ? (
        <LibraryView
          documents={documents}
          loading={libraryLoading}
          busy={fileBusy}
          installable={Boolean(installPrompt)}
          onInstall={installPwa}
          onImport={openPicker}
          onDemo={importSample}
          onOpen={openStoredDocument}
          onDelete={setDeleteTarget}
          dragging={draggingFile}
          onDragEnter={(event) => {
            if (Array.from(event.dataTransfer?.types || []).includes('Files')) setDraggingFile(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDraggingFile(false);
          }}
          onDrop={handleDrop}
        />
      ) : (
        <ReaderView
          document={activeDocument}
          pageNumber={pageNumber}
          pageCount={pageCount}
          pageInput={pageInput}
          setPageInput={setPageInput}
          onJump={(value) => goToPage(value)}
          onBack={closeReader}
          mode={mode}
          setMode={setMode}
          readerTheme={readerTheme}
          setReaderTheme={(theme) => {
            setReaderTheme(theme);
            savePreference('liquid-reader-theme', theme);
          }}
          fontSize={fontSize}
          setFontSize={(size) => {
            const next = Math.max(15, Math.min(28, size));
            setFontSize(next);
            savePreference('liquid-reader-font', String(next));
          }}
          zoom={zoom}
          setZoom={(value) => setZoom(Math.max(PAGE_ZOOM_MIN, Math.min(PAGE_ZOOM_MAX, value)))}
          rotation={rotation}
          onRotate={rotateDocument}
          pageContent={pageContent}
          blocks={blocks}
          contentLoading={pageContentLoading}
          contentError={pageContentError}
          ocrProgress={ocrProgress}
          rendering={renderingPage}
          canvasRef={canvasRef}
          stageRef={stageRef}
          isBookmarked={isBookmarked}
          onToggleBookmark={toggleBookmark}
          moreOpen={moreOpen}
          setMoreOpen={setMoreOpen}
          onOpenSearch={() => { setSearchQuery(''); setSearchResults([]); setHasSearched(false); setSheet('search'); }}
          onOpenBookmarks={() => setSheet('bookmarks')}
          onOpenLanguages={() => setSheet('language')}
          onScanAll={startFullScan}
          onCancelScan={requestFullScanCancel}
          onRescan={requestPageRescan}
          onCopyText={copyCurrentText}
          onShare={shareCurrentPage}
          fullScan={fullScan}
          language={activeLanguage}
        />
      )}

      {openingDocument && (
        <div className="opening-overlay" role="status" aria-live="polite">
          <div className="opening-card">
            <span className="opening-logo"><BookOpen size={23} /></span>
            <LoaderCircle className="spin" size={20} />
            <div>
              <strong>Opening your PDF</strong>
              <span>Loading it from this device…</span>
            </div>
          </div>
        </div>
      )}

      {sheet === 'search' && (
        <SearchSheet
          query={searchQuery}
          setQuery={(value) => { setSearchQuery(value); setHasSearched(false); setSearchResults([]); }}
          hasSearched={hasSearched}
          onClose={() => { cancelSearch(); setSheet(null); }}
          onSearch={startSearch}
          onCancel={cancelSearch}
          searching={searching}
          progress={searchProgress}
          results={searchResults}
          onChoose={(page) => { choosePageFromSheet(page); setSheet(null); }}
        />
      )}

      {sheet === 'language' && (
        <LanguageSheet selected={ocrLanguage} onClose={() => setSheet(null)} onSelect={setLanguage} />
      )}

      {sheet === 'bookmarks' && (
        <BookmarksSheet
          pages={activeDocument?.bookmarks || []}
          currentPage={pageNumber}
          onClose={() => setSheet(null)}
          onChoose={choosePageFromSheet}
          onAddCurrent={() => { toggleBookmark(); setSheet(null); }}
        />
      )}

      {deleteTarget && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteTarget(null); }}>
          <section className="dialog delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
            <button className="icon-button dialog-close" onClick={() => setDeleteTarget(null)} aria-label="Close"><X size={18} /></button>
            <span className="dialog-icon danger"><Trash2 size={20} /></span>
            <h2 id="delete-title">Remove this PDF?</h2>
            <p><strong>{deleteTarget.name}</strong> and its saved reading position will be removed from this device.</p>
            <div className="dialog-actions">
              <button className="button button-quiet" onClick={() => setDeleteTarget(null)}>Keep document</button>
              <button className="button button-danger" onClick={handleDeleteDocument}>Remove PDF</button>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
          {toast.kind === 'success' ? <Check size={17} /> : toast.kind === 'error' ? <X size={17} /> : <Sparkles size={17} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

function Brand({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-mark"><BookOpen size={20} strokeWidth={2.2} /></span>
      <span className="brand-name">liquid<span>pdf</span></span>
    </div>
  );
}

function LibraryView({ documents, loading, busy, installable, onInstall, onImport, onDemo, onOpen, onDelete, dragging, onDragEnter, onDragOver, onDragLeave, onDrop }) {
  return (
    <main
      className={`library-screen ${dragging ? 'is-dragging' : ''}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="library-glow library-glow-one" />
      <div className="library-glow library-glow-two" />
      <div className="library-container">
        <header className="library-header">
          <Brand />
          <div className="header-right">
            <span className="privacy-pill"><LockKeyhole size={13} /> PRIVATE BY DESIGN</span>
            {installable && <button className="install-app-button" onClick={onInstall}><Download size={14} /> Install app</button>}
            <button className="button button-primary header-import" onClick={onImport} disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={17} /> : <FilePlus2 size={17} />}
              <span>{busy ? 'Adding…' : 'Add PDF'}</span>
            </button>
          </div>
        </header>

        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> THE PDF READER THAT FLOWS WITH YOU</div>
            <h1>Read beyond<br />the <em>page.</em></h1>
            <p>Turn fixed pages into a reading space that feels like yours. Even a scan can find its flow.</p>
            <div className="hero-actions">
              <button className="button button-primary button-large" onClick={onImport} disabled={busy}>
                <Upload size={18} /> Choose a PDF <ArrowRight size={16} className="button-arrow" />
              </button>
              <button className="button button-ghost button-large" onClick={onDemo} disabled={busy}>
                <span className="sample-play"><BookOpen size={15} /></span> Try the sample
              </button>
            </div>
            <div className="hero-trust"><LockKeyhole size={14} /><span>On-device OCR</span><i /> <span>No uploads. Ever.</span></div>
          </div>

          <div className="hero-art" aria-hidden="true">
            <div className="art-orbit orbit-one" />
            <div className="art-orbit orbit-two" />
            <div className="floating-note note-top"><span className="note-spark"><Sparkles size={13} /></span><span>SCAN → TEXT</span></div>
            <div className="book-card back-card"><span /><span /><span /></div>
            <div className="book-card front-card">
              <div className="paper-kicker">A NEW WAY TO READ</div>
              <div className="paper-title">Words<br />without<br /><span>boundaries.</span></div>
              <div className="paper-lines"><i /><i /><i /><i /></div>
              <div className="paper-foot"><span>LIQUID PDF</span><span>01 — 03</span></div>
            </div>
            <div className="floating-note note-bottom"><span className="tiny-signal" /> LIQUID MODE <ArrowRight size={12} /></div>
            <div className="art-dots" />
          </div>
        </section>

        <section className="library-section">
          <div className="section-heading">
            <div>
              <div className="section-overline">YOUR READING SPACE</div>
              <h2>{documents.length ? 'Pick up where you left off.' : 'Your library, your pace.'}</h2>
            </div>
            <div className="library-count"><span className="count-number">{String(documents.length).padStart(2, '0')}</span><span>{documents.length === 1 ? 'PDF SAVED' : 'PDFS SAVED'}</span></div>
          </div>

          {loading ? (
            <div className="library-loading"><LoaderCircle className="spin" size={20} /><span>Opening your local library…</span></div>
          ) : documents.length ? (
            <div className="document-grid">
              {documents.map((document, index) => (
                <DocumentCard key={document.id} document={document} index={index} onOpen={onOpen} onDelete={onDelete} />
              ))}
              <button className="add-card" onClick={onImport} disabled={busy}>
                <span className="add-card-icon"><Plus size={20} /></span>
                <span><strong>Add another PDF</strong><small>Pick a file from your device</small></span>
              </button>
            </div>
          ) : (
            <div className="empty-library">
              <div className="empty-art" aria-hidden="true">
                <div className="empty-page empty-page-back" />
                <div className="empty-page empty-page-front"><span /><span /><span /><i /></div>
                <span className="empty-star"><Sparkles size={14} /></span>
              </div>
              <div className="empty-copy">
                <span className="empty-label">A FRESH START</span>
                <h3>No pages on your shelf. Yet.</h3>
                <p>Add any PDF from your phone. Your files stay here, and scanned pages can be read as flowing text.</p>
              </div>
              <div className="empty-actions">
                <button className="button button-primary" onClick={onImport} disabled={busy}><FolderOpen size={17} /> Browse files</button>
                <span>or</span>
                <button className="text-button" onClick={onDemo} disabled={busy}>open a sample PDF <ArrowRight size={14} /></button>
              </div>
            </div>
          )}

          <div className="feature-strip">
            <div className="feature-item"><span className="feature-icon"><ScanLine size={17} /></span><span><strong>Scans can flow, too</strong><small>OCR reads image-only pages on your phone.</small></span></div>
            <div className="feature-item"><span className="feature-icon"><LockKeyhole size={16} /></span><span><strong>Yours stays yours</strong><small>Files and extracted text stay on this device.</small></span></div>
            <div className="feature-item"><span className="feature-icon"><Type size={17} /></span><span><strong>Reading, your way</strong><small>Choose a text size and a calmer theme.</small></span></div>
          </div>
        </section>

        <footer className="library-footer"><span>LIQUID PDF <i /> MADE FOR THE WAY YOU READ</span><span>Works offline after installation</span></footer>
      </div>

      {dragging && <div className="drop-overlay"><div className="drop-card"><Upload size={26} /><strong>Drop your PDF here</strong><span>It will be saved on this device.</span></div></div>}
    </main>
  );
}

function DocumentCard({ document, index, onOpen, onDelete }) {
  const progress = Math.max(0, Math.min(100, Math.round((document.progress || 0) * 100)));
  return (
    <article className="document-card" style={{ '--card-index': index }}>
      <button className="document-card-main" onClick={() => onOpen(document)} aria-label={`Open ${document.name}`}>
        <span className={`document-cover cover-${index % 4}`}>
          <span className="cover-top"><FileText size={17} /><i>PDF</i></span>
          <span className="cover-line cover-line-long" /><span className="cover-line" /><span className="cover-line cover-line-short" />
          <span className="cover-bottom"><span>LIQUID<br />READER</span><span className="cover-page">{String(document.lastPage || 1).padStart(2, '0')}</span></span>
        </span>
        <span className="document-info">
          <span className="document-title-row"><strong title={document.name}>{document.name}</strong>{document.isSample && <span className="sample-tag">SAMPLE</span>}</span>
          <span className="document-meta">{formatFileSize(document.size)} <i /> {relativeDate(document.lastOpenedAt || document.addedAt)}</span>
          <span className="document-progress"><i style={{ width: `${progress}%` }} /></span>
          <span className="document-resume">{document.lastPage > 1 ? `Continue · page ${document.lastPage}${document.pageCount ? ` of ${document.pageCount}` : ''}` : 'Open to start reading'}<ArrowRight size={13} /></span>
        </span>
      </button>
      <button className="document-delete icon-button" onClick={() => onDelete(document)} aria-label={`Remove ${document.name}`}><Trash2 size={16} /></button>
    </article>
  );
}

function ReaderView({
  document, pageNumber, pageCount, pageInput, setPageInput, onJump, onBack,
  mode, setMode, readerTheme, setReaderTheme, fontSize, setFontSize, zoom, setZoom, rotation, onRotate,
  pageContent, blocks, contentLoading, contentError, ocrProgress, rendering,
  canvasRef, stageRef, isBookmarked, onToggleBookmark, moreOpen, setMoreOpen,
  onOpenSearch, onOpenBookmarks, onOpenLanguages, onScanAll, onCancelScan,
  onRescan, onCopyText, onShare, fullScan, language,
}) {
  const readingPercent = pageCount > 0 ? Math.round((pageNumber / pageCount) * 100) : 0;
  const scanBarPercent = fullScan?.active
    ? Math.round(((Math.max(0, fullScan.done) + Math.max(0, fullScan.progress || 0)) / Math.max(1, fullScan.total)) * 100)
    : fullScan?.done && fullScan.done === fullScan.total ? 100 : 0;

  return (
    <main className={`reader-screen reader-${readerTheme}`}>
      <header className="reader-header">
        <div className="reader-header-left">
          <button className="reader-back icon-button" onClick={onBack} aria-label="Back to library"><ArrowLeft size={19} /></button>
          <div className="reader-brand"><span className="reader-brand-mark"><BookOpen size={17} /></span><span>liquid<span>pdf</span></span></div>
          <span className="header-divider" />
          <div className="reader-document-title"><strong title={document?.name}>{document?.name || 'PDF Reader'}</strong><span>{formatFileSize(document?.size)} <i /> SAVED ON DEVICE</span></div>
        </div>
        <div className="reader-header-actions">
          <button className="icon-button" onClick={onOpenSearch} aria-label="Search document"><Search size={18} /></button>
          <button className={`icon-button bookmark-action ${isBookmarked ? 'is-active' : ''}`} onClick={onToggleBookmark} aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}><Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'none'} /></button>
          <div className="more-wrap">
            <button className={`icon-button ${moreOpen ? 'is-selected' : ''}`} onClick={() => setMoreOpen(!moreOpen)} aria-label="More reader tools"><MoreHorizontal size={20} /></button>
            {moreOpen && (
              <>
                <button className="menu-dismiss" onClick={() => setMoreOpen(false)} aria-label="Close tools menu" />
                <div className="reader-menu">
                  <div className="menu-label">PAGE TOOLS</div>
                  <button onClick={() => { setMoreOpen(false); onOpenBookmarks(); }}><Bookmark size={16} /><span>Bookmarks</span><small>{document?.bookmarks?.length || 0}</small></button>
                  <button onClick={() => { setMoreOpen(false); onOpenLanguages(); }}><Languages size={16} /><span>OCR language</span><small>{language.short}</small></button>
                  <div className="menu-rule" />
                  <button onClick={() => { setMoreOpen(false); onRescan(); }}><ScanLine size={16} /><span>Scan this page again</span></button>
                  <button onClick={onScanAll}><WandSparkles size={16} /><span>Prepare whole document</span></button>
                  <div className="menu-rule" />
                  <button onClick={onCopyText}><Copy size={16} /><span>Copy page text</span></button>
                  <button onClick={onShare}><Share2 size={16} /><span>Share page text</span></button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="reader-progress-row">
        <div className="reader-progress-label"><span>READING PROGRESS</span><strong>{String(pageNumber).padStart(2, '0')} <i>/</i> {String(pageCount).padStart(2, '0')}</strong></div>
        <div className="reader-progress-track"><i style={{ width: `${readingPercent}%` }} /></div>
      </div>

      <div className="reader-toolbar">
        <div className="mode-switch" role="tablist" aria-label="Page view">
          <button className={mode === 'original' ? 'active' : ''} role="tab" aria-selected={mode === 'original'} onClick={() => setMode('original')}><FileText size={15} /> Original</button>
          <button className={mode === 'liquid' ? 'active' : ''} role="tab" aria-selected={mode === 'liquid'} onClick={() => setMode('liquid')}><Sparkles size={15} /> Liquid <span className="liquid-dot" /></button>
        </div>
        <div className="toolbar-right">
          {mode === 'original' ? (
            <>
              <div className="zoom-control" aria-label="PDF zoom controls">
                <button className="icon-button tiny-icon" onClick={() => setZoom(zoom - 0.15)} disabled={zoom <= 0.75} aria-label="Zoom out"><ZoomOut size={15} /></button>
                <span>{Math.round(zoom * 100)}%</span>
                <button className="icon-button tiny-icon" onClick={() => setZoom(zoom + 0.15)} disabled={zoom >= 2.25} aria-label="Zoom in"><ZoomIn size={15} /></button>
              </div>
              <button className="rotate-button icon-button" onClick={onRotate} aria-label={`Rotate page clockwise, current rotation ${rotation} degrees`} title={`Rotate page (${rotation}°)`}><RotateCw size={15} /></button>
            </>
          ) : (
            <>
              <div className="font-control" aria-label="Text size controls">
                <button className="icon-button tiny-icon" onClick={() => setFontSize(fontSize - 1)} disabled={fontSize <= 15} aria-label="Decrease text size"><Minus size={15} /></button>
                <Type size={15} />
                <button className="icon-button tiny-icon" onClick={() => setFontSize(fontSize + 1)} disabled={fontSize >= 28} aria-label="Increase text size"><Plus size={15} /></button>
              </div>
              <button className="theme-toggle icon-button" onClick={() => setReaderTheme(readerTheme === 'paper' ? 'night' : 'paper')} aria-label={readerTheme === 'paper' ? 'Use dark reading theme' : 'Use light reading theme'}>
                {readerTheme === 'paper' ? <Moon size={16} /> : <Sun size={16} />}
              </button>
            </>
          )}
          <span className="toolbar-separator" />
          <button className="page-tool-button" onClick={onOpenLanguages}><Languages size={15} /><span>{language.short}</span><ChevronDown size={13} /></button>
        </div>
      </div>

      {fullScan && (fullScan.active || fullScan.done === fullScan.total || fullScan.error || fullScan.cancelled) && (
        <div className={`full-scan-banner ${fullScan.active ? 'scan-is-active' : 'scan-is-done'}`}>
          <span className="scan-banner-icon">{fullScan.active ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}</span>
          <div className="scan-banner-copy"><strong>{fullScan.active ? 'Preparing liquid text' : fullScan.status}</strong><span>{fullScan.active ? `Page ${fullScan.page} of ${fullScan.total} · ${fullScan.status}` : fullScan.cancelled ? 'Ready pages stay saved for next time.' : fullScan.done === fullScan.total ? 'You can now move through the whole document in Liquid mode.' : 'Try again from page tools.'}</span></div>
          {fullScan.active ? <button className="scan-cancel" onClick={onCancelScan}>Pause</button> : <span className="scan-banner-percent">{fullScan.done === fullScan.total ? '100%' : ''}</span>}
          <div className="scan-banner-progress"><i style={{ width: `${scanBarPercent}%` }} /></div>
        </div>
      )}

      <section className={`reader-stage ${mode === 'liquid' ? 'stage-liquid' : 'stage-original'}`} ref={stageRef}>
        {mode === 'original' ? (
          <div className="original-page-wrap">
            {rendering && <div className="rendering-indicator"><LoaderCircle className="spin" size={16} /> Rendering page</div>}
            <div className={`pdf-page-frame ${rendering ? 'is-rendering' : ''}`}>
              <canvas ref={canvasRef} aria-label={`Original PDF page ${pageNumber}`} />
            </div>
          </div>
        ) : (
          <div className="liquid-reading-wrap">
            <article className="liquid-page" aria-label={`Reflowed text for page ${pageNumber}`}>
              <header className="liquid-page-heading">
                <div><span className="liquid-page-kicker">LIQUID READING <i /></span><span className="liquid-page-number">PAGE {String(pageNumber).padStart(2, '0')}</span></div>
                <span className={`source-badge ${pageContent?.source === 'ocr' ? 'source-ocr' : 'source-text'}`}>
                  {contentLoading ? <LoaderCircle className="spin" size={13} /> : pageContent?.source === 'ocr' ? <ScanLine size={13} /> : <FileText size={13} />}
                  {contentLoading ? 'PREPARING' : pageContent?.source === 'ocr' ? `OCR · ${pageContent.confidence || 0}%` : pageContent ? 'TEXT LAYER' : 'NO TEXT'}
                </span>
              </header>

              {contentLoading ? (
                <div className="liquid-loading">
                  <span className="loading-orb"><LoaderCircle className="spin" size={20} /></span>
                  <strong>{ocrProgress?.status || 'Preparing this page'}</strong>
                  <span>{ocrProgress ? 'Reading locally on this device — this can take a moment.' : 'Keeping the original page close while text is arranged.'}</span>
                  {ocrProgress && <div className="liquid-loading-track"><i style={{ width: `${Math.round((ocrProgress.progress || 0) * 100)}%` }} /></div>}
                </div>
              ) : contentError ? (
                <div className="liquid-empty-state">
                  <span className="empty-scan-icon"><ScanLine size={22} /></span>
                  <h3>Couldn’t read this page yet.</h3>
                  <p>Try scanning it again, or return to the original view. Your PDF has not been changed.</p>
                  <button className="button button-primary" onClick={onRescan}><ScanLine size={16} /> Scan this page</button>
                </div>
              ) : blocks.length ? (
                <div className="reflowed-copy" style={{ '--reader-font-size': `${fontSize}px` }}>
                  {blocks.map((block, index) => block.type === 'heading'
                    ? <h2 key={`${index}-${block.text.slice(0, 16)}`} dir="auto">{block.text}</h2>
                    : <p key={`${index}-${block.text.slice(0, 16)}`} dir="auto">{block.text}</p>)}
                  <div className="liquid-endnote"><span /> END OF PAGE {String(pageNumber).padStart(2, '0')} <span /></div>
                </div>
              ) : (
                <div className="liquid-empty-state">
                  <span className="empty-scan-icon"><ScanLine size={22} /></span>
                  <h3>No readable text found.</h3>
                  <p>This page may be blank, handwritten, or very faint. Run OCR again with another language or use the original view.</p>
                  <button className="button button-primary" onClick={onRescan}><ScanLine size={16} /> Scan this page</button>
                </div>
              )}
            </article>
            {pageContent?.source === 'ocr' && pageContent.confidence > 0 && pageContent.confidence < 65 && !contentLoading && (
              <div className="ocr-quality-note"><ScanLine size={14} /><span>Some words may need a second look. Try a different OCR language or view the original scan.</span></div>
            )}
          </div>
        )}
      </section>

      <footer className="reader-footer">
        <div className="footer-reading-status">
          {mode === 'liquid' ? <><span className="footer-status-dot" /><span>{pageContent?.source === 'ocr' ? 'ON-DEVICE OCR' : 'REFLOWED TEXT'}</span></> : <><span className="footer-status-dot status-original" /><span>ORIGINAL PDF</span></>}
        </div>
        <div className="page-navigation">
          <button className="page-nav-button" onClick={() => onJump(pageNumber - 1)} disabled={pageNumber <= 1} aria-label="Previous page"><ChevronLeft size={20} /><span>Prev</span></button>
          <label className="page-count-input"><input aria-label="Current page" value={pageInput} inputMode="numeric" onChange={(event) => setPageInput(event.target.value.replace(/[^0-9]/g, ''))} onBlur={() => onJump(pageInput)} onKeyDown={(event) => { if (event.key === 'Enter') { onJump(pageInput); event.currentTarget.blur(); } }} /><span>of {pageCount}</span></label>
          <button className="page-nav-button" onClick={() => onJump(pageNumber + 1)} disabled={pageNumber >= pageCount} aria-label="Next page"><span>Next</span><ChevronRight size={20} /></button>
        </div>
        <div className="footer-bookmark-status">{isBookmarked ? <><Bookmark size={14} fill="currentColor" /> SAVED PAGE</> : <span>{readingPercent}% READ</span>}</div>
      </footer>
    </main>
  );
}

function SearchSheet({ query, setQuery, hasSearched, onClose, onSearch, onCancel, searching, progress, results, onChoose }) {
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog search-dialog" role="dialog" aria-modal="true" aria-labelledby="search-title">
        <header className="dialog-header"><div><span className="dialog-kicker">FIND IN THIS PDF</span><h2 id="search-title">Search your document</h2></div><button className="icon-button" onClick={onClose} aria-label="Close search"><X size={19} /></button></header>
        <form className="search-form" onSubmit={(event) => { event.preventDefault(); onSearch(); }}>
          <Search size={18} />
          <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Words, phrases, or a name…" aria-label="Search words" />
          <button type="submit" className="button button-primary" disabled={!query.trim() || searching}>{searching ? <LoaderCircle className="spin" size={16} /> : 'Search'}</button>
        </form>
        {searching && (
          <div className="search-progress">
            <div><LoaderCircle className="spin" size={15} /><span>{progress?.status || 'Searching'}</span><strong>{progress?.current || 0}/{progress?.total || 0}</strong></div>
            <div className="search-progress-track"><i style={{ width: `${progress?.total ? (progress.current / progress.total) * 100 : 0}%` }} /></div>
            <button className="text-button" onClick={onCancel}>Pause search</button>
          </div>
        )}
        {!searching && results.length > 0 && (
          <div className="search-results"><div className="search-result-count">{results.length} {results.length === 1 ? 'MATCH' : 'MATCHES'}</div>
            {results.map((result) => (
              <button className="search-result" key={result.page} onClick={() => onChoose(result.page)}>
                <span className="search-result-page">{String(result.page).padStart(2, '0')}</span><span className="search-result-copy"><strong>Page {result.page}</strong><small>{result.excerpt}</small></span><ArrowRight size={16} />
              </button>
            ))}
          </div>
        )}
        {!searching && query.trim() && !results.length && (hasSearched
          ? <div className="search-empty"><Search size={18} /><span>No matches for “{query.trim()}”.</span><small>Scanned pages are included; try another word or OCR language.</small></div>
          : <div className="search-empty"><Search size={18} /><span>Search every page, including scanned pages.</span><small>OCR may take a little longer the first time.</small></div>)}
        {!searching && !query.trim() && <div className="search-hint"><ScanLine size={15} /><span>Scanned pages are searched with the same on-device OCR as Liquid mode.</span></div>}
      </section>
    </div>
  );
}

function LanguageSheet({ selected, onClose, onSelect }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog language-dialog" role="dialog" aria-modal="true" aria-labelledby="language-title">
        <header className="dialog-header"><div><span className="dialog-kicker">ON-DEVICE OCR</span><h2 id="language-title">Choose page language</h2></div><button className="icon-button" onClick={onClose} aria-label="Close language settings"><X size={19} /></button></header>
        <p className="dialog-intro">Pick the language printed on scanned pages. Models are bundled with the app and work offline.</p>
        <div className="language-list">
          {OCR_LANGUAGES.map((language) => (
            <button className={`language-option ${selected === language.id ? 'selected' : ''}`} key={language.id} onClick={() => onSelect(language.id)}>
              <span className="language-code">{language.short}</span><span className="language-name"><strong>{language.label}</strong><small>{language.note}</small></span><span className="language-check">{selected === language.id && <Check size={16} />}</span>
            </button>
          ))}
        </div>
        <div className="privacy-note"><LockKeyhole size={15} /><span>Pages are read on this device. No document data is uploaded.</span></div>
      </section>
    </div>
  );
}

function BookmarksSheet({ pages, currentPage, onClose, onChoose, onAddCurrent }) {
  const sorted = [...pages].sort((a, b) => a - b);
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog bookmarks-dialog" role="dialog" aria-modal="true" aria-labelledby="bookmarks-title">
        <header className="dialog-header"><div><span className="dialog-kicker">YOUR READING MARKS</span><h2 id="bookmarks-title">Bookmarks</h2></div><button className="icon-button" onClick={onClose} aria-label="Close bookmarks"><X size={19} /></button></header>
        <button className="add-bookmark-row" onClick={onAddCurrent}><span className="add-bookmark-icon"><Bookmark size={16} /></span><span><strong>{sorted.includes(currentPage) ? 'Remove this bookmark' : 'Bookmark this page'}</strong><small>Page {currentPage}</small></span><Plus size={17} /></button>
        <div className="bookmark-list">
          {sorted.length ? sorted.map((page) => (
            <button className="bookmark-row" key={page} onClick={() => onChoose(page)}><span className="bookmark-number">{String(page).padStart(2, '0')}</span><span><strong>Page {page}</strong><small>{page === currentPage ? 'You are here' : 'Saved for later'}</small></span><ArrowRight size={15} /></button>
          )) : <div className="bookmarks-empty"><Bookmark size={19} /><span>No bookmarks yet.</span><small>Mark an important page to find it again.</small></div>}
        </div>
      </section>
    </div>
  );
}
