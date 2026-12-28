import { sanitizeHtml } from '../../lib/sanitizeHtml';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { toJalaliDateText } from '../../lib/jalali';
import { letterMetaGridStyle } from '../../lib/letterMeta';
import { createPortal } from 'react-dom';
import { hwheel } from '../../lib/hscroll';
import { useAppContext } from '../../context/AppContext';
import { DraggableImage } from './DraggableImage';
import { ZoomBar } from './ZoomBar';
import { ScaledPaper } from './ScaledPaper';
import { letterheadBackground, letterheadColor, letterheadFooterText, letterheadPad, paperWidth, letterheadSvg } from '../../lib/letterheads';
import { useFitZoom } from '../../lib/useFitZoom';
import {
  DEFAULT_SIGNATURE_HEIGHT,
  resolveSignatureHeight,
  defaultSignatureHeight,
  SIGNATURE_ANCHOR_LEFT,
  STAMP_ANCHOR_LEFT,
  signatureAreaHeight,
  defaultStampHeight,
  stampSizeLocked,
  stripBakedBodyLayout,
  UNSIGNED_WATERMARK,
} from '../../lib/letterDefaults';
import { useAttachment } from '../../lib/useAttachment';
import {
  X,
  Stamp,
  Award,
  Clock,
  CheckCheck,
  XCircle,
  Printer,
  Forward,
  Trash2,
  FileText,
  Building2,
  CheckCircle2,
  History,
  Send,
  Eye,
  Download,
  User as UserIcon,
  MessageSquareQuote,
  ShieldCheck,
  AlertTriangle,
  Move,
  RotateCcw,
  Edit3,
  Sliders,
  ZoomIn,
  ZoomOut,
  Lock,
  Paperclip,
  AlertCircle,
  Type,
  Bold,
  Italic,
  Underline,
  AlignRight,
  AlignCenter,
  AlignLeft,
  AlignJustify,
  List,
  ListOrdered,
  Table,
  PenTool,
  Check,
  Menu,
  Settings2,
  ChevronUp,
  ChevronDown
} from 'lucide-react';
import { FileTransfer, SystemSettings, User } from '../../types';
import { toPersianDigits,
  convertNumbersInHtmlToPersian, formatCurrentJalaliDateTime } from '../../lib/jalali';
import { DEFAULT_FONTS } from '../../lib/fonts';
import { MoveBox } from './MoveBox';
import { openAndDownloadPdfLetter, generateOfficialLetterHtml } from '../../lib/pdfLetterGenerator';
import { LetterDownloadMenu } from './LetterExportButtons';
import { ArchiveButton } from './ArchiveView';
import { PersonPicker, staffItems } from '../common/PersonPicker';
import { PageGuides } from './PageGuides';
import { ViewHistory, useViewTracker } from '../common/ViewHistory';
import { usePrintBreaks } from './usePrintBreaks';
import { RichExtras, TableTools, useLetterBodyEditing } from './tableEditor';

/* =========================================================================
   WORD-LIKE POPUP EDITOR — opens as a full-screen popup with Word ribbon
   ========================================================================= */
interface WordEditorPopupProps {
  initialBody: string;
  initialSubject: string;
  initialCenterTitle: string;
  initialFooterNote: string;
  bodyFontFamily: string;
  availableFonts: { id: string; name: string; fontFamily: string }[];
  onSave: (body: string, subject: string, centerTitle: string, footerNote: string, fontFamily: string) => void;
  onClose: () => void;
}

const WordEditorPopup: React.FC<WordEditorPopupProps> = ({
  initialBody,
  initialSubject,
  initialCenterTitle,
  initialFooterNote,
  bodyFontFamily,
  availableFonts,
  onSave,
  onClose,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const editing = useLetterBodyEditing(editorRef);
  const [subject, setSubject] = useState(initialSubject);
  const [centerTitle, setCenterTitle] = useState(initialCenterTitle);
  const [footerNote, setFooterNote] = useState(initialFooterNote);
  const [fontFamily, setFontFamily] = useState(bodyFontFamily);
  const [fontSize, setFontSize] = useState('14px');

  const exec = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    editorRef.current?.focus();
  };

  const handleSave = () => {
    const html = editorRef.current?.innerHTML || initialBody;
    onSave(html, subject, centerTitle, footerNote, fontFamily);
  };

  const insertTable = () => {
    exec('insertHTML', `
      <table style="width:100%;table-layout:fixed;border-collapse:collapse;margin:12px 0;font-size:12px;text-align:right;">
        <thead><tr style="background:#FAF5F1;border:1px solid #EBDBCE;">
          <th style="border:1px solid #EBDBCE;padding:6px 10px;">ردیف</th>
          <th style="border:1px solid #EBDBCE;padding:6px 10px;">شرح</th>
          <th style="border:1px solid #EBDBCE;padding:6px 10px;">واحد</th>
          <th style="border:1px solid #EBDBCE;padding:6px 10px;">مهلت</th>
        </tr></thead>
        <tbody>
          <tr><td style="border:1px solid #EBDBCE;padding:6px 10px;">۱</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td></tr>
          <tr><td style="border:1px solid #EBDBCE;padding:6px 10px;">۲</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td><td style="border:1px solid #EBDBCE;padding:6px 10px;">&nbsp;</td></tr>
        </tbody>
      </table>
    `);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#2B2B2B] animate-in fade-in font-sans"
      dir="rtl"
    >
      {/* ─── Title Bar (like Word's window chrome) ─── */}
      <div className="bg-[#1e1e1e] px-5 py-2 flex items-center justify-between shrink-0 border-b border-[#3a3a3a]">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-lg bg-[#6E1B1B] flex items-center justify-center shadow">
            <PenTool className="w-3.5 h-3.5 text-white" />
          </div>
          <div>
            <div className="text-white font-black text-sm">ویرایشگر محتوای نامه رسمی</div>
            <div className="text-gray-400 text-[10px]">محیط شبیه ورد — ویرایش متن، موضوع، سربرگ و پاورقی</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-[#6E1B1B] hover:bg-[#D34A32] text-white text-xs font-black rounded-lg transition-all cursor-pointer shadow active:scale-95"
          >
            <Check className="w-3.5 h-3.5" />
            <span>ذخیره و بازگشت به پیش‌نمایش</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer transition-colors"
            title="بستن بدون ذخیره"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ─── Ribbon Toolbar Row 1: Document metadata ─── */}
      <div onWheel={hwheel} className="bg-[#F3F3F3] border-b border-gray-300 px-4 py-1.5 flex items-center gap-3 shrink-0 hscroll text-xs whitespace-nowrap">
        {/* Subject */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-gray-500 font-bold">موضوع:</span>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="px-2.5 py-1 bg-white border border-gray-300 rounded-md text-xs font-bold text-gray-800 focus:outline-none focus:border-[#6E1B1B] w-48 sm:w-64"
            placeholder="موضوع نامه..."
          />
        </div>
        <div className="w-px h-5 bg-gray-300 shrink-0" />
        {/* Center Title */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-gray-500 font-bold">سربرگ وسط:</span>
          <input
            type="text"
            value={centerTitle}
            onChange={(e) => setCenterTitle(e.target.value)}
            className="px-2.5 py-1 bg-white border border-gray-300 rounded-md text-xs font-bold text-gray-800 focus:outline-none focus:border-[#6E1B1B] w-36"
          />
        </div>
        <div className="w-px h-5 bg-gray-300 shrink-0" />
        {/* Footer */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-gray-500 font-bold">پاورقی:</span>
          <input
            type="text"
            value={footerNote}
            onChange={(e) => setFooterNote(e.target.value)}
            className="px-2.5 py-1 bg-white border border-gray-300 rounded-md text-xs text-gray-800 focus:outline-none focus:border-[#6E1B1B] w-44"
          />
        </div>
      </div>

      {/* ─── Ribbon Toolbar Row 2: Rich text formatting (like Word ribbon) ─── */}
      <div onWheel={hwheel} className="bg-[#F9F9F9] border-b border-gray-300 px-4 py-1.5 flex items-center gap-1 shrink-0 hscroll whitespace-nowrap">

        {/* Font Family */}
        <div className="flex items-center gap-1 bg-white border border-gray-300 rounded px-1.5 py-0.5 mr-1">
          <select
            value={fontFamily}
            onChange={(e) => {
              setFontFamily(e.target.value);
              exec('fontName', e.target.value);
            }}
            className="bg-transparent text-xs font-bold text-gray-800 focus:outline-none cursor-pointer max-w-[130px]"
          >
            {availableFonts.map((f) => (
              <option key={f.id} value={f.fontFamily} style={{ fontFamily: f.fontFamily }}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        {/* Font Size */}
        <div className="flex items-center bg-white border border-gray-300 rounded px-1 py-0.5 mr-1">
          <select
            value={fontSize}
            onChange={(e) => { setFontSize(e.target.value); exec('fontSize', e.target.value === '11px' ? '1' : e.target.value === '12px' ? '2' : e.target.value === '13px' ? '3' : e.target.value === '14px' ? '3' : e.target.value === '16px' ? '4' : '5'); }}
            className="bg-transparent text-xs font-bold text-gray-800 focus:outline-none cursor-pointer"
          >
            <option value="11px">۱۱</option>
            <option value="12px">۱۲</option>
            <option value="13px">۱۳</option>
            <option value="14px">۱۴</option>
            <option value="16px">۱۶</option>
            <option value="18px">۱۸</option>
            <option value="20px">۲۰</option>
            <option value="24px">۲۴</option>
          </select>
        </div>

        <RichExtras editing={editing} className="shrink-0" />

        <div className="w-px h-5 bg-gray-300 mx-1 shrink-0" />

        {/* Bold / Italic / Underline */}
        {[
          { cmd: 'bold',      title: 'ضخیم (Ctrl+B)',    icon: <Bold className="w-3.5 h-3.5" /> },
          { cmd: 'italic',    title: 'مورب (Ctrl+I)',    icon: <Italic className="w-3.5 h-3.5" /> },
          { cmd: 'underline', title: 'خط زیر (Ctrl+U)', icon: <Underline className="w-3.5 h-3.5" /> },
        ].map((b) => (
          <button
            key={b.cmd}
            type="button"
            onMouseDown={(e) => { e.preventDefault(); exec(b.cmd); }}
            className="p-1.5 hover:bg-gray-200 rounded text-gray-700 cursor-pointer transition-colors"
            title={b.title}
          >
            {b.icon}
          </button>
        ))}

        <div className="w-px h-5 bg-gray-300 mx-1 shrink-0" />

        {/* Alignment */}
        {[
          { cmd: 'justifyRight',  title: 'راست‌چین',    icon: <AlignRight className="w-3.5 h-3.5" /> },
          { cmd: 'justifyCenter', title: 'وسط‌چین',    icon: <AlignCenter className="w-3.5 h-3.5" /> },
          { cmd: 'justifyLeft',   title: 'چپ‌چین',     icon: <AlignJustify className="w-3.5 h-3.5" /> },
          { cmd: 'justifyFull',   title: 'هم‌تراز',    icon: <AlignJustify className="w-3.5 h-3.5 opacity-50" /> },
        ].map((b) => (
          <button
            key={b.cmd}
            type="button"
            onMouseDown={(e) => { e.preventDefault(); exec(b.cmd); }}
            className="p-1.5 hover:bg-gray-200 rounded text-gray-700 cursor-pointer transition-colors"
            title={b.title}
          >
            {b.icon}
          </button>
        ))}

        <div className="w-px h-5 bg-gray-300 mx-1 shrink-0" />

        {/* Lists */}
        <button
          type="button"
          onMouseDown={(e) => { e.preventDefault(); exec('insertUnorderedList'); }}
          className="p-1.5 hover:bg-gray-200 rounded text-gray-700 cursor-pointer"
          title="لیست بالت‌دار"
        >
          <List className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-gray-300 mx-1 shrink-0" />

        {/* Table insert */}
        <button
          type="button"
          onMouseDown={(e) => { e.preventDefault(); insertTable(); }}
          className="flex items-center gap-1 px-2 py-1 hover:bg-gray-200 rounded text-gray-700 text-xs font-bold cursor-pointer"
          title="درج جدول ۴ستونه"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <line x1="3" y1="15" x2="21" y2="15" />
            <line x1="9" y1="3" x2="9" y2="21" />
            <line x1="15" y1="3" x2="15" y2="21" />
          </svg>
          <span>جدول</span>
        </button>

        <div className="w-px h-5 bg-gray-300 mx-1 shrink-0" />

        {/* Text color */}
        <label className="flex items-center gap-1 px-2 py-1 hover:bg-gray-200 rounded text-gray-700 text-xs font-bold cursor-pointer" title="رنگ متن">
          <span className="text-xs font-bold">A</span>
          <input
            type="color"
            defaultValue="#3A241F"
            className="w-4 h-4 rounded cursor-pointer border-0 p-0 appearance-none"
            onChange={(e) => exec('foreColor', e.target.value)}
          />
        </label>

        {/* Highlight */}
        <label className="flex items-center gap-1 px-2 py-1 hover:bg-gray-200 rounded text-gray-700 text-xs font-bold cursor-pointer" title="هایلایت متن">
          <span className="text-xs font-bold" style={{ background: '#FFF176', padding: '0 2px' }}>A</span>
          <input
            type="color"
            defaultValue="#FFFF00"
            className="w-4 h-4 rounded cursor-pointer border-0 p-0 appearance-none"
            onChange={(e) => exec('hiliteColor', e.target.value)}
          />
        </label>
      </div>

      {/* ─── Document Canvas (white paper on dark background) ─── */}
      <div className="flex-1 overflow-y-auto bg-[#404040] flex justify-center py-8 px-4">
        <div
          ref={paperRef}
          className="bg-white shadow-2xl w-full max-w-3xl min-h-[600px] rounded-sm relative"
          style={{ minHeight: '842px' }}
        >
          <PageGuides targetRef={paperRef} paper="A4" spacers={{ padTop: 64, padBottom: 64, footH: 32 }} />
          {/* A4-like paper with proper margins */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(initialBody) }}
            dir="rtl"
            className="w-full min-h-full outline-none text-[#1a1a1a] leading-[2.2] selection:bg-blue-200"
            style={{
              fontFamily,
              fontSize,
              padding: '64px 72px',
              minHeight: '842px',
            }}
            onKeyDown={(e) => {
              if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleSave();
              }
            }}
          />
          <TableTools editorRef={editorRef} />
        </div>
      </div>

      {/* ─── Status Bar (like Word's bottom bar) ─── */}
      <div className="bg-[#1e1e1e] px-5 py-1.5 flex items-center justify-between shrink-0 border-t border-[#3a3a3a]">
        <div className="text-gray-500 text-[10px] flex items-center gap-4">
          <span>📄 ویرایشگر نامه رسمی اداری</span>
          <span className="text-gray-600">•</span>
          <span>فونت: {availableFonts.find(f => f.fontFamily === fontFamily)?.name || fontFamily}</span>
          <span className="text-gray-600">•</span>
          <span>Ctrl+S برای ذخیره</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] text-gray-500 hover:text-gray-300 cursor-pointer transition-colors"
          >
            انصراف و بستن
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1 px-3 py-1 bg-[#6E1B1B] hover:bg-[#D34A32] text-white text-[10px] font-black rounded cursor-pointer transition-colors"
          >
            <Check className="w-3 h-3" />
            <span className="max-sm:sr-only">ذخیره</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface LetterPreviewModalProps {
  letter: FileTransfer | null;
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  settings: SystemSettings;
  staffList: User[];
  onSign?: (
    transferId: string,
    comment?: string,
    signatureOptions?: {
      signatureHeight?: number;
      signatureOffsetX?: number;
      signatureOffsetY?: number;
      signatureImgOffsetX?: number;
      signatureImgOffsetY?: number;
      stampHeight?: number;
      stampOffsetX?: number;
      stampOffsetY?: number;
      showSignatureImage?: boolean;
      showStampImage?: boolean;
      showLetterNumber?: boolean;
      showLetterDate?: boolean;
      showLetterAttachment?: boolean;
      showLogo?: boolean;
      showOrgName?: boolean;
      showSubject?: boolean;
      pageSize?: string;
      customBody?: string;
      customHeaderNumber?: string;
      customHeaderDate?: string;
      customHeaderAttachment?: string;
      customHeaderSubject?: string;
      customHeaderCompanyTitle?: string;
      customHeaderCompanySubtitle?: string;
      customHeaderCenterTitle?: string;
      customFooterNote?: string;
      /** names the letter is copied to («رونوشت»); printed at the bottom above the address line */
      copyTo?: string[];
      metaOffsetX?: number;
      footerNoteOffsetX?: number;
      metaOffsetY?: number;
      footerNoteOffsetY?: number;
      headerCenterFontFamily?: string;
      subjectFontFamily?: string;
      metaFontFamily?: string;
      bodyOffsetX?: number;
      bodyOffsetY?: number;
      orgOffsetX?: number;
      orgOffsetY?: number;
      bodyPaddingX?: number;
      signerFontFamily?: string;
      signerFontSize?: number;
      customSignerName?: string;
      customSignerTitle?: string;
    }
  ) => void;
  onReject?: (transferId: string, reason?: string) => void;
  onRefer?: (transferId: string, toUserId: string, referralComment: string) => void;
  onDownload?: (transfer: FileTransfer) => void;
  onOpenEditor?: (letter: FileTransfer) => void;
}

export const LetterPreviewModal: React.FC<LetterPreviewModalProps> = ({
  letter,
  isOpen,
  onClose,
  currentUser,
  settings,
  staffList,
  onSign,
  onReject,
  onRefer,
  onDownload,
  onOpenEditor,
}) => {
  const { showToast } = useAppContext();
  const allFonts = [...DEFAULT_FONTS, ...(settings?.customFonts || [])];
  const chosenFont = allFonts.find((f) => f.id === settings?.defaultLetterFontId) || DEFAULT_FONTS[0] || { fontFamily: 'Vazirmatn', name: 'وزیرمتن' };
  const canSign = currentUser?.canSignOfficialLetters === true;
  const ceoName = letter?.signedBy || settings?.ceoName || 'مدیریت محترم عامل';
  const ceoTitle = settings?.ceoTitle || 'مدیرعامل';
  const [showSig, setShowSig] = useState(true);
  const [showStamp, setShowStamp] = useState(true);
  const [showNo, setShowNo] = useState(true);
  const [showDate, setShowDate] = useState(true);
  const [showAtt, setShowAtt] = useState(true);
  const [showLogo, setShowLogo] = useState(true);
  const [showOrgName, setShowOrgName] = useState(true);
  const [showSubject, setShowSubject] = useState(true);
  const signatureImg = showSig ? letter?.signatureImageUrl || settings?.ceoSignatureUrl : undefined;
  const stampImg = showStamp ? letter?.companyStampImageUrl || settings?.companyStampUrl : undefined;

  const attachment = useAttachment(isOpen ? letter : null, currentUser?.id);
  useViewTracker('letter', letter?.id || '', isOpen && !!letter && !letter.id.startsWith('new'));

  const [actionTab, setActionTab] = useState<'NONE' | 'SIGN' | 'REFER' | 'REJECT'>('NONE');
  // phones: the signing options and the bottom tools sit behind a small arrow and fold away after one choice, so the letter stays visible
  const [signOpen, setSignOpen] = useState(true);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  useEffect(() => { if (actionTab === 'SIGN') setSignOpen(true); }, [actionTab]);
  const [signComment, setSignComment] = useState('تایید و امضا شد');
  // pressing «ثبت و قفل» does not sign at once: a pop-up asks first (and carries the paraph, so the bar stays slim)
  const [confirmSign, setConfirmSign] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  // Only people who may work with official letters (write, send or sign them) can be given a letter.
  const referralCandidates = (staffList || []).filter(
    (u) => u.isActive !== false && (u.canSendOfficialLetters === true || u.canSignOfficialLetters === true || u.role === 'SUPER_ADMIN')
  );
  const [referToUserId, setReferToUserId] = useState(
    referralCandidates.find((u) => u.id !== currentUser?.id)?.id || referralCandidates[0]?.id || ''
  );
  const [referComment, setReferComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Editable Header Fields (تنها قبل از امضا قابل تغییر است)
  const [pageSize, setPageSize] = useState<string>('A4');
  const [headerNumber, setHeaderNumber] = useState('');
  const [headerDate, setHeaderDate] = useState('');
  const [headerAttachment, setHeaderAttachment] = useState('ندارد');
  const [headerSubject, setHeaderSubject] = useState('');
  const [headerCompanyTitle, setHeaderCompanyTitle] = useState('');
  const [headerCompanySubtitle, setHeaderCompanySubtitle] = useState('');
  const [headerCenterTitle, setHeaderCenterTitle] = useState('');
  const [footerNote, setFooterNote] = useState('');
  const [bodyOffsetX, setBodyOffsetX] = useState<number>(0);
  const [bodyOffsetY, setBodyOffsetY] = useState<number>(0);
  const [orgOffset, setOrgOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [bodyPaddingX, setBodyPaddingX] = useState<number>(0);

  // Editable Letter Body
  const [isEditingBody, setIsEditingBody] = useState(false);
  const [showBodyEditorModal, setShowBodyEditorModal] = useState(false);
  const [customBody, setCustomBody] = useState('');

  // Signature Sizing & Drag/Drop Positioning (Default 200px, Up to 360px)
  const [signatureHeight, setSignatureHeight] = useState<number>(settings?.ceoSignatureHeight || DEFAULT_SIGNATURE_HEIGHT);
  const [signatureOffset, setSignatureOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  // The signature image and the stamp can each be dragged separately from the name/title block
  const [sigImgOffset, setSigImgOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stampOffset, setStampOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  // null = the stamp follows the signature size; a number = size chosen for the stamp on its own
  const [stampHeightOverride, setStampHeightOverride] = useState<number | null>(null);
  const [headerCenterOffset, setHeaderCenterOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const fitZ = useFitZoom(({ A4: 720, A5: 580, Letter: 700, Letterhead: 740 } as Record<string, number>)[pageSize] ?? 720, 20, false, 0, false);
  // zoomed (a phone, or the person pressed the magnifier): the sheet is drawn at its real width and scaled, exactly like the editor
  // the sheet is always drawn at its real design width and scaled by transform: the layout is then the same at every zoom (before, 100% and the other zooms laid the text out differently, so the name and the signature jumped)
  const scaled = true;
  // a name block that was dragged up by the writer would sit on top of the text: when signing starts it goes back under the text (the signer can still move it)
  useEffect(() => {
    if (!isOpen) return;
    document.documentElement.classList.add('heavy-modal');
    return () => document.documentElement.classList.remove('heavy-modal');
  }, [isOpen]);
  useEffect(() => {
    if (actionTab === 'SIGN' && signatureOffset.y < -12) setSignatureOffset((o) => ({ ...o, y: 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionTab]);
  // when the signer puts the signature or the stamp on the letter, bring that part of the sheet into view
  useEffect(() => {
    if (actionTab !== 'SIGN' || (!showSig && !showStamp)) return;
    const t = setTimeout(() => document.querySelector('[data-sign-area]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [showSig, showStamp, actionTab]);
  const zoom = fitZ.zoom;
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [subjectOffset, setSubjectOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [headerCenterFontFamily, setHeaderCenterFontFamily] = useState<string>('');
  const [subjectFontFamily, setSubjectFontFamily] = useState<string>('');
  const [metaFontFamily, setMetaFontFamily] = useState<string>('');
  const [bodyFontFamily, setBodyFontFamily] = useState<string>('');
  const [signerFontFamily, setSignerFontFamily] = useState<string>('');
  const [signerFontSize, setSignerFontSize] = useState<number>(18);
  const [customSignerName, setCustomSignerName] = useState<string>('');
  const [customSignerTitle, setCustomSignerTitle] = useState<string>('');
  const [metaOffset, setMetaOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [footerNoteOffset, setFooterNoteOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [activeDragItem, setActiveDragItem] = useState<'NONE' | 'SIGNATURE' | 'CENTER_TITLE' | 'SUBJECT' | 'META'>('NONE');
  const [isDraggingSig, setIsDraggingSig] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number }>({
    startX: 0,
    startY: 0,
    initX: 0,
    initY: 0,
  });

  // Sync initial values when letter or settings change
  useEffect(() => {
    if (letter) {
      setPageSize(letter.pageSize || 'A4');
      setHeaderNumber(toPersianDigits(letter.customHeaderNumber || letter.letterNumber || letter.fileName.replace(/\.[^/.]+$/, '').replace(/^نامه_/, '')));
      setHeaderDate(toPersianDigits(toJalaliDateText(letter.customHeaderDate || (letter.sentAt ? letter.sentAt.split(' - ')[0] : formatCurrentJalaliDateTime().split(' - ')[0]))));
      // the attachment line says «دارد» only when something is attached; a letter with nothing attached says «ندارد»
      setHeaderAttachment(letter.customHeaderAttachment || (letter.attachmentFileName ? 'دارد' : 'ندارد'));
      setHeaderSubject(letter.customHeaderSubject || letter.fileName.replace(/\.[^/.]+$/, '').replace(/^نامه_/, '').replace(/_/g, ' '));
      setHeaderCompanyTitle(letter.customHeaderCompanyTitle !== undefined ? letter.customHeaderCompanyTitle : (settings.companyName || ''));
      setHeaderCompanySubtitle(letter.customHeaderCompanySubtitle !== undefined ? letter.customHeaderCompanySubtitle : (settings.companySubtitle || ''));
      setHeaderCenterTitle(letter.customHeaderCenterTitle !== undefined ? letter.customHeaderCenterTitle : '« به نام خدا »');
      setFooterNote(letter.customFooterNote || settings.letterNumbering?.defaultFooterNote || settings.defaultFooterNote || 'سامانه مکاتبات و اسناد رسمی اداری');
      setCustomBody(
        convertNumbersInHtmlToPersian(
          stripBakedBodyLayout(letter.letterContentHtml || '') ||
          letter.note ||
          'متن نامه رسمی جهت استحضار، بررسی و صدور دستور مقتضی ارسال گردیده است.'
        )
      );
      setSignatureOffset({ x: letter.signatureOffsetX || 0, y: letter.signatureOffsetY || 0 });
      setSigImgOffset({ x: letter.signatureImgOffsetX || 0, y: letter.signatureImgOffsetY || 0 });
      setStampOffset({ x: letter.stampOffsetX || 0, y: letter.stampOffsetY || 0 });
      setStampHeightOverride(letter.stampHeight ?? null);
      // an unsigned letter carries no signature and no stamp; the signer picks them below
      const signedLetter = letter.signatureStatus === 'SIGNED';
      setShowSig(signedLetter ? letter.showSignatureImage !== false : false);
      setShowStamp(signedLetter ? letter.showStampImage !== false : false);
      if (letter.signatureStatus === 'PENDING_SIGNATURE' && currentUser?.canSignOfficialLetters === true) setActionTab('SIGN');
      setShowNo(letter.showLetterNumber !== false);
      setShowDate(letter.showLetterDate !== false);
      setShowAtt(letter.showLetterAttachment !== false);
      setShowLogo(letter.showLogo !== false);
      setShowOrgName(letter.showOrgName !== false);
      setShowSubject(letter.showSubject !== false);
      setHeaderCenterOffset({ x: letter.headerCenterOffsetX || 0, y: letter.headerCenterOffsetY || 0 });
      setSubjectOffset({ x: letter.subjectOffsetX || 0, y: letter.subjectOffsetY || 0 });
      setMetaOffset({ x: letter.metaOffsetX || 0, y: letter.metaOffsetY || 0 });
      setFooterNoteOffset({ x: letter.footerNoteOffsetX || 0, y: letter.footerNoteOffsetY || 0 });
      setHeaderCenterFontFamily(letter.headerCenterFontFamily || chosenFont.fontFamily);
      setSubjectFontFamily(letter.subjectFontFamily || chosenFont.fontFamily);
      setMetaFontFamily(letter.metaFontFamily || chosenFont.fontFamily);
      setBodyFontFamily(letter.letterFontFamily || chosenFont.fontFamily);
      setSignerFontFamily(letter.signerFontFamily || chosenFont.fontFamily);
      setSignerFontSize(letter.signerFontSize || 18);
      setCustomSignerName(letter.customSignerName || letter.signedBy || settings.ceoName || 'مدیریت سازمان');
      setCustomSignerTitle(letter.customSignerTitle || settings.ceoTitle || 'مدیرعامل');
      setSignatureHeight(resolveSignatureHeight(letter.signatureHeight, letter.pageSize === 'A5', settings?.ceoSignatureHeight));
      setBodyOffsetX(letter.bodyOffsetX || 0);
      setBodyOffsetY(letter.bodyOffsetY || 0);
      setOrgOffset({ x: letter.orgOffsetX || 0, y: letter.orgOffsetY || 0 });
      setBodyPaddingX(letter.bodyPaddingX || 0);
      setIsEditingBody(false);
    }
  // start over only when another letter is opened or its status changes (a background refresh replaces the object but must not wipe what the signer just chose or moved)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, letter?.id, letter?.signatureStatus]);

  const editorBodyRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // what a printed page keeps free at its top and foot (the same numbers as lib/pdfLetterGenerator), so the guide lines are where the pages really end
  const guideSpacers = (() => {
    const lh = letter?.letterhead;
    const real = !!lh && !lh.image;
    const pad = real ? letterheadPad(lh!.id, paperWidth(pageSize)) : pageSize === 'A5' ? 28 : pageSize === 'Letter' ? 36 : 40;
    const footShown = letter?.showFooterNote !== undefined ? !!letter.showFooterNote : settings?.showFooterNote !== false && settings?.letterNumbering?.showFooterNote !== false;
    const lhFooter = lh ? letterheadFooterText(lh) : '';
    return { padTop: pad, padBottom: real ? pad - 2 : pad, footH: (lh && lhFooter ? 54 : 0) + (footShown ? 26 : 0) + 6 };
  })();
  const bodyViewRef = useRef<HTMLDivElement>(null);
  const makeHtmlRef = useRef<() => string>(() => '');
  // where the printed pages really end: the letter is laid out like the print and the places are carried to this sheet
  const pageBreaks = usePrintBreaks({
    enabled: !!isOpen && !!letter,
    sheet: sheetRef,
    getBody: () => editorBodyRef.current ?? bodyViewRef.current,
    makeHtml: () => makeHtmlRef.current(),
    paper: pageSize === 'Letter' ? 'Letter' : pageSize === 'A5' ? 'A5' : 'A4',
    deps: [customBody, pageSize, letter, footerNote, headerSubject, headerNumber, headerDate, headerCompanyTitle, headerCompanySubtitle, headerCenterTitle, signatureHeight, bodyFontFamily, isEditingBody, actionTab === 'NONE'],
  });
  useLetterBodyEditing(editorBodyRef, isOpen, [isOpen, letter?.id, letter?.signatureStatus]);
  const [selectedFontSize, setSelectedFontSize] = useState<string>('13px');
  const [showFormattingSidebar, setShowFormattingSidebar] = useState<boolean>(false);
  // the sheet shown page by page exactly as it prints (every page with its letterhead, logo, address and note)
  const [pagedView, setPagedView] = useState(false);
  const pagedAuto = useRef(false);

  const executeCommand = (command: string, value: string | undefined = undefined) => {
    document.execCommand(command, false, value);
    if (editorBodyRef.current) {
      setCustomBody(editorBodyRef.current.innerHTML);
    }
  };

  const handleFontChange = (fontFamily: string) => {
    setBodyFontFamily(fontFamily);
    executeCommand('fontName', fontFamily);
  };

  const handleFontSizeChange = (size: string) => {
    setSelectedFontSize(size);
    if (editorBodyRef.current) {
      editorBodyRef.current.style.fontSize = size;
    }
  };

  const handleInsertTable = () => {
    const tableHtml = `
      <table style="width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 11px; text-align: right;">
        <thead>
          <tr style="background-color: #FAF5F1; border: 1px solid #EBDBCE;">
            <th style="border: 1px solid #EBDBCE; padding: 6px 10px;">ردیف</th>
            <th style="border: 1px solid #EBDBCE; padding: 6px 10px;">شرح اقدام / موضوع</th>
            <th style="border: 1px solid #EBDBCE; padding: 6px 10px;">واحد مسئول</th>
            <th style="border: 1px solid #EBDBCE; padding: 6px 10px;">مهلت</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="border: 1px solid #EBDBCE; padding: 6px 10px;">۱</td>
            <td style="border: 1px solid #EBDBCE; padding: 6px 10px;">بررسی و اعلام نظر کارشناسی</td>
            <td style="border: 1px solid #EBDBCE; padding: 6px 10px;">فناوری اطلاعات</td>
            <td style="border: 1px solid #EBDBCE; padding: 6px 10px;">۴۸ ساعت</td>
          </tr>
        </tbody>
      </table>
    `;
    executeCommand('insertHTML', tableHtml);
  };

  if (!isOpen || !letter) return null;

  // The signer's panel: a column at the left of the window on wide screens (signing on top, the stamp under it) so the letter keeps the whole
  // window; a slim bar above the letter on narrow screens.
  const signPanel = (vertical: boolean) => {
    const tiles = [
      { key: 'sig', on: showSig, toggle: () => setShowSig((v) => !v), title: 'امضا کردن', Icon: PenTool, have: !!(letter.signatureImageUrl || settings?.ceoSignatureUrl), hint: 'امضا', color: 'emerald' },
      { key: 'stamp', on: showStamp, toggle: () => setShowStamp((v) => !v), title: 'مهر کردن', Icon: Stamp, have: !!(letter.companyStampImageUrl || settings?.companyStampUrl), hint: 'مهر', color: 'indigo' },
    ] as const;
    const resetPlace = () => {
      setSignatureOffset({ x: 0, y: 0 });
      setSigImgOffset({ x: 0, y: 0 });
      setStampOffset({ x: 0, y: 0 });
      setStampHeightOverride(null);
      setSignatureHeight(defaultSignatureHeight(pageSize === 'A5', settings?.ceoSignatureHeight));
    };
    const fold = () => { if (!vertical) setSignOpen(false); };
    const foldTiles = tiles.map((t) => ({ ...t, toggle: () => { t.toggle(); fold(); } }));
    if (!vertical && !signOpen) {
      return (
        <button type="button" onClick={() => setSignOpen(true)} className="lg:hidden w-full flex items-center justify-center gap-1.5 bg-emerald-50/90 border-b border-emerald-200 py-1.5 text-[11px] font-black text-emerald-900 cursor-pointer shrink-0" data-sign-fold>
          <ChevronDown className="w-4 h-4" />امضا و مهر و تأیید
        </button>
      );
    }
    return (
      <div
        className={vertical
          ? 'hidden lg:flex w-[230px] shrink-0 flex-col gap-3 p-3 bg-emerald-50/90 border-r border-emerald-200 overflow-y-auto'
          : 'lg:hidden bg-emerald-50/90 px-3 py-2.5 border-b border-emerald-200 shrink-0'}
        data-sign-bar
      >
        {vertical && <div className="text-center font-black text-sm text-emerald-950">امضا و مهر مدیرعامل</div>}
        <div className={vertical ? 'flex flex-col gap-3' : 'flex flex-wrap items-center gap-2 sm:gap-3'}>
          <div className={vertical ? 'flex flex-col gap-3' : 'order-1 flex items-center gap-2 shrink-0'} data-sign-choice>
            {foldTiles.map((t) => (
              <button
                key={t.key}
                type="button"
                disabled={!t.have}
                onClick={t.toggle}
                title={!t.have ? `${t.hint} در تنظیمات سیستم بارگذاری نشده است` : t.on ? `${t.hint} روی نامه نشسته؛ برای برداشتن دوباره بزنید` : `گذاشتن ${t.hint} روی نامه`}
                className={`relative ${vertical ? 'h-20 flex-col justify-center text-center gap-1' : 'h-11 pl-3 pr-2.5 gap-1.5 text-right'} rounded-2xl border-2 flex items-center transition-all cursor-pointer active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed ${
                  t.on
                    ? t.color === 'emerald' ? 'border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-600/30' : 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-400 hover:bg-emerald-50'
                }`}
              >
                <t.Icon className={`${vertical ? 'w-8 h-8' : 'w-5 h-5'} shrink-0 ${t.on ? 'text-white' : 'text-emerald-700'}`} />
                <span className="leading-tight">
                  <span className={`block font-black ${vertical ? 'text-base' : 'text-xs'}`}>{vertical ? t.title : t.hint}</span>
                  <span className={`${vertical || !t.have ? 'block' : 'hidden'} ${vertical ? 'text-[10px]' : 'text-[9px]'} ${!t.have ? 'font-black text-rose-600' : t.on ? 'text-white/90' : 'text-slate-500'}`}>{!t.have ? (vertical ? `${t.hint} ندارد (در تنظیمات بارگذاری نشده)` : 'ندارد') : t.on ? 'روی نامه نشست' : 'برای گذاشتن بزنید'}</span>
                </span>
                {t.on && <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-white text-emerald-700 border border-emerald-300 flex items-center justify-center"><Check className="w-3 h-3" /></span>}
              </button>
            ))}
          </div>


          <div className={vertical ? 'flex flex-col gap-2' : 'order-2 flex flex-1 items-center gap-1.5 min-w-0'}>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={requestSign}
              className={`flex items-center justify-center gap-1.5 ${vertical ? 'h-11 w-full' : 'flex-1 min-w-0 px-2 h-11'} bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer active:scale-95`}
            >
              <Award className="w-4 h-4 shrink-0" />
              {vertical ? <span>{!showSig && !showStamp ? 'تأیید نهایی بدون امضا و مهر' : 'ثبت و قفل امضای نهایی'}</span> : <span className="truncate">{!showSig && !showStamp ? 'تأیید بدون امضا' : 'ثبت و قفل'}</span>}
            </button>
            <button type="button" onClick={() => setActionTab('NONE')} className={`${vertical ? 'h-9 w-full border border-emerald-200 bg-white' : 'px-2.5 h-11 shrink-0'} text-xs text-gray-600 hover:bg-white rounded-xl cursor-pointer`}>انصراف</button>
          </div>
        </div>
        <div className={`text-[10.5px] text-emerald-900/80 ${vertical ? 'space-y-1.5 leading-5' : 'mt-1 flex items-center justify-end gap-2'}`}>
          {vertical && <span className="flex items-start gap-1.5 text-emerald-900" data-sign-optional><Check className="w-3 h-3 text-emerald-700 shrink-0 mt-1" />امضا و مهر اجباری نیست: اگر هیچ‌کدام را نزنید، نامه بدون امضا و مهر تأیید نهایی می‌شود و آمادهٔ چاپ است.</span>}
          {vertical && <span className="flex items-start gap-1.5"><Move className="w-3 h-3 text-emerald-700 shrink-0 mt-1" />هر کدام را بزنید روی نامه می‌نشیند؛ با کشیدن جابه‌جا و با نقطهٔ نارنجی گوشه‌اش بزرگ و کوچک کنید.</span>}
          <button type="button" onClick={() => { resetPlace(); fold(); }} className="text-emerald-800 hover:underline font-bold cursor-pointer">بازنشانی جایگاه</button>
          {!vertical && <button type="button" onClick={fold} className="text-emerald-800 font-bold cursor-pointer flex items-center gap-0.5" aria-label="بستن"><ChevronUp className="w-4 h-4" /></button>}
        </div>
      </div>
    );
  };



  const derivedStampHeight = defaultStampHeight(pageSize === 'A5', settings?.companyStampSizeCm, pageSize);
  const effectiveStampHeight = stampSizeLocked(settings) ? derivedStampHeight : stampHeightOverride ?? derivedStampHeight;
  // the logo and the organisation text keep the size set in the editor (letters made before that keep the old sizes)
  const logoPx = letter.logoSize && letter.logoSize > 0 ? letter.logoSize : pageSize === 'A5' ? Math.min(settings.companyLogoWidth || 44, 44) : (settings.companyLogoWidth || 64);
  const orgFont = (base: number): React.CSSProperties | undefined => (letter.orgTextScale && letter.orgTextScale !== 1 ? { fontSize: `${(base * letter.orgTextScale).toFixed(1)}px` } : undefined);

  const isSigned = letter.signatureStatus === 'SIGNED';
  const isRejected = letter.signatureStatus === 'REJECTED';
  const isPending = letter.signatureStatus === 'PENDING_SIGNATURE';
  const isEditable = !isSigned; // بعد از امضا، سند کاملاً قفل و غیرقابل تغییر است
  // Waiting for the signature: the layout is locked. Only the texts and the place/size of the signature and the stamp can change.
  const layoutFrozen = true;

  // Unified Drag listeners for signature, center title, and subject
  useEffect(() => {
    let raf = 0;
    let lastEv: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      const e = lastEv;
      if (!e || activeDragItem === 'NONE' || !isEditable) return;
      const dx = (e.clientX - dragStartRef.current.startX) / zoomRef.current;
      const dy = (e.clientY - dragStartRef.current.startY) / zoomRef.current;

      if (activeDragItem === 'SIGNATURE') {
        const newX = Math.max(-250, Math.min(250, dragStartRef.current.initX + dx));
        const newY = Math.max(-120, Math.min(120, dragStartRef.current.initY + dy));
        setSignatureOffset({ x: newX, y: newY });
      } else if (activeDragItem === 'CENTER_TITLE') {
        const newY = Math.max(-30, Math.min(80, dragStartRef.current.initY + dy));
        setHeaderCenterOffset({ x: 0, y: newY });
      } else if (activeDragItem === 'SUBJECT') {
        const newX = Math.max(-150, Math.min(150, dragStartRef.current.initX + dx));
        const newY = Math.max(-50, Math.min(100, dragStartRef.current.initY + dy));
        setSubjectOffset({ x: newX, y: newY });
      } else if (activeDragItem === 'META') {
        const newX = Math.max(-150, Math.min(150, dragStartRef.current.initX + dx));
        const newY = Math.max(-50, Math.min(80, dragStartRef.current.initY + dy));
        setMetaOffset({ x: newX, y: newY });
      }
    };
    // many movement events arrive between two frames: the page is updated once per frame
    const handleMouseMove = (e: PointerEvent) => {
      lastEv = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const handleMouseUp = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (lastEv) apply();
      lastEv = null;
      if (activeDragItem !== 'NONE') {
        setActiveDragItem('NONE');
      }
    };

    if (activeDragItem !== 'NONE' && isEditable) {
      window.addEventListener('pointermove', handleMouseMove);
      window.addEventListener('pointerup', handleMouseUp);
      window.addEventListener('pointercancel', handleMouseUp);
    }

    return () => {
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointercancel', handleMouseUp);
      window.removeEventListener('pointerup', handleMouseUp);
    };
  }, [activeDragItem, isEditable]);

  const handleMouseDownOnSignature = (e: React.PointerEvent) => {
    if (!isEditable || layoutFrozen) return;
    e.preventDefault();
    setActiveDragItem('SIGNATURE');
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: signatureOffset.x,
      initY: signatureOffset.y,
    };
  };

  const handleMouseDownOnCenterTitle = (e: React.PointerEvent) => {
    if (!isEditable || layoutFrozen) return;
    e.preventDefault();
    setActiveDragItem('CENTER_TITLE');
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: headerCenterOffset.x,
      initY: headerCenterOffset.y,
    };
  };

  const handleMouseDownOnSubject = (e: React.PointerEvent) => {
    if (!isEditable || layoutFrozen) return;
    e.preventDefault();
    setActiveDragItem('SUBJECT');
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: subjectOffset.x,
      initY: subjectOffset.y,
    };
  };

  const handleMouseDownOnMeta = (e: React.PointerEvent) => {
    if (!isEditable || layoutFrozen) return;
    e.preventDefault();
    setActiveDragItem('META');
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: metaOffset.x,
      initY: metaOffset.y,
    };
  };

  const haveSig = !!(letter.signatureImageUrl || settings?.ceoSignatureUrl);
  const haveStamp = !!(letter.companyStampImageUrl || settings?.companyStampUrl);
  // the signature and the stamp are NOT required: with neither chosen the letter is still finalized and is ready to print, without signature and without stamp
  const requestSign = () => {
    setConfirmSign(true);
  };

  const handleConfirmSign = () => {
    setConfirmSign(false);
    if (!onSign) return;
    setIsSubmitting(true);
    onSign(letter.id, signComment.trim() || 'تایید و امضا شد', {
      pageSize,
      signatureHeight,
      signatureOffsetX: signatureOffset.x,
      signatureOffsetY: signatureOffset.y,
      signatureImgOffsetX: sigImgOffset.x,
      signatureImgOffsetY: sigImgOffset.y,
      stampHeight: stampHeightOverride ?? undefined,
      stampOffsetX: stampOffset.x,
      stampOffsetY: stampOffset.y,
      showSignatureImage: showSig,
      showStampImage: showStamp,
      showLetterNumber: showNo,
      showLetterDate: showDate,
      showLetterAttachment: showAtt,
      showLogo,
      showOrgName,
      showSubject,
      customBody: convertNumbersInHtmlToPersian(customBody),
      customHeaderNumber: headerNumber,
      customHeaderDate: headerDate,
      customHeaderAttachment: headerAttachment,
      customHeaderSubject: headerSubject,
      customHeaderCompanyTitle: headerCompanyTitle,
      customHeaderCompanySubtitle: headerCompanySubtitle,
      customHeaderCenterTitle: headerCenterTitle,
      customFooterNote: footerNote,
      metaOffsetX: metaOffset.x,
      footerNoteOffsetX: footerNoteOffset.x,
      metaOffsetY: metaOffset.y,
      footerNoteOffsetY: footerNoteOffset.y,
      bodyOffsetX,
      bodyOffsetY,
      orgOffsetX: orgOffset.x,
      orgOffsetY: orgOffset.y,
      bodyPaddingX,
      signerFontFamily,
      signerFontSize,
      customSignerName: customSignerName || ceoName,
      customSignerTitle: customSignerTitle || ceoTitle,
    });
    setIsSubmitting(false);
    setActionTab('NONE');
    setIsEditingBody(false);
  };

  const handleConfirmReject = () => {
    if (!onReject) return;
    if (!rejectReason.trim()) {
      alert('لطفاً دلیل عدم تایید یا رد نامه را وارد کنید.');
      return;
    }
    setIsSubmitting(true);
    onReject(letter.id, rejectReason.trim());
    setIsSubmitting(false);
    setActionTab('NONE');
  };

  const handleConfirmRefer = () => {
    if (!onRefer) return;
    if (!referComment.trim()) {
      alert('لطفاً دستور یا پاراف ارجاع را وارد نمایید.');
      return;
    }
    setIsSubmitting(true);
    onRefer(letter.id, referToUserId, referComment.trim());
    setIsSubmitting(false);
    setReferComment('');
    setActionTab('NONE');
  };

  // everything the printed letter is made from (shared by the print button and by the page guide lines, which measure the same print layout)
  const printOverrides = () => ({
      pageSize: pageSize,
      customNumber: toPersianDigits(headerNumber),
      customDate: toPersianDigits(headerDate),
      customAttachment: headerAttachment,
      customSubject: headerSubject,
      customCompanyTitle: headerCompanyTitle,
      customCompanySubtitle: headerCompanySubtitle,
      customHeaderTitle: headerCenterTitle,
      customFooterNote: footerNote,
      customBody: customBody,
      headerCenterFontFamily: headerCenterFontFamily,
      subjectFontFamily: subjectFontFamily,
      metaFontFamily: metaFontFamily,
      letterFontFamily: bodyFontFamily,
      signerFontFamily: signerFontFamily,
      signerFontSize: signerFontSize,
      customSignerName: customSignerName || ceoName,
      customSignerTitle: customSignerTitle || ceoTitle,
      headerCenterOffsetX: headerCenterOffset.x,
      headerCenterOffsetY: headerCenterOffset.y,
      subjectOffsetX: subjectOffset.x,
      subjectOffsetY: subjectOffset.y,
      metaOffsetX: metaOffset.x,
      footerNoteOffsetX: footerNoteOffset.x,
      metaOffsetY: metaOffset.y,
      footerNoteOffsetY: footerNoteOffset.y,
      bodyOffsetX: bodyOffsetX,
      bodyOffsetY: bodyOffsetY,
      orgOffsetX: orgOffset.x,
      orgOffsetY: orgOffset.y,
      bodyPaddingX: bodyPaddingX,
      signatureHeight: signatureHeight,
      signatureOffsetX: signatureOffset.x,
      signatureOffsetY: signatureOffset.y,
      signatureImgOffsetX: sigImgOffset.x,
      signatureImgOffsetY: sigImgOffset.y,
      stampHeight: stampHeightOverride ?? undefined,
      stampOffsetX: stampOffset.x,
      stampOffsetY: stampOffset.y,
      // a draft print never carries the signature or the stamp: they appear only once the signer has signed
      showSignatureImage: isSigned ? showSig : false,
      showStampImage: isSigned ? showStamp : false,
      showLetterNumber: showNo,
      showLetterDate: showDate,
      showLetterAttachment: showAtt,
      showLogo,
      showOrgName,
      showSubject,
    });
  // a letter of several pages opens page by page (with the letterhead, logo and foot of every page) unless the person went back to the editing view
  useEffect(() => {
    if (!isOpen) { pagedAuto.current = false; return; }
    if (pageBreaks && pageBreaks.length > 0 && !pagedAuto.current && actionTab !== 'SIGN') { pagedAuto.current = true; setPagedView(true); }
  }, [isOpen, pageBreaks, actionTab]);
  makeHtmlRef.current = () => generateOfficialLetterHtml(letter, settings, currentUser, printOverrides());
  const handleDownloadCustomPdf = () => openAndDownloadPdfLetter(letter, settings, currentUser, printOverrides());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-1.5 sm:p-4 pt-[max(env(safe-area-inset-top,0px),0.5rem)] sm:pt-4 pb-[max(env(safe-area-inset-bottom,0px),0.375rem)] sm:pb-4 overflow-y-auto animate-in fade-in select-none font-sans">
      <div className="bg-[#EFE8E1] rounded-2xl sm:rounded-[28px] shadow-2xl w-full max-w-5xl border border-[#C98B6A]/40 flex flex-col h-full max-h-[100dvh] sm:h-[94vh] overflow-hidden">
        
        {/* Top Modal Header */}
        <div className="bg-[#3A241F] text-white px-4 sm:px-6 py-3 flex items-center justify-between shrink-0 border-b border-[#563D34]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-[#6E1B1B] text-[#F6D9CD] flex items-center justify-center shadow-md shrink-0">
              <Stamp className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 overflow-x-auto sm:overflow-visible sm:flex-wrap overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0" style={{ touchAction: 'pan-x' }} data-header-chips>
                <h2 className="font-black text-xs sm:text-sm text-white whitespace-nowrap">مشاهده و چاپ سند رسمی اداری</h2>
                <span className="bg-[#563D34] text-[#F6D9CD] border border-[#C98B6A]/50 text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                  📄 قطع: {pageSize === 'A5' ? 'A5' : pageSize === 'Letter' ? 'Letter' : 'A4'}
                </span>
                <button type="button" onClick={() => { if (actionTab === 'SIGN') { setActionTab('NONE'); setPagedView(true); } else setPagedView((v) => !v); }} className={`text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 border cursor-pointer ${pagedView ? 'bg-emerald-500/30 text-emerald-100 border-emerald-400/60' : 'bg-[#563D34] text-[#F6D9CD] border-[#C98B6A]/50'}`} data-paged-toggle title="نمایش نامه صفحه‌به‌صفحه مثل چاپ، با سربرگ و پای هر صفحه">{pagedView ? 'بازگشت به نمای ویرایش' : 'نمای صفحه‌ها'}</button>
                {pageBreaks && (
                  <button
                    type="button"
                    onClick={() => document.querySelector('[data-page-break]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
                    title={pageBreaks.length > 0 ? 'رفتن به جایی که صفحهٔ اول تمام می‌شود (خط‌چین آبی)' : 'نامه در یک صفحه جا می‌شود'}
                    className={`text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0 border cursor-pointer ${pageBreaks.length > 0 ? 'bg-sky-500/25 text-sky-200 border-sky-400/60' : 'bg-[#563D34] text-[#F6D9CD] border-[#C98B6A]/50'}`}
                    data-page-count
                  >
                    {pageBreaks.length > 0 ? `این نامه ${toPersianDigits(pageBreaks.length + 1)} صفحه است · دیدن خط پایان صفحه` : 'یک صفحه'}
                  </button>
                )}
                {isSigned && (
                  <span className="bg-emerald-500/25 text-emerald-200 border border-emerald-500/50 text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                    <Lock className="w-3 h-3 text-emerald-300" />
                    <span>تایید و امضا شده</span>
                  </span>
                )}
                {isPending && (
                  <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    <span>در انتظار امضا</span>
                  </span>
                )}
                {isRejected && (
                  <span className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                    <XCircle className="w-3 h-3" />
                    <span>رد شده</span>
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-[#C98B6A] mt-0.5 truncate sm:whitespace-normal">
                {isSigned
                  ? 'این سند رسمی ممهور و امضا شده است و هرگونه تغییر در متن آن مسدود می‌باشد.'
                  : 'امکان تنظیم مشخصات سربرگ، قطع کاغذ و متن نامه قبل از امضای نهایی مدیریت'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSigned && <LetterDownloadMenu transfer={letter} overrides={printOverrides} compact />}
            <ArchiveButton kind="official" refId={letter.id} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-black bg-white border border-[#EBDBCE] text-[#3A241F] cursor-pointer" />
            <button
              type="button"
              onClick={handleDownloadCustomPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#6E1B1B] hover:bg-[#D34A32] text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer"
              title="چاپ یا دریافت فایل PDF رسمی"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">چاپ و دانلود PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#C98B6A] hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Tray for CEO / Recipient: on a phone it opens and closes with a small arrow */}
        <button type="button" onClick={() => setTrayOpen((v) => !v)} className="sm:hidden w-full flex items-center justify-center gap-1.5 bg-[#FAF5F1] border-b border-[#EBDBCE] py-1.5 text-[11px] font-black text-[#3A241F] cursor-pointer shrink-0" aria-expanded={trayOpen} data-tray-fold>
          {trayOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          <span>{trayOpen ? 'بستن منوی نامه' : 'امضا، ارجاع، رد و ویرایش'}</span>
        </button>
        <div onWheel={hwheel} onClick={() => setTrayOpen(false)} className={`bg-[#FAF5F1] px-3 sm:px-6 py-2 border-b border-[#EBDBCE] ${trayOpen ? 'flex' : 'hidden sm:flex'} items-center gap-2 shrink-0 text-xs hscroll whitespace-nowrap`}>
          <div className="flex items-center gap-2 shrink-0">
            {/* CEO Sign Button */}
            {canSign && isPending && (
              <button
                type="button"
                onClick={() => setActionTab(actionTab === 'SIGN' ? 'NONE' : 'SIGN')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-black transition-all cursor-pointer shrink-0 ${
                  actionTab === 'SIGN'
                    ? 'bg-emerald-700 text-white shadow-md'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                }`}
              >
                <Award className="w-4 h-4" />
                <span>امضای رسمی نامه</span>
              </button>
            )}

            {/* Refer Button */}
            <button
              type="button"
              onClick={() => setActionTab(actionTab === 'REFER' ? 'NONE' : 'REFER')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
                actionTab === 'REFER'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'bg-white text-[#3A241F] hover:bg-amber-50 border border-amber-300'
              }`}
            >
              <Forward className="w-4 h-4 text-amber-700" />
              <span>ارجاع و پاراف</span>
            </button>

            {/* Reject Button (CEO) */}
            {canSign && isPending && (
              <button
                type="button"
                onClick={() => setActionTab(actionTab === 'REJECT' ? 'NONE' : 'REJECT')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
                  actionTab === 'REJECT'
                    ? 'bg-rose-700 text-white shadow-md'
                    : 'bg-white text-rose-700 hover:bg-rose-50 border border-rose-300'
                }`}
              >
                <XCircle className="w-4 h-4 text-rose-600" />
                <span>رد پیش‌نویس</span>
              </button>
            )}

            {/* Edit Letter Text Button (Only when not signed!) */}
            {isEditable && (
              <button
                type="button"
                onClick={() => setShowBodyEditorModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 bg-white text-[#503730] hover:bg-[#FAF5F1] border border-[#C98B6A]/40 shadow-2xs hover:scale-105 active:scale-95"
                title="باز کردن پنجره پاپ‌آپ ویرایش متن نامه"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#6E1B1B]" />
                <span>ویرایش متن نامه</span>
              </button>
            )}

            {/* Hamburger Typography & Document Settings Button (Hidden on Mobile) */}
            {isEditable && !layoutFrozen && (
              <button
                type="button"
                onClick={() => setShowFormattingSidebar(!showFormattingSidebar)}
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 shadow-2xs ${
                  showFormattingSidebar
                    ? 'bg-[#6E1B1B] text-white shadow-md'
                    : 'bg-white text-[#503730] hover:bg-[#FAF5F1] border border-[#C98B6A]/40'
                }`}
                title="منوی همبرگری تنظیمات نوشتاری، قلم و ابعاد"
              >
                <Menu className={`w-3.5 h-3.5 ${showFormattingSidebar ? 'text-white' : 'text-[#6E1B1B]'}`} />
                <span>تنظیمات نوشتاری</span>
              </button>
            )}

            {/* Locked Notice when signed */}
            {isSigned && (
              <div className="flex items-center gap-1.5 bg-emerald-100 text-emerald-900 border border-emerald-300 px-3 py-1.5 rounded-xl font-bold text-[11px] shrink-0">
                <Lock className="w-3.5 h-3.5 text-emerald-700" />
                <span>سند رسمی امضا شده و قفل است</span>
              </div>
            )}
          </div>

          {/* Quick Paper Size & Signer Info in Top Bar (Hidden on Mobile) */}
          {isEditable ? (
            <div className="hidden sm:flex items-center gap-2 shrink-0 border-r border-[#EBDBCE] pr-2 mr-1">
              <div className="flex items-center gap-1.5 bg-amber-50 text-amber-900 border border-amber-300 px-2.5 py-1 rounded-xl text-[11px] font-black shrink-0" title="چیدمان نامه قفل است؛ در این مرحله فقط متن‌ها و جای امضا و مهر قابل تغییرند">
                <Lock className="w-3.5 h-3.5 text-amber-700" />
                <span>چیدمان قفل است</span>
                <span className="font-bold text-amber-800">· قطع {pageSize}</span>
              </div>

              <div className="text-[11px] text-[#8C6F66] font-bold">
                امضاکننده: <span className="font-black text-[#3A241F]">{customSignerName || ceoName}</span>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#8C6F66] font-bold shrink-0">
              امضا شده در: <span className="font-mono text-[#3A241F]">{toPersianDigits(letter.signedAt || letter.sentAt)}</span>
            </div>
          )}
        </div>

        {/* Floating Typography & Settings Hamburger Drawer (Hidden on Mobile) */}
        {showFormattingSidebar && isEditable && !layoutFrozen && (
          <aside className="hidden sm:block absolute top-14 right-4 sm:right-6 w-80 max-w-[92vw] max-h-[82vh] overflow-y-auto bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-[#C98B6A]/40 p-4 z-50 animate-in slide-in-from-right-4 space-y-3.5 text-xs">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-2 border-b border-[#EBDBCE]">
              <div className="flex items-center gap-1.5 font-black text-[#3A241F]">
                <Settings2 className="w-4 h-4 text-[#6E1B1B]" />
                <span>تنظیمات نوشتاری و قلم نامه</span>
              </div>
              <button
                type="button"
                onClick={() => setShowFormattingSidebar(false)}
                className="p-1 hover:bg-gray-100 rounded-lg text-gray-500 cursor-pointer"
                title="بستن منو"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Paper Size Switcher */}
            <div className="space-y-1">
              <label className="font-bold text-[#8C6F66] block">قطع کاغذ:</label>
              <div className="grid grid-cols-3 gap-1 bg-[#FAF5F1] p-1 rounded-xl border border-[#EBDBCE]">
                <button
                  type="button"
                  onClick={() => setPageSize('A4')}
                  className={`py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    pageSize === 'A4' ? 'bg-[#6E1B1B] text-white shadow-2xs' : 'text-[#8C6F66] hover:text-[#3A241F]'
                  }`}
                >
                  A4
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize('A5')}
                  className={`py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    pageSize === 'A5' ? 'bg-[#6E1B1B] text-white shadow-2xs' : 'text-[#8C6F66] hover:text-[#3A241F]'
                  }`}
                >
                  A5
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize('Letter')}
                  className={`py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    pageSize === 'Letter' ? 'bg-[#6E1B1B] text-white shadow-2xs' : 'text-[#8C6F66] hover:text-[#3A241F]'
                  }`}
                >
                  Letter
                </button>
              </div>
            </div>

            {/* Font Family & Size */}
            <div className="space-y-2">
              <div className="space-y-1">
                <label className="font-bold text-[#8C6F66] block">فونت متن نامه:</label>
                <select
                  value={bodyFontFamily || chosenFont.fontFamily}
                  onChange={(e) => handleFontChange(e.target.value)}
                  className="w-full bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl p-2 font-bold text-[#3A241F] focus:outline-none cursor-pointer"
                >
                  {allFonts.map((f) => (
                    <option key={f.id} value={f.fontFamily} style={{ fontFamily: f.fontFamily }}>
                      {f.name} {f.isDefault ? '' : '(آپلودی)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[#8C6F66] block">اندازه قلم متن:</label>
                <select
                  value={selectedFontSize}
                  onChange={(e) => handleFontSizeChange(e.target.value)}
                  className="w-full bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl p-2 font-bold text-[#3A241F] focus:outline-none cursor-pointer"
                >
                  <option value="11px">۱۱ (ریز)</option>
                  <option value="12px">۱۲ (متوسط)</option>
                  <option value="13px">۱۳ (استاندارد)</option>
                  <option value="14px">۱۴ (خوانا)</option>
                  <option value="16px">۱۶ (بزرگ)</option>
                  <option value="18px">۱۸ (تیتر)</option>
                </select>
              </div>
            </div>

            {/* Formatting & Alignment Buttons */}
            <div className="space-y-1">
              <label className="font-bold text-[#8C6F66] block">فرمت و چینش متن:</label>
              <div className="flex items-center justify-between gap-1 bg-[#FAF5F1] p-1.5 rounded-xl border border-[#EBDBCE]">
                <button
                  type="button"
                  onClick={() => executeCommand('bold')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] font-bold cursor-pointer"
                  title="ضخیم (Bold)"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('italic')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="مورب (Italic)"
                >
                  <Italic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('underline')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="خط زیر (Underline)"
                >
                  <Underline className="w-4 h-4" />
                </button>
                <div className="h-4 w-px bg-gray-300" />
                <button
                  type="button"
                  onClick={() => executeCommand('justifyRight')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="راست‌چین"
                >
                  <AlignRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('justifyCenter')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="وسط‌چین"
                >
                  <AlignCenter className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('justifyLeft')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="چپ‌چین"
                >
                  <AlignLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('justifyFull')}
                  className="p-1.5 hover:bg-white rounded-lg text-[#3A241F] cursor-pointer"
                  title="هم‌تراز (Justify)"
                >
                  <AlignJustify className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Lists & Insert Table */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => executeCommand('insertUnorderedList')}
                className="flex-1 py-1.5 px-2.5 bg-[#FAF5F1] hover:bg-[#F6D9CD] text-[#3A241F] rounded-xl font-bold border border-[#EBDBCE] flex items-center justify-center gap-1 cursor-pointer"
                title="لیست بالت"
              >
                <List className="w-3.5 h-3.5" />
                <span>لیست بالت</span>
              </button>
              <button
                type="button"
                onClick={handleInsertTable}
                className="flex-1 py-1.5 px-2.5 bg-[#FAF5F1] hover:bg-[#F6D9CD] text-[#3A241F] rounded-xl font-bold border border-[#EBDBCE] flex items-center justify-center gap-1 cursor-pointer"
                title="درج جدول ۴ ستونه اداری"
              >
                <Table className="w-3.5 h-3.5 text-[#6E1B1B]" />
                <span>درج جدول</span>
              </button>
            </div>

            {/* Body Offset & Padding Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-[#EBDBCE]">
              <div className="space-y-1">
                <div className="flex items-center justify-between font-bold text-[#8C6F66]">
                  <span>تراز افقی کل متن:</span>
                  <span className="font-mono text-[#6E1B1B]">{toPersianDigits(bodyOffsetX)}px</span>
                </div>
                <input
                  type="range"
                  min="-80"
                  max="80"
                  value={bodyOffsetX}
                  onChange={(e) => setBodyOffsetX(Number(e.target.value))}
                  className="w-full accent-[#6E1B1B] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between font-bold text-[#8C6F66]">
                  <span>حاشیه متن (Padding):</span>
                  <span className="font-mono text-[#6E1B1B]">{toPersianDigits(bodyPaddingX)}px</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="60"
                  value={bodyPaddingX}
                  onChange={(e) => setBodyPaddingX(Number(e.target.value))}
                  className="w-full accent-[#6E1B1B] cursor-pointer"
                />
              </div>
            </div>

            {/* Signer Typography & Size */}
            <div className="space-y-2 pt-2 border-t border-[#EBDBCE]">
              <div className="flex items-center justify-between">
                <label className="font-bold text-[#8C6F66]">سایز و قلم مدیرعامل:</label>
                <div className="flex items-center gap-1 bg-[#FAF5F1] px-2 py-0.5 rounded-lg border border-[#EBDBCE]">
                  <button
                    type="button"
                    onClick={() => setSignerFontSize(Math.max(10, signerFontSize - 1))}
                    className="px-1 text-[#6E1B1B] font-bold cursor-pointer"
                  >
                    -
                  </button>
                  <span className="font-mono font-bold text-[#3A241F]">{toPersianDigits(signerFontSize)}</span>
                  <button
                    type="button"
                    onClick={() => setSignerFontSize(Math.min(36, signerFontSize + 1))}
                    className="px-1 text-[#6E1B1B] font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
              <select
                value={signerFontFamily || chosenFont.fontFamily}
                onChange={(e) => setSignerFontFamily(e.target.value)}
                className="w-full bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl p-2 font-bold text-[#3A241F] focus:outline-none cursor-pointer"
              >
                {allFonts.map((f) => (
                  <option key={f.id} value={f.fontFamily}>
                    {f.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-bold text-[#3A241F] pt-1">
                <span className="text-[#8C6F66]">نمایش عنوان در سربرگ:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showNo} onChange={(e) => setShowNo(e.target.checked)} className="accent-[#6E1B1B]" />
                  شماره
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showDate} onChange={(e) => setShowDate(e.target.checked)} className="accent-[#6E1B1B]" />
                  تاریخ
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showAtt} onChange={(e) => setShowAtt(e.target.checked)} className="accent-[#6E1B1B]" />
                  پیوست
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showLogo} onChange={(e) => setShowLogo(e.target.checked)} className="accent-[#6E1B1B]" />
                  لوگو
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showOrgName} onChange={(e) => setShowOrgName(e.target.checked)} className="accent-[#6E1B1B]" />
                  نام سازمان
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showSubject} onChange={(e) => setShowSubject(e.target.checked)} className="accent-[#6E1B1B]" />
                  موضوع
                </label>
              </div>

              {canSign && <div className="flex items-center gap-4 font-bold text-[#3A241F] pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showSig} onChange={(e) => setShowSig(e.target.checked)} className="accent-[#6E1B1B]" />
                  درج امضا
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showStamp} onChange={(e) => setShowStamp(e.target.checked)} className="accent-[#6E1B1B]" />
                  درج مهر
                </label>
              </div>}

              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between font-bold text-[#8C6F66]">
                  <span>سایز امضا:</span>
                  <span className="font-mono text-[#6E1B1B]">{toPersianDigits(signatureHeight)}px</span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="600"
                  value={signatureHeight}
                  onChange={(e) => setSignatureHeight(Number(e.target.value))}
                  className="w-full accent-[#6E1B1B] cursor-pointer"
                />
              </div>

              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between font-bold text-[#8C6F66]">
                  <span>سایز مهر:</span>
                  <span className="font-mono text-[#6E1B1B]">{toPersianDigits(effectiveStampHeight)}px</span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="600"
                  value={effectiveStampHeight}
                  onChange={(e) => setStampHeightOverride(Number(e.target.value))}
                  className="w-full accent-[#6E1B1B] cursor-pointer"
                />
              </div>
            </div>

            {/* Reset Button */}
            <button
              type="button"
              onClick={() => {
                setSignatureOffset({ x: 0, y: 0 });
                setSigImgOffset({ x: 0, y: 0 });
                setStampOffset({ x: 0, y: 0 });
                setStampHeightOverride(null);
                setSignatureHeight(defaultSignatureHeight(pageSize === 'A5', settings?.ceoSignatureHeight));
                setBodyOffsetX(0);
                setBodyPaddingX(0);
              }}
              className="w-full py-1.5 bg-[#FAF5F1] hover:bg-rose-50 text-rose-700 rounded-xl font-bold border border-rose-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-[11px]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>بازنشانی تمام تنظیمات</span>
            </button>
          </aside>
        )}

        {/* Expandable Action Box for Sign / Refer / Reject */}
        {isOpen && letter && !letter.id.startsWith('new') && (
          <div className="px-3 sm:px-6 py-2 bg-[#FAF5F1] border-b border-[#EBDBCE]" data-letter-views>
            <ViewHistory kind="letter" id={letter.id} />
          </div>
        )}
        {actionTab === 'SIGN' && canSign && signPanel(false)}

        {actionTab === 'REFER' && (
          <div className="bg-amber-50 p-4 border-b border-amber-200 flex flex-col gap-3 animate-in slide-in-from-top-2">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-4 space-y-1">
                <label className="block text-[11px] font-bold text-amber-950">
                  ارجاع به کاربر / همکار:
                </label>
                <PersonPicker title="ارجاع به کاربر / همکار" items={staffItems(referralCandidates)} value={referToUserId} onChange={setReferToUserId} placeholder={referralCandidates.length === 0 ? 'کسی با مجوز نامه‌نگاری پیدا نشد' : 'انتخاب کنید…'} />
              </div>

              <div className="sm:col-span-8 space-y-1">
                <label className="block text-[11px] font-bold text-amber-950">
                  دستور، پی‌نوشت یا علت ارجاع نامه:
                </label>
                <input
                  type="text"
                  value={referComment}
                  onChange={(e) => setReferComment(e.target.value)}
                  placeholder="مثال: جناب آقای حسینی، لطفاً بررسی و نتیجه اعلام فرمایید."
                  className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs text-[#3A241F] focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionTab('NONE')}
                className="px-3 py-1.5 text-xs text-gray-600 hover:bg-white rounded-xl"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmRefer}
                className="flex items-center gap-1.5 px-5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer active:scale-95"
              >
                <Send className="w-3.5 h-3.5" />
                <span>ثبت ارجاع نامه</span>
              </button>
            </div>
          </div>
        )}

        {actionTab === 'REJECT' && (
          <div className="bg-rose-50 p-4 border-b border-rose-200 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5 w-full sm:w-auto flex-1">
              <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="flex-1 space-y-1">
                <label className="block text-[11px] font-bold text-rose-950">
                  دلیل عدم تایید / علت رد پیش‌نویس نامه:
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="علت رد نامه (عدم تایید ردیف اعتباری، نیاز به اصلاح متن و...)"
                  className="w-full px-3 py-1.5 bg-white border border-rose-300 rounded-xl text-xs text-[#3A241F] focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => setActionTab('NONE')}
                className="px-3 py-1.5 text-xs text-gray-600 hover:bg-white rounded-xl"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmReject}
                className="flex items-center gap-1.5 px-5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer active:scale-95"
              >
                <XCircle className="w-4 h-4" />
                <span>ثبت رد نامه</span>
              </button>
            </div>
          </div>
        )}

        {/* Prominent Attachment Banner for Reviewer / CEO before signing */}
        {attachment.exists && (
          <div className="bg-amber-50/90 border-b border-amber-200 px-6 py-2.5 flex items-center justify-between gap-3 text-xs shrink-0 flex-wrap">
            <div className="flex items-center gap-2 text-amber-950 font-bold">
              <span className="w-6 h-6 rounded-lg bg-amber-200 text-amber-800 flex items-center justify-center">
                <Paperclip className="w-3.5 h-3.5" />
              </span>
              <span>این نامه دارای مدرک / اسکن پیوست می‌باشد:</span>
              <span className="font-mono text-[#6E1B1B] bg-white px-2 py-0.5 rounded-md border border-amber-200">
                {letter.attachmentFileName || 'سند_پیوست'} ({toPersianDigits(letter.attachmentFileSize || '')})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!attachment.url && (
                <span className="text-[11px] font-bold text-amber-800">
                  {attachment.loading ? 'در حال دریافت مستقیم از سیستم فرستنده...' : attachment.error}
                  {attachment.error && (
                    <button type="button" onClick={attachment.retry} className="underline mr-2 cursor-pointer">
                      تلاش مجدد
                    </button>
                  )}
                </span>
              )}
              <a
                href={attachment.url ?? undefined}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 px-3 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>مشاهده فایل پیوست / اسکن قبل از امضا</span>
              </a>
              <a
                href={attachment.url ?? undefined}
                download={letter.attachmentFileName || 'پیوست_نامه'}
                className="flex items-center gap-1 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود پیوست</span>
              </a>
            </div>
          </div>
        )}

        {/* Paper Document Canvas Container (the signer's column sits at its left on wide screens) */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className={`flex-1 min-w-0 overflow-auto ${scaled ? 'p-2 block' : 'p-4 sm:p-8 flex justify-center'} bg-[#E5DCD2]/60`}>
          
          {/* Virtual Official Paper Sheet */}
          {pagedView && actionTab !== 'SIGN' ? (
            <iframe title="نمای صفحه‌ها" data-paged-view srcDoc={makeHtmlRef.current()} className="w-full h-full min-h-[70vh] bg-[#EFE8E1] rounded-xl border-0" />
          ) : (
          <ScaledPaper enabled={scaled} width={(({ A4: 720, A5: 580, Letter: 700, Letterhead: 740 } as Record<string, number>)[pageSize] ?? 720)} zoom={zoom}>
          <div
            ref={sheetRef}
            style={{ fontFamily: bodyFontFamily || chosenFont.fontFamily, ...(letter.letterhead && !letter.letterhead.image ? { paddingTop: letterheadPad(letter.letterhead.id, paperWidth(pageSize)), paddingBottom: letterheadPad(letter.letterhead.id, paperWidth(pageSize)) - 2 } : {}), ...letterheadBackground(letter.letterhead) }}
            className={`bg-white rounded-2xl shadow-2xl border border-[#C98B6A]/30 w-full shrink-0 text-[#3A241F] flex flex-col justify-between relative transition-all overflow-x-clip ${
              pageSize === 'A5'
                ? `${scaled ? '' : 'max-w-[580px]'} min-h-[820px] ${scaled ? 'p-7' : 'p-4 sm:p-7'} text-xs`
                : pageSize === 'Letter'
                ? `${scaled ? '' : 'max-w-[700px]'} min-h-[906px] ${scaled ? 'p-9' : 'p-5 sm:p-9'} text-xs`
                : `${scaled ? '' : 'max-w-[720px]'} min-h-[1018px] ${scaled ? 'p-10' : 'p-6 sm:p-10'} text-xs`
            }`}
          >
            <PageGuides targetRef={sheetRef} paper={pageSize === 'Letter' ? 'Letter' : pageSize === 'A5' ? 'A5' : 'A4'} spacers={guideSpacers} ys={pageBreaks} />
            {letter.letterhead && !letter.letterhead.image && (
              <>
                <div className="absolute inset-x-0 top-0 pointer-events-none rounded-t-2xl overflow-hidden" dangerouslySetInnerHTML={{ __html: letterheadSvg(letter.letterhead.id, 'top') }} />
                <div className="absolute inset-x-0 bottom-0 pointer-events-none rounded-b-2xl overflow-hidden" dangerouslySetInnerHTML={{ __html: letterheadSvg(letter.letterhead.id, 'bottom') }} />
              </>
            )}
            {!isSigned && !isRejected && <div className="absolute inset-0 pointer-events-none z-20 rounded-2xl" style={{ backgroundImage: UNSIGNED_WATERMARK, backgroundRepeat: 'repeat' }} />}
            {/* Header Component */}
            <div className={`pb-2 ${pageSize === 'A5' ? 'mb-2 space-y-2' : 'mb-4 space-y-3'} shrink-0`}>
              <div className="relative flex items-start justify-between min-h-[50px]">
                {/* Right: Company Info & Emblem */}
                <div style={{ transform: `translate(${orgOffset.x}px, ${orgOffset.y}px)` }} className={`space-y-0.5 min-w-0 ${(letter.orgTextScale || 1) > 1.2 ? 'max-w-[60%]' : 'max-w-[50%]'}`}>
                  <div className="flex items-center gap-2">
                    {settings.companyLogoUrl && showLogo ? (
                      <div
                        style={{
                          transform: `translate(${letter.logoOffsetX || 0}px, ${letter.logoOffsetY || 0}px)`,
                          width: `${logoPx}px`,
                          height: `${logoPx}px`,
                          maxHeight: `${logoPx}px`,
                        }}
                        className="flex items-center justify-center shrink-0 p-0"
                      >
                        <img
                          src={settings.companyLogoUrl}
                          alt="لوگوی شرکت"
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                    ) : null}
                    <div style={{ transform: `translate(${letter.orgTextOffsetX || 0}px, ${letter.orgTextOffsetY || 0}px)` }} className={`flex-1 min-w-0 ${showOrgName ? '' : 'hidden'}`}>
                      {isEditable ? (
                        <>
                          <input
                            type="text"
                            value={headerCompanyTitle}
                            onChange={(e) => setHeaderCompanyTitle(e.target.value)}
                            placeholder="نام شرکت / سازمان"
                            title="نام سازمان در سربرگ (قابل ویرایش دستی قبل از امضا)"
                            className={`font-black text-[#3A241F] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none w-full px-0.5 truncate ${
                              pageSize === 'A5' ? 'text-xs' : 'text-sm'
                            }`}
                            style={orgFont(pageSize === 'A5' ? 12 : 14)}
                          />
                          <input
                            type="text"
                            value={headerCompanySubtitle}
                            onChange={(e) => setHeaderCompanySubtitle(e.target.value)}
                            placeholder="عنوان زیرین سربرگ"
                            title="عنوان زیرین سربرگ (قابل ویرایش دستی قبل از امضا)"
                            className={`text-[#8C6F66] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none w-full px-0.5 truncate ${
                              pageSize === 'A5' ? 'text-[9px]' : 'text-[10px]'
                            }`}
                            style={orgFont(pageSize === 'A5' ? 9 : 10)}
                          />
                        </>
                      ) : (
                        <>
                          <h1 style={orgFont(pageSize === 'A5' ? 12 : 14)} className={`font-black text-[#3A241F] truncate ${pageSize === 'A5' ? 'text-xs' : 'text-sm'}`}>{headerCompanyTitle}</h1>
                          <div style={orgFont(pageSize === 'A5' ? 9 : 10)} className={`text-[#8C6F66] truncate ${pageSize === 'A5' ? 'text-[9px]' : 'text-[10px]'}`}>{headerCompanySubtitle}</div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Center: Title Field («به نام خدا» - Always Mathematically Centered & Vertically Draggable) */}
                <div
                  className="absolute left-1/2 flex items-center justify-center z-10 select-none pointer-events-auto"
                  style={{
                    top: '8px',
                    transform: `translate(calc(-50% + ${headerCenterOffset.x}px), ${letter.letterhead ? Math.max(headerCenterOffset.y, 0) : headerCenterOffset.y}px)`,
                  }}
                >
                  {isEditable && !layoutFrozen && (
                    <div
                      onPointerDown={handleMouseDownOnCenterTitle} data-drag-handle
                      className="cursor-grab active:cursor-grabbing p-1 text-[#8C6F66] hover:text-[#6E1B1B] select-none"
                      title="برای جابه‌جایی «به نام خدا»، با ماوس بکشید (Drag)"
                    >
                      <Move className="w-3 h-3" />
                    </div>
                  )}
                  {isEditable ? (
                    <input
                      type="text"
                      value={headerCenterTitle}
                      onChange={(e) => setHeaderCenterTitle(toPersianDigits(e.target.value))}
                      placeholder="« به نام خدا »"
                      title="عنوان بالای نامه در سربرگ (بدون حاشیه)"
                      style={{ fontFamily: headerCenterFontFamily }}
                      className={`font-black text-[#6E1B1B] bg-transparent border-b border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none text-center px-1 py-0.5 ${
                        pageSize === 'A5' ? 'text-[11px] max-w-[130px]' : 'text-xs max-w-[180px]'
                      }`}
                    />
                  ) : (
                    headerCenterTitle && (
                      <span style={{ fontFamily: headerCenterFontFamily }} className={`font-black text-[#6E1B1B] text-center ${pageSize === 'A5' ? 'text-[11px]' : 'text-xs'}`}>
                        {headerCenterTitle}
                      </span>
                    )
                  )}
                </div>

                {/* Left: Metadata Boxes (No, Date, Attach) - Draggable & Anchored to Left */}
                <div
                  style={{
                    transform: `translate(${metaOffset.x}px, ${metaOffset.y}px)`,
                  }}
                  className="font-medium text-[#3A241F] text-right shrink-0 relative group/meta select-none"
                  dir="rtl"
                >
                  {isEditable && !layoutFrozen && (
                    <div
                      onPointerDown={handleMouseDownOnMeta} data-drag-handle
                      className="opacity-60 group-hover/meta:opacity-100 transition-opacity absolute -top-5 left-0 bg-[#FAF5F1] hover:bg-amber-100 text-[#8C6F66] hover:text-[#6E1B1B] border border-[#EBDBCE] px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-1 cursor-grab active:cursor-grabbing z-10 shadow-2xs"
                      title="برای جابه‌جایی کادر شماره، تاریخ و پیوست با ماوس بکشید (Drag)"
                    >
                      <Move className="w-2.5 h-2.5 text-[#C98B6A]" />
                      <span>جابه‌جایی مشخصات</span>
                    </div>
                  )}
                  <div style={letterMetaGridStyle(pageSize === 'A5', letter.fx?.metaRowGap)}>
                  <>
                    <span style={{ order: letter.fx?.dateFirst ? 3 : 1 }} className="text-[#8C6F66] font-bold">{showNo ? 'شماره:' : ''}</span>
                    {isEditable ? (
                      <input
                        type="text"
                        style={{ order: letter.fx?.dateFirst ? 4 : 2 }}
                        value={headerNumber}
                        onChange={(e) => setHeaderNumber(toPersianDigits(e.target.value))}
                        placeholder="شماره نامه"
                        title="شماره نامه در سربرگ (قابل ویرایش قبل از امضا)"
                        className={`font-bold text-[#3A241F] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none text-right px-0.5 py-0 h-[1.45em] ${
                          'w-full min-w-0'
                        }`}
                      />
                    ) : (
                      <b style={{ order: letter.fx?.dateFirst ? 4 : 2 }} className="font-bold text-[#3A241F]">{toPersianDigits(headerNumber)}</b>
                    )}
                  </>
                  <>
                    <span style={{ order: letter.fx?.dateFirst ? 1 : 3 }} className="text-[#8C6F66] font-bold">{showDate ? 'تاریخ:' : ''}</span>
                    {isEditable ? (
                      <input
                        type="text"
                        style={{ order: letter.fx?.dateFirst ? 2 : 4 }}
                        value={headerDate}
                        onChange={(e) => setHeaderDate(toPersianDigits(e.target.value))}
                        placeholder="تاریخ نامه"
                        title="تاریخ ثبت در سربرگ (قابل ویرایش قبل از امضا)"
                        className={`font-mono font-bold text-[#3A241F] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none text-right px-0.5 py-0 h-[1.45em] ${
                          'w-full min-w-0'
                        }`}
                      />
                    ) : (
                      <b style={{ order: letter.fx?.dateFirst ? 2 : 4 }} className="font-bold text-[#3A241F]">{toPersianDigits(headerDate)}</b>
                    )}
                  </>
                  <>
                    <span style={{ order: 5 }} className="text-[#8C6F66] font-bold">{showAtt ? 'پیوست:' : ''}</span>
                    {isEditable ? (
                      <input
                        type="text"
                        style={{ order: 6 }}
                        value={headerAttachment}
                        onChange={(e) => setHeaderAttachment(e.target.value)}
                        placeholder="وضعیت پیوست"
                        title="وضعیت پیوست در سربرگ (قابل ویرایش قبل از امضا)"
                        className={`font-bold text-[#3A241F] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none text-right px-0.5 py-0 h-[1.45em] ${
                          'w-full min-w-0'
                        }`}
                      />
                    ) : (
                      <b style={{ order: 6 }} className="font-bold text-[#3A241F]">{headerAttachment}</b>
                    )}
                  </>
                  </div>
                </div>
              </div>

              {/* Subject Field (Draggable) */}
              <div
                className={`pt-2 flex items-center gap-2 text-xs font-bold relative ${showSubject ? '' : 'hidden'}`}
                style={{
                  transform: `translate(${subjectOffset.x}px, ${subjectOffset.y}px)`,
                }}
              >
                {isEditable && !layoutFrozen && (
                  <div
                    onPointerDown={handleMouseDownOnSubject} data-drag-handle
                    className="cursor-grab active:cursor-grabbing p-1 text-[#8C6F66] hover:text-[#6E1B1B] select-none flex items-center gap-1"
                    title="برای جابه‌جایی خط موضوع نامه، با ماوس بکشید (Drag)"
                  >
                    <Move className="w-3 h-3 text-[#C98B6A]" />
                  </div>
                )}
                <span className="text-[#6E1B1B] shrink-0 font-black">موضوع نامه:</span>
                {isEditable ? (
                  <input
                    type="text"
                    value={headerSubject}
                    onChange={(e) => setHeaderSubject(e.target.value)}
                    placeholder="موضوع نامه اداری"
                    title="موضوع نامه (قابل ویرایش قبل از امضا)"
                    className="text-[#3A241F] font-black bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none w-full px-1 py-0.5"
                  />
                ) : (
                  <span className="text-[#3A241F] font-black">{headerSubject}</span>
                )}
              </div>
            </div>

            {/* Letter Content / Body */}
            <div
              style={{
                paddingLeft: `${bodyPaddingX}px`,
                paddingRight: `${bodyPaddingX}px`,
                transform: `translate(${bodyOffsetX}px, ${bodyOffsetY}px)`,
                fontFamily: bodyFontFamily || chosenFont.fontFamily,
                fontSize: selectedFontSize,
              }}
              className="py-4 text-xs leading-relaxed min-h-[160px] relative group/body"
            >
              {isEditable ? (
                <>
                <div
                  ref={editorBodyRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(e) => setCustomBody(e.currentTarget.innerHTML)}
                  onBlur={(e) => setCustomBody(e.currentTarget.innerHTML)}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(customBody) }}
                  className="w-full focus:outline-none min-h-[160px] text-[#222] border border-transparent hover:border-amber-200/60 focus:border-amber-400 rounded-xl p-2 transition-all"
                  style={{
                    fontFamily: bodyFontFamily || chosenFont.fontFamily,
                    fontSize: selectedFontSize,
                    lineHeight: 2.2,
                    textAlign: 'justify',
                  }}
                  title="متن نامه (مستقیماً کلیک کرده و ویرایش کنید)"
                />
                <TableTools editorRef={editorBodyRef} enabled={isEditable} />
                </>
              ) : (
                <div
                  ref={bodyViewRef}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(customBody) }}
                  className="w-full min-h-[160px] text-[#222] p-2 leading-relaxed"
                  style={{
                    fontFamily: bodyFontFamily || chosenFont.fontFamily,
                    fontSize: selectedFontSize,
                    lineHeight: 2.2,
                    textAlign: 'justify',
                  }}
                />
              )}
            </div>

              {/* Attached Document / Scan View & Download */}
              {attachment.exists && (
                <div className="my-4 p-4 bg-[#FAF5F1] rounded-2xl border border-amber-200 text-right space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                        <Paperclip className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-black text-xs text-[#3A241F]">
                          پیوست ضمیمه: {letter.attachmentFileName || 'سند پیوست / اسکن نامه'}
                        </div>
                        {letter.attachmentFileSize && (
                          <div className="text-[10px] text-[#8C6F66] font-mono font-bold">
                            حجم: {toPersianDigits(letter.attachmentFileSize)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!attachment.url && (
                <span className="text-[11px] font-bold text-amber-800">
                  {attachment.loading ? 'در حال دریافت مستقیم از سیستم فرستنده...' : attachment.error}
                  {attachment.error && (
                    <button type="button" onClick={attachment.retry} className="underline mr-2 cursor-pointer">
                      تلاش مجدد
                    </button>
                  )}
                </span>
              )}
              <a
                        href={attachment.url ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>مشاهده پیوست</span>
                      </a>
                      <a
                        href={attachment.url ?? undefined}
                        download={letter.attachmentFileName || 'پیوست_نامه'}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>دانلود پیوست</span>
                      </a>
                    </div>
                  </div>

                  {attachment.isImage && attachment.url && (
                    <div className="pt-2 border-t border-[#EBDBCE]/60 text-center">
                      <img
                        src={attachment.url ?? undefined}
                        alt="پیش‌نمایش پیوست"
                        className="max-h-[350px] mx-auto rounded-xl shadow-md border border-gray-200 object-contain"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Uploaded Scan Attachment Preview if available */}
              {letter.fileDataUrl && letter.category === 'image' && (
                <div className="my-4 p-3 bg-[#FAF5F1] rounded-2xl border border-[#EBDBCE] text-center">
                  <div className="text-[11px] font-bold text-[#8C6F66] mb-2">تصویر سند اسکن‌شده ضمیمه نامه:</div>
                  <img
                    src={letter.fileDataUrl}
                    alt="تصویر نامه"
                    className="max-h-[350px] mx-auto rounded-xl shadow-md border border-gray-200 object-contain"
                  />
                </div>
              )}

            {/* Referral Chain & History inside Document */}
            {letter.referrals && letter.referrals.length > 0 && (
              <div className="my-4 bg-[#FAF5F1] p-3 rounded-2xl border border-[#EBDBCE] space-y-2 text-[10px]">
                <div className="flex items-center gap-1.5 font-bold text-[#6E1B1B]">
                  <History className="w-3.5 h-3.5" />
                  <span>گردش نامه، ارجاعات و پاراف‌های اداری:</span>
                </div>
                <div className="space-y-1.5 pr-2 border-r-2 border-[#C98B6A]">
                  {letter.referrals.map((ref) => (
                    <div key={ref.id} className="text-[#3A241F] leading-relaxed">
                      <span className="font-black text-[#6E1B1B]">{ref.fromUser.fullName}</span> ➔ ارجاع به: <span className="font-black text-emerald-800">{ref.toUser.fullName} ({ref.toUser.departmentName})</span>
                      <span className="text-[#8C6F66] mr-1 font-mono">[{toPersianDigits(ref.date)}]</span>:
                      <div className="bg-white p-1.5 rounded-lg border border-[#EBDBCE] mt-0.5 text-[#503730] italic">
                        "{ref.comment}"
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Signature & Official Seal Section (Draggable before signing) */}
            <div className={`${pageSize === 'A5' ? 'mt-4 pt-1 min-h-[90px]' : 'mt-8 pt-2 min-h-[140px]'} flex justify-end items-end relative`}>
              <div className={`text-center ${pageSize === 'A5' ? 'min-w-[170px]' : 'min-w-[220px]'} flex ${letter.fx?.signerBelow ? 'flex-col-reverse' : 'flex-col'} items-center relative select-none`}>
              {/* CEO name & title — draggable on its own; the signature image and stamp below are independent objects */}
              <div
                onPointerDown={handleMouseDownOnSignature} data-drag-handle
                style={{
                  transform: `translate(${signatureOffset.x}px, ${signatureOffset.y}px)`,
                  cursor: isEditable && !layoutFrozen ? (isDraggingSig ? 'grabbing' : 'grab') : 'default',
                }}
                className={`text-center w-fit max-w-full space-y-0.5 flex flex-col items-center relative select-none transition-shadow ${
                  isEditable && !layoutFrozen
                    ? isDraggingSig
                      ? 'opacity-90 scale-102 z-30 ring-2 ring-amber-500 rounded-lg px-1 bg-amber-50/60 shadow-lg'
                      : 'z-10 hover:ring-2 hover:ring-amber-400/60 rounded-lg px-1 group/sig cursor-grab hover:bg-amber-50/30'
                    : 'z-10'
                }`}
                title={
                  isEditable && !layoutFrozen
                    ? 'نام و سمت مدیرعامل (برای جابه‌جایی با ماوس درگ کنید)'
                    : 'امضای رسمی تایید شده'
                }
              >
                {/* Interactive Drag Badge for Pre-signing Mode */}
                {isEditable && !layoutFrozen && (
                  <div className="absolute -top-7 left-1/2 -translate-x-1/2 opacity-0 group-hover/sig:opacity-100 transition-opacity bg-[#3A241F] text-white text-[9px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap pointer-events-none flex items-center gap-1 z-40">
                    <Move className="w-2.5 h-2.5 text-amber-400" />
                    <span>نام و سمت را بکشید و جابه‌جا کنید (Drag)</span>
                  </div>
                )}

                {isEditable ? (
                  <div className="w-fit max-w-full space-y-0.5 flex flex-col items-center">
                    <input
                      type="text"
                      value={customSignerName || ceoName}
                      onChange={(e) => setCustomSignerName(e.target.value)}
                      placeholder="نام مدیرعامل"
                      style={{
                        fontFamily: signerFontFamily || chosenFont.fontFamily,
                        fontSize: `${signerFontSize || 18}px`,
                        lineHeight: pageSize === 'A5' ? 1.5 : 1.6,
                        fieldSizing: 'content',
                        minWidth: '4ch',
                      } as React.CSSProperties}
                      className="font-black text-center text-[#1a1a1a] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none max-w-full px-1 cursor-text"
                      title="نام مدیرعامل (قابل ویرایش قبل از امضا)"
                    />
                    <input
                      type="text"
                      value={customSignerTitle || ceoTitle}
                      onChange={(e) => setCustomSignerTitle(e.target.value)}
                      placeholder="سمت سازمانی"
                      style={{
                        fontFamily: signerFontFamily || chosenFont.fontFamily,
                        fontSize: `${Math.max(14, (signerFontSize || 18) - 2)}px`,
                        lineHeight: pageSize === 'A5' ? 1.5 : 1.6,
                        fieldSizing: 'content',
                        minWidth: '4ch',
                      } as React.CSSProperties}
                      className="text-center text-[#71554C] bg-transparent border-b border-dashed border-transparent hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none max-w-full px-1 font-medium cursor-text"
                      title="سمت سازمانی (قابل ویرایش قبل از امضا)"
                    />
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        fontFamily: signerFontFamily || chosenFont.fontFamily,
                        fontSize: `${signerFontSize || 18}px`,
                        lineHeight: pageSize === 'A5' ? 1.5 : 1.6,
                      }}
                      className="font-black text-[#1a1a1a]"
                    >
                      {customSignerName || ceoName}
                    </div>
                    <div
                      style={{
                        fontFamily: signerFontFamily || chosenFont.fontFamily,
                        fontSize: `${Math.max(14, (signerFontSize || 18) - 2)}px`,
                        lineHeight: pageSize === 'A5' ? 1.5 : 1.6,
                      }}
                      className="text-[#71554C] font-medium"
                    >
                      {customSignerTitle || ceoTitle}
                    </div>
                  </>
                )}

              </div>

                <div
                  data-sign-area
                  style={{ height: `${signatureAreaHeight(pageSize === 'A5', pageSize === 'A5' ? Math.min(signatureHeight, 300) : signatureHeight, effectiveStampHeight)}px` }}
                  className={`${pageSize === 'A5' ? 'my-0.5' : 'my-1'} relative w-full`}
                >
                  {/* Signature & Stamp Images */}
                  {(signatureImg || stampImg) && (
                    <div className="absolute inset-0 select-none">
                      {signatureImg && (
                        <DraggableImage
                          src={signatureImg}
                          alt="امضای مدیرعامل"
                          height={pageSize === 'A5' ? Math.min(signatureHeight, 300) : signatureHeight}
                          offset={sigImgOffset}
                          editable={isEditable}
                          onOffsetChange={setSigImgOffset}
                          onHeightChange={setSignatureHeight}
                          anchorLeft={SIGNATURE_ANCHOR_LEFT}
                          scale={zoom}
                          opacityClass={!isSigned ? 'opacity-90' : ''}
                        />
                      )}

                      {stampImg && (
                        <DraggableImage
                          src={stampImg}
                          alt="مهر رسمی سازمان"
                          height={effectiveStampHeight}
                          offset={stampOffset}
                          editable={isEditable}
                          onOffsetChange={setStampOffset}
                          onHeightChange={setStampHeightOverride}
                          anchorLeft={STAMP_ANCHOR_LEFT}
                          scale={zoom}
                          opacityClass={!isSigned ? 'opacity-85' : 'opacity-95'}
                        />
                      )}
                    </div>
                  )}

                  {isRejected && (
                    <div className="h-12 w-48 border border-rose-300 rounded-xl flex items-center justify-center text-[10px] text-rose-800 bg-rose-50/80 font-bold">
                      (پیش‌نویس رد شده است)
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* the free height of the paper goes under the signature: with no footer note (and no letterhead text) nothing else takes it and the paper's «justify-between» pushed the signature down onto the footer */}
            <div className="grow basis-0 shrink-0" aria-hidden data-footer-spacer />

            {letter.copyTo && letter.copyTo.length > 0 && (
              <div className="mt-auto pt-4 text-[11px] leading-6 font-bold text-[#3A241F] shrink-0" data-copy-to>
                <div className="text-[#6E1B1B]">رونوشت:</div>
                {letter.copyTo.map((c) => <div key={c}>{c}</div>)}
              </div>
            )}

            {letter.letterhead && letterheadFooterText(letter.letterhead) && (
              <div className={`${letter.copyTo && letter.copyTo.length > 0 ? '' : 'mt-auto'} pt-2 text-center text-[10.5px] font-bold leading-6 px-2`} style={{ color: letterheadColor(letter.letterhead.id), transform: 'none' }}>
                {toPersianDigits(letterheadFooterText(letter.letterhead))}
              </div>
            )}

            {/* Document Footer (Clean official note) */}
            {(isEditable
              ? (letter.showFooterNote !== false && settings.showFooterNote !== false && settings.letterNumbering?.showFooterNote !== false)
              : (letter.showFooterNote !== undefined
                  ? letter.showFooterNote
                  : (settings.showFooterNote !== false && settings.letterNumbering?.showFooterNote !== false))
            ) && (
              <div dir="rtl" className={`${letter.letterhead && letterheadFooterText(letter.letterhead) ? '' : 'mt-auto'} ${pageSize === 'A5' ? 'pt-2 text-[9px]' : 'pt-3 text-[10px]'} text-[#8C6F66] flex items-center justify-between shrink-0`}>
                <MoveBox offset={{ x: Math.min(Math.max(footerNoteOffset.x, 0), 470), y: Math.min(Math.max(footerNoteOffset.y, -60), 0) }} onChange={setFooterNoteOffset} locked={!isEditable || layoutFrozen} scale={zoom} className="p-1 -m-1 mr-auto relative z-20 whitespace-nowrap shrink-0 w-max overflow-visible" data-footer-note>
                {isEditable ? (
                  <input
                    type="text"
                    value={footerNote}
                    onChange={(e) => setFooterNote(toPersianDigits(e.target.value))}
                    placeholder="متن پاورقی نامه"
                    className={`w-full bg-transparent border-b border-transparent hover:border-dashed hover:border-[#C98B6A] focus:border-[#6E1B1B] focus:outline-none ${pageSize === 'A5' ? 'text-[9px]' : 'text-[10px]'} text-[#8C6F66]`}
                    title="متن پاورقی نامه (قابل ویرایش دستی قبل از امضا)"
                  />
                ) : (
                  <div>{footerNote || settings.letterNumbering?.defaultFooterNote || settings.defaultFooterNote || 'سامانه مکاتبات و اسناد رسمی اداری'}</div>
                )}
                </MoveBox>
              </div>
            )}
          </div>
          </ScaledPaper>
          )}
        </div>
        {actionTab === 'SIGN' && canSign && signPanel(true)}
        </div>

        {/* Bottom tools on a phone: one small arrow; the menu opens upwards with everything and folds away after a choice */}
        <div className="sm:hidden relative shrink-0 bg-white border-t border-[#EBDBCE]" data-tools-fold>
          <button type="button" onClick={() => setToolsOpen((v) => !v)} className="w-full h-9 flex items-center justify-center gap-1.5 text-[11px] font-black text-[#3A241F] cursor-pointer" aria-expanded={toolsOpen} aria-label="ابزارهای نامه">
            {toolsOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            <span>بزرگ‌نمایی، دانلود و چاپ</span>
          </button>
          {toolsOpen && (
            <>
              <div className="fixed inset-0 z-[60]" onClick={() => setToolsOpen(false)} />
              <div className="absolute bottom-full inset-x-0 z-[61] bg-white border-t border-x border-[#EBDBCE] rounded-t-2xl shadow-2xl p-3 space-y-3" data-tools-panel>
                <div className="flex items-center gap-1.5 text-xs text-[#8C6F66]">
                  <span className="shrink-0">گیرندگان:</span>
                  <span className="font-bold text-[#3A241F] truncate">{letter.recipients?.map((r) => r.fullName).join(', ') || '---'}</span>
                </div>
                <div className="flex justify-center"><ZoomBar inline zoom={zoom} onIn={fitZ.zoomIn} onOut={fitZ.zoomOut} onFit={() => { fitZ.reset(); setToolsOpen(false); }} /></div>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  {isSigned && <LetterDownloadMenu transfer={letter} overrides={printOverrides} />}
                  <button type="button" onClick={() => { setToolsOpen(false); handleDownloadCustomPdf(); }} className="px-3.5 py-2 bg-[#6E1B1B] text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1.5">
                    <Printer className="w-3.5 h-3.5" /><span>چاپ / PDF</span>
                  </button>
                  <button type="button" onClick={onClose} className="px-3.5 py-2 bg-gray-100 text-[#3A241F] text-xs font-bold rounded-xl cursor-pointer">بستن</button>
                </div>
              </div>
            </>
          )}
        </div>
        {/* Bottom Bar Outside Canvas */}
        <div className="bg-white px-4 sm:px-6 py-2.5 border-t border-[#EBDBCE] hidden sm:flex items-center sm:justify-between gap-3 shrink-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0" style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
          <div className="flex items-center gap-1.5 text-xs text-[#8C6F66] truncate max-w-[180px] sm:max-w-none">
            <span className="shrink-0">گیرندگان:</span>
            <span className="font-bold text-[#3A241F] truncate">{letter.recipients?.map((r) => r.fullName).join(', ') || '---'}</span>
          </div>
          <ZoomBar inline zoom={zoom} onIn={fitZ.zoomIn} onOut={fitZ.zoomOut} onFit={fitZ.reset} />

          <div className="flex items-center gap-2 shrink-0">
            {isSigned && <LetterDownloadMenu transfer={letter} overrides={printOverrides} />}
            <button
              type="button"
              onClick={handleDownloadCustomPdf}
              className="px-3.5 py-2 bg-[#6E1B1B] hover:bg-[#D34A32] text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>چاپ / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-[#3A241F] text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              بستن
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* POPUP LETTER TEXT & CONTENT EDITOR MODAL */}
      {/* ========================================================================= */}
      {showBodyEditorModal && (
        <WordEditorPopup
          initialBody={customBody}
          initialSubject={headerSubject}
          initialCenterTitle={headerCenterTitle}
          initialFooterNote={footerNote}
          bodyFontFamily={bodyFontFamily || chosenFont.fontFamily}
          availableFonts={allFonts}
          onSave={(body, subject, centerTitle, footerNoteVal, fontFamily) => {
            setCustomBody(body);
            setHeaderSubject(subject);
            setHeaderCenterTitle(centerTitle);
            setFooterNote(footerNoteVal);
            setBodyFontFamily(fontFamily);
            setShowBodyEditorModal(false);
          }}
          onClose={() => setShowBodyEditorModal(false)}
        />
      )}
      {confirmSign && createPortal(
        <div className="fixed inset-0 z-[320] flex items-start sm:items-center justify-center bg-black/55 backdrop-blur-xs p-3 pt-[12vh] sm:pt-3" onMouseDown={() => setConfirmSign(false)} data-sign-confirm data-confirm-dialog>
          <div dir="rtl" onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-emerald-200 p-5 space-y-4 text-right animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Award className="w-6 h-6" />
              </span>
              <div>
                <div className="font-black text-sm text-[#3A241F]">{!showSig && !showStamp ? 'تأیید نهایی نامه (بدون امضا و مهر)' : 'امضای نهایی نامه'}</div>
                <div className="text-[11px] font-bold text-[#8C6F66] leading-5">{!showSig && !showStamp ? 'نامه بدون امضا و مهر تأیید و قفل می‌شود و آمادهٔ چاپ است؛ دیگر تغییر نمی‌کند.' : 'با تأیید، نامه امضا و قفل می‌شود و دیگر تغییر نمی‌کند.'}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-black" data-sign-confirm-state>
              {([
                ['امضا', haveSig, showSig],
                ['مهر', haveStamp, showStamp],
              ] as const).map(([name, have, on]) => (
                <div key={name} className={`rounded-xl border px-3 py-2 ${!have ? 'bg-rose-50 border-rose-200 text-rose-700' : on ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                  {name}: {!have ? 'ندارد' : on ? 'روی نامه می‌نشیند' : 'گذاشته نشده'}
                </div>
              ))}
            </div>
            <div>
              <label className="block text-[11px] font-black text-[#3A241F] mb-1">دستور یا پاراف (اختیاری)</label>
              <input
                type="text"
                dir="rtl"
                autoFocus
                value={signComment}
                onChange={(e) => setSignComment(toPersianDigits(e.target.value))}
                onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmSign(); }}
                placeholder="تایید و امضا شد"
                className="w-full h-11 px-3 bg-white border border-emerald-300 rounded-xl text-sm text-[#3A241F] focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={isSubmitting} onClick={handleConfirmSign} className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md cursor-pointer active:scale-95 flex items-center justify-center gap-1.5">
                <Check className="w-4 h-4" />
                {!showSig && !showStamp ? 'تأیید نهایی' : 'تأیید و امضا'}
              </button>
              <button type="button" onClick={() => setConfirmSign(false)} className="px-5 h-11 rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] text-[#3A241F] font-black text-sm cursor-pointer">
                انصراف
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
