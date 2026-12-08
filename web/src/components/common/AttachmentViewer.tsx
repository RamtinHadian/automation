import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, X } from 'lucide-react';
import { toPersianDigits } from '../../lib/jalali';
import { downloadBlob } from '../../lib/proformaFile';

export interface AttachmentItem { id: string; name: string; mime: string }
type Loader = (id: string) => Promise<Blob>;

/** A small picture of an attached file (the file itself for a picture, an icon for a PDF); click to open the viewer. */
export const AttachmentThumb: React.FC<{ item: AttachmentItem; load: Loader; onOpen: () => void; extra?: React.ReactNode; large?: boolean }> = ({ item, load, onOpen, extra, large }) => {
  const box = large ? 'w-36 h-48 sm:w-48 sm:h-64' : 'w-24 h-24';
  const cap = large ? 'w-36 sm:w-48' : 'w-24';
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    if (!item.mime.startsWith('image/')) return;
    let off = false;
    let u = '';
    load(item.id).then((b) => { if (!off) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => undefined);
    return () => { off = true; if (u) URL.revokeObjectURL(u); };
  }, [item.id, item.mime, load]);
  return (
    <div className="relative group" data-attachment-thumb>
      <button type="button" onClick={onOpen} className={`block ${box} rounded-xl overflow-hidden border border-[#EBDBCE] bg-[#FAF5F1] cursor-pointer hover:shadow-md`} title={item.name} aria-label={`نمایش ${item.name}`}>
        {item.mime.startsWith('image/') ? (url ? <img src={url} alt={item.name} className={`w-full h-full ${large ? 'object-cover object-top' : 'object-cover'}`} /> : <Loader2 className={`w-5 h-5 animate-spin m-auto text-[#8C6F66] ${large ? 'mt-24' : 'mt-9'}`} />) : (
          <span className="flex flex-col items-center justify-center h-full gap-1 text-[#6E1B1B]"><FileText className={large ? 'w-12 h-12' : 'w-7 h-7'} /><span className="text-[10px] font-black">PDF</span></span>
        )}
      </button>
      <div className={`text-[10px] font-bold text-[#6B514A] ${cap} truncate mt-0.5`} dir="auto">{item.name}</div>
      {extra}
    </div>
  );
};

/**
 * The gallery window: opens over every page (a window of its own in the middle of the screen), shows the picture or the PDF big, and moves between
 * the attached files with the arrows on the screen or the keyboard (← → and Esc).
 */
export const AttachmentViewer: React.FC<{ items: AttachmentItem[]; start?: number; load: Loader; onClose: () => void }> = ({ items, start = 0, load, onClose }) => {
  const [i, setI] = useState(Math.min(Math.max(0, start), Math.max(0, items.length - 1)));
  const [url, setUrl] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [err, setErr] = useState(false);
  const cur = items[i];
  const urlRef = useRef('');
  useEffect(() => {
    if (!cur) return;
    let off = false;
    setUrl(''); setBlob(null); setErr(false);
    load(cur.id).then((b) => {
      if (off) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(b);
      setBlob(b); setUrl(urlRef.current);
    }).catch(() => !off && setErr(true));
    return () => { off = true; };
  }, [cur?.id, load]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  const go = useCallback((d: number) => setI((x) => (x + d + items.length) % items.length), [items.length]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(-1); // right-to-left: the right arrow goes back
      else if (e.key === 'ArrowLeft') go(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, onClose]);
  if (!cur) return null;
  return createPortal(
    <div className="fixed inset-0 z-[2000] bg-black/85 flex flex-col" dir="rtl" role="dialog" aria-label="نمایش پیوست" onClick={onClose} data-attachment-viewer>
      <div className="flex items-center gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="بستن" className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"><X className="w-5 h-5" /></button>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-black truncate" dir="auto">{cur.name}</div>
          <div className="text-[11px] opacity-70">{toPersianDigits(i + 1)} از {toPersianDigits(items.length)}</div>
        </div>
        <button type="button" disabled={!blob} onClick={() => blob && downloadBlob(blob, cur.name)} aria-label="دانلود" title="دانلود" className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer disabled:opacity-40"><Download className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center relative px-2 sm:px-16 pb-4" onClick={(e) => e.stopPropagation()}>
        {items.length > 1 && <button type="button" onClick={() => go(-1)} aria-label="قبلی" className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 hover:bg-white/30 text-white cursor-pointer z-10"><ChevronRight className="w-6 h-6" /></button>}
        {items.length > 1 && <button type="button" onClick={() => go(1)} aria-label="بعدی" className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 hover:bg-white/30 text-white cursor-pointer z-10"><ChevronLeft className="w-6 h-6" /></button>}
        {err ? <div className="text-white text-sm font-bold">باز نشد.</div>
          : !url ? <Loader2 className="w-8 h-8 animate-spin text-white" />
          : cur.mime.startsWith('image/') ? <img src={url} alt={cur.name} className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
          : <iframe src={url} title={cur.name} className="w-full h-full bg-white rounded-lg" />}
      </div>
    </div>,
    document.body,
  );
};
