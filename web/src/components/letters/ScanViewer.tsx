import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { getToken } from '../../lib/api';
import { loadPdfJs } from '../../lib/scanPrep';
import { toPersianDigits } from '../../lib/jalali';
import { saveFile } from '../../lib/letterExport';

const auth = () => ({ Authorization: `Bearer ${getToken() || ''}` });
const thumbCache = new Map<string, string>();

/** The small picture of a letter's scan (loaded when it scrolls into view, kept in memory). */
export const ScanThumb: React.FC<{ id: string; fid: string; has: boolean }> = ({ id, fid, has }) => {
  const key = id + ':' + fid;
  const [src, setSrc] = useState(thumbCache.get(key) || '');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!has || src) return;
    const el = ref.current;
    let dead = false;
    const go = () => fetch(`/api/inletters/${encodeURIComponent(id)}/file?kind=thumb&fid=${encodeURIComponent(fid)}`, { headers: auth() }).then((r) => (r.ok ? r.blob() : null)).then((b) => {
      if (!b || dead) return;
      const u = URL.createObjectURL(b); thumbCache.set(key, u); setSrc(u);
    }).catch(() => {});
    if (!el || typeof IntersectionObserver === 'undefined') { go(); return; }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => { dead = true; io.disconnect(); };
  }, [id, fid, key, has, src]);
  return (
    <div ref={ref} className="w-16 h-20 sm:w-20 sm:h-24 shrink-0 rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] overflow-hidden flex items-center justify-center" data-in-thumb>
      {src ? <img src={src} alt="" className="w-full h-full object-cover object-top" draggable={false} /> : <span className="text-[9px] font-black text-[#B9A59C]">{has ? '…' : 'بدون اسکن'}</span>}
    </div>
  );
};

const PdfPages: React.FC<{ blob: Blob }> = ({ blob }) => {
  const host = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [err, setErr] = useState('');
  const docRef = useRef<import('pdfjs-dist').PDFDocumentProxy | null>(null);
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const lib = await loadPdfJs();
        const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
        if (dead) { doc.destroy(); return; }
        docRef.current = doc; setN(doc.numPages);
      } catch { setErr('این PDF باز نشد؛ دکمهٔ دریافت را بزنید.'); }
    })();
    return () => { dead = true; docRef.current?.destroy(); docRef.current = null; };
  }, [blob]);
  useEffect(() => {
    const doc = docRef.current;
    const root = host.current;
    if (!doc || !root || !n) return;
    const done = new Set<string>();
    const width = Math.min(root.clientWidth, 980) * zoom;
    const io = new IntersectionObserver((es) => es.forEach(async (e) => {
      if (!e.isIntersecting) return;
      const c = e.target as HTMLCanvasElement;
      const i = Number(c.dataset.page);
      const key = i + ':' + zoom;
      if (done.has(key)) return;
      done.add(key);
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale: (width / v1.width) * dpr });
      c.width = vp.width; c.height = vp.height;
      c.style.width = width + 'px'; c.style.height = (vp.height / dpr) + 'px';
      await page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
    }), { root, rootMargin: '600px' });
    root.querySelectorAll('canvas').forEach((c) => { (c as HTMLCanvasElement).style.width = width + 'px'; (c as HTMLCanvasElement).style.height = width * 1.414 + 'px'; io.observe(c); });
    return () => io.disconnect();
  }, [n, zoom]);
  return (
    <>
      <div className="flex items-center gap-1.5 px-3 py-1.5">
        <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer" aria-label="کوچک‌تر"><ZoomOut className="w-4 h-4" /></button>
        <span className="text-[11px] font-black text-white/80 w-10 text-center">{toPersianDigits(Math.round(zoom * 100))}٪</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer" aria-label="بزرگ‌تر"><ZoomIn className="w-4 h-4" /></button>
        {n > 0 && <span className="text-[11px] font-bold text-white/70 mr-2">{toPersianDigits(n)} صفحه</span>}
      </div>
      <div ref={host} className="flex-1 overflow-auto px-2 pb-6 space-y-3 text-center" style={{ overscrollBehavior: 'contain' }}>
        {err ? <div className="text-white text-xs font-bold py-10">{err}</div> : n === 0 ? <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 text-white animate-spin" /></div> :
          Array.from({ length: n }, (_, i) => <canvas key={i + ':' + zoom} data-page={i + 1} className="bg-white rounded-lg shadow-2xl inline-block" />)}
      </div>
    </>
  );
};

/** The full-screen viewer of a scan: a picture or the pages of a PDF, drawn only when they come into view. */
export const ScanViewer: React.FC<{ id: string; fid: string; title: string; fileName?: string; type?: string; onClose: () => void }> = ({ id, fid, title, fileName, type, onClose }) => {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const isPdf = type === 'application/pdf' || /\.pdf$/i.test(fileName || '');
  useEffect(() => {
    let dead = false; let u = '';
    fetch(`/api/inletters/${encodeURIComponent(id)}/file?fid=${encodeURIComponent(fid)}`, { headers: auth() }).then(async (r) => {
      if (!r.ok) throw new Error('فایل روی سرور نیست.');
      const b = await r.blob();
      if (dead) return;
      setBlob(b);
      if (!isPdf) { u = URL.createObjectURL(b); setUrl(u); }
    }).catch((e) => setErr(e.message));
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => { dead = true; if (u) URL.revokeObjectURL(u); window.removeEventListener('keydown', key); };
  }, [id, fid, isPdf, onClose]);
  return (
    <div className="fixed inset-0 z-[90] bg-[#1a0f0c]/95 backdrop-blur-sm flex flex-col" dir="rtl" onClick={onClose} data-scan-viewer>
      <div className="flex items-center gap-2 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="font-black text-sm truncate flex-1">{title}</div>
        {blob && <button type="button" onClick={() => saveFile(blob, fileName || 'scan', false)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-black cursor-pointer"><Download className="w-4 h-4" /><span className="max-sm:sr-only">دریافت</span></button>}
        <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col" onClick={(e) => e.stopPropagation()}>
        {err ? <div className="text-white text-xs font-bold text-center py-16">{err}</div>
          : !blob ? <div className="flex-1 flex items-center justify-center"><Loader2 className="w-7 h-7 text-white animate-spin" /></div>
          : isPdf ? <PdfPages blob={blob} />
          : <div className="flex-1 overflow-auto flex items-start justify-center p-3" onClick={onClose}><img src={url} alt={title} className="max-w-full h-auto rounded-lg shadow-2xl bg-white" onClick={(e) => e.stopPropagation()} /></div>}
      </div>
    </div>
  );
};
