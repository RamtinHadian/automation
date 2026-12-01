import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { ImportRulesDialog } from './ImportRulesDialog';
import { applyFieldRules, nameKey, patchFor, resolveRules } from '../../lib/importRules';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Upload, X, Download } from 'lucide-react';
import { Customer, CustomerStatus } from '../../types';
import { downloadCsv } from '../../lib/csv';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { useSepidarConnected } from '../../lib/sepidarCustomerFields';
import { importFields, ImportField, guessMapping, importDate, importGender, importKind, isCompleteMobile, normPhone, normText, readTable, sampleCsv, standardize, downloadStandardSheet } from '../../lib/customerImport';

/** Sepidar writes an address as «شهر, نشانی»: the city is the first part (the whole text is kept as it is). */
const cityOfAddress = (a: string) => {
  const parts = String(a || '').split(/[,،]/);
  return parts.length > 1 ? parts[0].trim() : '';
};

const uid = () => 'cu-' + Math.random().toString(36).substring(2, 10);
const sel = 'w-full px-3 py-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs outline-hidden';

/** Bulk-add customers from an Excel / CSV file exported from the accounting program. */
type KindId = 'PERSON' | 'COMPANY' | 'SHOP';
const KIND_FA: Record<string, string> = { PERSON: 'حقیقی', COMPANY: 'حقوقی', SHOP: 'فروشگاه' };
/** What changes in a customer when his kind changes to the one in the file: the kind, and the name of the company / the family name where they are empty. */
const kindPatch = (mine: Customer, to: KindId, cand: Customer): Partial<Customer> => {
  const p: Partial<Customer> = { kind: to };
  if (to !== 'PERSON') {
    if (!mine.company) p.company = cand.company || mine.name;
  } else {
    if (!mine.firstName && cand.firstName) p.firstName = cand.firstName;
    if (!mine.lastName && cand.lastName) p.lastName = cand.lastName;
  }
  return p;
};
/** Two lists of «id + patch» become one: a customer who is in both gets both changes. */
const mergeParts = (a: { id: string; patch: Partial<Customer> }[], b: { id: string; patch: Partial<Customer> }[]) => {
  const m = new Map<string, { id: string; patch: Partial<Customer> }>();
  for (const u of [...a, ...b]) m.set(u.id, { id: u.id, patch: { ...(m.get(u.id)?.patch || {}), ...u.patch } });
  return [...m.values()];
};

export const CustomerImportModal: React.FC<{
  existing: Customer[];
  ownerId: string;
  ownerName: string;
  onClose: () => void;
  /** the new customers, and the new address (as in the file / Sepidar) of customers that were already in the system */
  /** one person's name changed at once, the window stays open (the others wait) */
  /** one new person added at once, the window stays open (the others wait) */
  onAddOne?: (c: Customer) => void;
  /** the numbers of one row added to the person of the same name at once, the window stays open */
  onAddNumber?: (id: string, phones: string[]) => void;
  /** the ticked people of ONE box taken into the system at once (the same work as «افزودن» below, for that box only); the window stays open */
  onApplyPart?: (list: Customer[], addressUpdates: { id: string; address: string; city?: string }[], nameUpdates: { id: string; name: string; firstName?: string; lastName?: string }[], fieldUpdates: { id: string; patch: Partial<Customer> }[], numberAdds: { id: string; phones: string[] }[]) => void;
  onApplyName?: (u: { id: string; name: string; firstName?: string; lastName?: string }) => void;
  onImport: (customers: Customer[], addressUpdates?: { id: string; address: string; city?: string }[], nameUpdates?: { id: string; name: string; firstName?: string; lastName?: string }[], fieldUpdates?: { id: string; patch: Partial<Customer> }[], numberAdds?: { id: string; phones: string[] }[]) => void;
}> = ({ existing, ownerId, ownerName, onClose, onImport, onApplyName, onAddOne, onAddNumber, onApplyPart }) => {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Record<ImportField, number>>(() => Object.fromEntries(importFields(false).map((f) => [f.id, -1])) as Record<ImportField, number>);
  const connected = useSepidarConnected();
  // where Hoormand is connected to Sepidar, the Sepidar-only customer fields can be filled from the sheet too
  const fields = useMemo(() => importFields(connected), [connected]);
  const [sources, setSources] = useState<{ name: string; count: number; unknown: string[] }[]>([]);
  const [status, setStatus] = useState<CustomerStatus>('ACTIVE');
  const ctx = useAppContext();
  const mobileMust = ctx.settings?.requireMobile !== false;
  // the rules (what is carried over and how): the company's default, changeable for this import on the rules page
  const [rules, setRules] = useState(() => resolveRules(ctx.settings?.importRules));
  const skipDup = rules.skipDup;
  const syncAddr = rules.syncAddr;
  const setSkipDup = (v: boolean) => setRules((r0) => ({ ...r0, skipDup: v }));
  const setSyncAddr = (v: boolean) => setRules((r0) => ({ ...r0, syncAddr: v }));
  const [fieldSel, setFieldSel] = useState<Record<string, boolean>>({});
  const [numSel, setNumSel] = useState<Record<number, boolean>>({}); // by the row of the file: add this number to the person of the same name
  const [kindSel, setKindSel] = useState<Record<string, boolean>>({}); // changing the kind of a customer who is already there: never ticked from the start, every one needs its own permission
  const [sect, setSect] = useState({ new: true, addr: true, names: true, fields: true, numbers: true, kinds: true }); // which boxes the button below takes into the system
  const [addrSel, setAddrSel] = useState<Record<string, boolean>>({}); // the address updates: all ticked from the start
  const [numGone, setNumGone] = useState<Set<number>>(new Set()); // rows done or dropped («بیخیال»)
  const [lim, setLim] = useState<Record<string, number>>({ new: 50, addr: 50, num: 50, field: 50, name: 50, dup: 50, issue: 50, kind: 50 });
  const [rulesMode, setRulesMode] = useState<null | 'confirm' | 'edit'>(null); // the page with every rule; it comes first after «افزودن», the numbers are asked once more after it
  const [nameSel, setNameSel] = useState<Record<string, boolean>>({});
  const [skipRows, setSkipRows] = useState<Set<number>>(new Set()); // new people left for another time (not ticked)
  const [addedRows, setAddedRows] = useState<Set<number>>(new Set()); // rows of the file whose person was added one by one
  const [later, setLater] = useState<Set<string>>(new Set()); // put off to another time: left out of «all» and of the final button
  const input = useRef<HTMLInputElement>(null);

  // One or several files: every one is brought to Hoormand's standard columns and the rows are put together in one list
  // (the first file whose columns are not recognised is kept as it is, to be mapped by hand).
  const pick = async (files: File[]) => {
    if (!files.length) return;
    setError('');
    try {
      let merged: string[][] | null = rows && sources.length ? rows : null;
      const src = merged ? [...sources] : [];
      for (const f of files) {
        const r = await readTable(f);
        if (r.length === 0) throw new Error('empty');
        const std = standardize(r, fields);
        if (std) {
          merged = merged ? [...merged, ...std.rows.slice(1)] : std.rows;
          src.push({ name: f.name, count: std.rows.length - 1, unknown: std.unknown });
        } else if (!merged) {
          setRows(r);
          setFileName(f.name);
          setMap(guessMapping(r[0], fields));
          setHasHeader(true);
          setSources([]);
          return;
        } else {
          setError(`ستون «نام» در فایل «${f.name}» پیدا نشد؛ این فایل به لیست اضافه نشد.`);
        }
      }
      if (merged) {
        setRows(merged);
        setFileName(src.map((x) => x.name).join(' + '));
        setMap(guessMapping(merged[0], fields));
        setHasHeader(true);
        setSources(src);
      }
    } catch {
      setError('فایل خوانده نشد. یک فایل اکسل (xlsx یا xls) یا CSV معتبر انتخاب کنید.');
    }
  };

  const cols = rows ? Math.max(...rows.slice(0, 50).map((r) => r.length)) : 0;
  const headers = rows ? Array.from({ length: cols }, (_, i) => (hasHeader ? rows[0][i] || '' : '') || `ستون ${toPersianDigits(i + 1)}`) : [];
  const data = rows ? (hasHeader ? rows.slice(1) : rows) : [];

  // which numbers and codes of the file already belong to a customer in Hoormand (the server looks at all customers, also the colleagues' ones)
  const [serverDup, setServerDup] = useState<{ phones: Record<string, { name: string; visible: boolean }>; codes: Record<string, { name: string; visible: boolean }> }>({ phones: {}, codes: {} });
  useEffect(() => {
    if (!rows) return;
    const ph = new Set<string>();
    const cd = new Set<string>();
    for (const r of data) {
      for (const f of ['mobile', 'mobile2', 'phone', 'phone2'] as ImportField[]) {
        const p = normPhone(map[f] >= 0 ? r[map[f]] : '');
        if (p) ph.add(p);
      }
      for (const f of ['nationalCode', 'nationalId'] as ImportField[]) {
        const v = map[f] >= 0 ? normText(r[map[f]]) : '';
        if (v) cd.add(v);
      }
    }
    if (ph.size + cd.size === 0) return;
    let live = true;
    const t = setTimeout(() => {
      api.customerDupCheck([...ph].slice(0, 20000), [...cd].slice(0, 20000)).then((r) => live && setServerDup(r)).catch(() => undefined);
    }, 400);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, map, hasHeader]);

  // The people already in the system, indexed once: by every number, every national code / id and the name. Looking a row up is then one step; before, every row
  // of the file walked through all the customers (1600 rows x 1600 customers = seconds on every click).
  const index = useMemo(() => {
    const byPhone = new Map<string, Customer>();
    const byCode = new Map<string, Customer>();
    const byName = new Map<string, Customer>();
    for (const c of existing) {
      for (const ph of c.phones || []) {
        const k = normPhone(ph);
        if (k && !byPhone.has(k)) byPhone.set(k, c);
      }
      for (const x of [c.nationalCode, c.nationalId]) {
        const k = normText(x);
        if (k && !byCode.has(k)) byCode.set(k, c);
      }
      const nk = nameKey(c.name);
      if (nk && !byName.has(nk)) byName.set(nk, c);
    }
    return { byPhone, byCode, byName };
  }, [existing]);

  // Turn rows into customers; count what is skipped and why.
  const result = useMemo(() => {
    const known = index.byPhone;
    const knownIds = index.byCode;
    const seen = new Set<string>();
    const seenAt = new Map<string, number>(); // number or code → the row of the file that had it first
    const dupList: { row: number; name: string; phones: string[]; matched: string }[] = [];
    const ok: Customer[] = [];
    const okRow = new Map<string, number>(); // new person -> the row of the file it came from
    // customers already in the system whose address in the file is different (Sepidar is the source of the address): only the address is changed
    const addrUpdates = new Map<string, { id: string; name: string; old: string; next: string; city?: string }>();
    // the same mobile, but the name in the file is another one than the name of the customer already in the system: the person is asked (nothing is made twice)
    const numberAdds: { row: number; id: string; name: string; fileName: string; phones: string[] }[] = [];
    const byName = index.byName;
    const fieldUpdates = new Map<string, { id: string; name: string; row: number; patch: Partial<Customer>; labels: string[] }>();
    const kindChanges = new Map<string, { id: string; name: string; row: number; from: KindId; to: KindId; patch: Partial<Customer> }>();
    const nameChanges = new Map<string, { id: string; row: number; old: string; next: string; first?: string; last?: string; phones: string[]; generic: boolean }>();
    let noName = 0;
    let dup = 0;
    let noMobile = 0;
    // every row that is left out, with the number of the row in the file and the reason, so nothing disappears without a word
    const issues: { row: number; what: string; reason: string }[] = [];
    const get = (r: string[], f: ImportField) => (map[f] >= 0 ? normText(r[map[f]]) : '');
    const opt = (v: string) => (v ? v : undefined);
    const sepidarInfo = (r: string[]) => {
      const out: Record<string, string> = {};
      for (const f of fields) {
        const id = String(f.id);
        if (!id.startsWith('sp_')) continue;
        const v = get(r, f.id);
        if (v) out[id.slice(3)] = v;
      }
      return Object.keys(out).length ? out : undefined;
    };
    // the same person can stand in the file more than once (Sepidar keeps several records for one number): the fullest address of that number is the one used
    const bestAddr = new Map<string, string>();
    for (const row of data) {
      const a = get(row, 'address');
      if (!a) continue;
      for (const f of ['mobile', 'mobile2', 'phone', 'phone2'] as ImportField[]) {
        const p = normPhone(map[f] >= 0 ? row[map[f]] : '');
        if (p && a.length > (bestAddr.get(p)?.length || 0)) bestAddr.set(p, a);
      }
    }
    const addrOf = (row: string[], nums: string[]) => nums.reduce((best, p) => ((bestAddr.get(p)?.length || 0) > best.length ? (bestAddr.get(p) as string) : best), get(row, 'address'));
    for (const [ri, r] of data.entries()) {
      const rowNo = ri + (hasHeader ? 2 : 1);
      const rowText = r.map((x) => normText(x)).filter(Boolean).slice(0, 3).join(' | ');
      // the name: a full name, or the first name and the family name from two columns
      const first = get(r, 'firstName');
      const family = get(r, 'lastName');
      const main = get(r, 'name');
      // «نام کامل» already holds the family name: it is not added a second time
      const name = [main, main.includes(family) ? '' : family].filter(Boolean).join(' ') || [first, family].filter(Boolean).join(' ') || get(r, 'company');
      if (!name) {
        noName++;
        issues.push({ row: rowNo, what: rowText, reason: 'نام ندارد' });
        continue;
      }
      const phones = [...new Set(['mobile', 'mobile2', 'phone', 'phone2'].map((f) => normPhone(map[f as ImportField] >= 0 ? r[map[f as ImportField]] : '')).filter(Boolean))];
      if (mobileMust ? !phones.some((p) => isCompleteMobile(p)) : false) {
        noMobile++;
        issues.push({ row: rowNo, what: name, reason: phones.length ? `موبایل کامل ندارد (شماره‌های فایل: ${phones.join('، ')})؛ موبایل باید ۱۱ رقم و مثل ۰۹۱۲۳۴۵۶۷۸۹ باشد` : 'شمارهٔ موبایل ندارد' });
        continue;
      }
      const now = new Date().toISOString();
      const kind = importKind(get(r, 'kind')) || (get(r, 'nationalId') || get(r, 'economicCode') ? 'COMPANY' : undefined);
      const repMobile = normPhone(map.repMobile >= 0 ? r[map.repMobile] : '');
      const build = (id: string): Customer => ({
        id,
        name,
        company: get(r, 'company') && get(r, 'name') ? get(r, 'company') : '',
        kind,
        firstName: opt(first || (main && family ? main : '')),
        lastName: opt(family),
        fatherName: opt(get(r, 'fatherName')),
        nationalCode: opt(get(r, 'nationalCode')),
        idNumber: opt(get(r, 'idNumber')),
        birthDate: importDate(get(r, 'birthDate')),
        gender: importGender(get(r, 'gender')),
        companyType: opt(get(r, 'companyType')),
        nationalId: opt(get(r, 'nationalId')),
        economicCode: opt(get(r, 'economicCode')),
        registrationNumber: opt(get(r, 'registrationNumber')),
        registrationDate: importDate(get(r, 'registrationDate')),
        repName: opt(get(r, 'repName')),
        repPosition: opt(get(r, 'repPosition')),
        repMobile: opt(repMobile),
        shopType: opt(get(r, 'shopType')),
        licenseNumber: opt(get(r, 'licenseNumber')),
        province: opt(get(r, 'province')),
        city: opt(get(r, 'city') || cityOfAddress(addrOf(r, phones))),
        postalCode: opt(get(r, 'postalCode')),
        website: opt(get(r, 'website')),
        faxNumber: opt(normPhone(map.faxNumber >= 0 ? r[map.faxNumber] : '')),
        interest: opt(get(r, 'interest')),
        sepidarInfo: sepidarInfo(r),
        phones,
        email: get(r, 'email'),
        address: addrOf(r, phones),
        status,
        source: get(r, 'source') || 'ورود از اکسل',
        tags: get(r, 'tags') ? [...new Set(get(r, 'tags').split(/[,،;؛]/).map((t) => t.trim()).filter(Boolean))] : [],
        ownerId,
        ownerName,
        notes: get(r, 'notes'),
        createdAt: now,
        updatedAt: now,
      });
      const ids = [get(r, 'nationalCode'), get(r, 'nationalId')].filter(Boolean);
      const srvHit = phones.map((p) => serverDup.phones[p]).find(Boolean) || ids.map((x) => serverDup.codes[x]).find(Boolean);
      if (skipDup && ((phones.length && phones.some((p) => known.has(p) || seen.has(p))) || ids.some((x) => knownIds.has(x) || seen.has(x)) || srvHit)) {
        dup++;
        // who it matches: a customer already in the system (named when this person may see them), or an earlier row of the same file
        const mine = phones.map((p) => known.get(p)).find(Boolean) || ids.map((x) => knownIds.get(x)).find(Boolean);
        const earlier = [...phones, ...ids].map((k) => seenAt.get(k)).find((x) => x !== undefined);
        const matched = mine ? `${mine.name} (در هورمند)` : srvHit ? (srvHit.visible && srvHit.name ? `${srvHit.name} (در هورمند)` : 'مشتری همکار (در هورمند)') : earlier !== undefined ? `ردیف ${toPersianDigits(earlier)} همین فایل` : '';
        dupList.push({ row: rowNo, name, phones, matched });
        if (mine && rules.existing !== 'none' && !fieldUpdates.has(mine.id)) {
          const candidate = applyFieldRules(build(mine.id), rules);
          if (!get(r, 'source')) candidate.source = ''; // «ورود از اکسل» is only the default of a new person: it must not replace the source of somebody who is already there
          const pf = patchFor(mine, candidate, rules.existing);
          // the kind is never changed by the general rule: it has its own box and its own permission
          const { kind: _k, ...values } = pf.values as Partial<Customer>;
          const labels = pf.labels.filter((l) => l !== 'نوع');
          if (labels.length) fieldUpdates.set(mine.id, { id: mine.id, name: mine.name, row: rowNo, patch: values, labels });
        }
        const fileKind = importKind(get(r, 'kind'));
        if (mine && fileKind && (mine.kind || 'PERSON') !== fileKind && !kindChanges.has(mine.id)) {
          kindChanges.set(mine.id, { id: mine.id, name: mine.name, row: rowNo, from: (mine.kind || 'PERSON') as KindId, to: fileKind, patch: kindPatch(mine, fileKind, build(mine.id)) });
        }
        if (mine && rules.nameReview !== 'never' && normText(mine.name) !== name && !nameChanges.has(mine.id)) {
          const old = normText(mine.name);
          // a name that says nothing («شرکت»، «شرکت »، «مشتری»، only a number…) is the usual case of an accounting name that never came over
          const generic = !old || /^(شرکت|مشتری|فروشگاه|آقای|خانم|نامشخص|بدون نام)$/.test(old) || /^[\d\s۰-۹]+$/.test(old);
          nameChanges.set(mine.id, { id: mine.id, row: rowNo, old: old || '(بدون نام)', next: name, first: opt(first || (main && family ? main : '')), last: opt(family), phones, generic });
        }
        const srcAddr = addrOf(r, phones);
        if (syncAddr && mine && srcAddr && normText(mine.address || '') !== srcAddr && !addrUpdates.has(mine.id)) addrUpdates.set(mine.id, { id: mine.id, name: mine.name, old: mine.address || '', next: srcAddr, city: mine.city ? undefined : cityOfAddress(srcAddr) });
        issues.push({ row: rowNo, what: `${name} · ${phones.map((p) => toPersianDigits(p)).join('، ')}`, reason: `تکراری و ارسال نشد؛ مشتری موجود دست‌نخورده ماند${matched ? ` (${matched})` : ''}` });
        continue;
      }
      phones.forEach((p) => { seen.add(p); seenAt.set(p, rowNo); });
      ids.forEach((x) => { seen.add(x); seenAt.set(x, rowNo); });
      // the very same name is already in the system, this number is not: not a second person of that name, the number may be added to him
      const sameNamed = rules.sameName === 'ask' ? byName.get(nameKey(name)) : undefined;
      if (sameNamed) {
        numberAdds.push({ row: rowNo, id: sameNamed.id, name: sameNamed.name, fileName: name, phones: phones.filter((p) => isCompleteMobile(p) || !mobileMust) });
        continue;
      }
      const newId = uid();
      okRow.set(newId, rowNo);
      ok.push(applyFieldRules(build(newId), rules));
    }
    return { ok, okRow, noName, dup, noMobile, issues, dupList, addrUpdates: [...addrUpdates.values()], nameChanges: [...nameChanges.values()], fieldUpdates: [...fieldUpdates.values()], kindChanges: [...kindChanges.values()], numberAdds };
  }, [data, map, existing, index, status, rules, ownerId, ownerName, fields, serverDup]);

  // a person added one by one is in the system now: the same row would show again as a duplicate of itself, so it is left out of every list
  const toAdd = result.ok.filter((c) => !skipRows.has(result.okRow.get(c.id) ?? -1));
  const dupRows = result.dupList.filter((d) => !addedRows.has(d.row));
  const issueRows = result.issues.filter((i) => !addedRows.has(i.row));
  const rowOfNew = (c: Customer) => result.okRow.get(c.id) ?? 0;
  const toggleRow = (row: number, on: boolean) => setSkipRows((s0) => { const n = new Set(s0); if (on) n.delete(row); else n.add(row); return n; });
  const numPending = result.numberAdds.filter((n) => !numGone.has(n.row));
  const numOn = (row: number) => numSel[row] ?? false; // not ticked from the start: a namesake is a guess, the person decides
  const pickedNumbers = numPending.filter((n) => numOn(n.row));
  const addrOn = (id: string) => addrSel[id] ?? true;
  const pickedAddr = result.addrUpdates.filter((u) => addrOn(u.id));
  const addrPart = pickedAddr.map((u) => ({ id: u.id, address: u.next, city: u.city }));
  const namePart = (list: typeof pickedNames) => list.map((n) => ({ id: n.id, name: n.next, firstName: n.first, lastName: n.last }));
  // the button on top of every box: all that is ticked in THAT box goes into the system now (one question first); what was taken disappears from the lists
  const applyPart = async (title: string, count: number, part: Parameters<NonNullable<typeof onApplyPart>>, after?: () => void) => {
    if (!count || !onApplyPart) return;
    const ok = await askConfirm(`${title}: ${toPersianDigits(count)} مورد همین حالا در هورمند اعمال می‌شود. این کار با یک کلیک برگردانده نمی‌شود. ادامه می‌دهید؟`, { tone: 'warning', title: 'تأیید اعمال این بخش', confirmText: 'بله، اعمال شود', cancelText: 'نه' });
    if (!ok) return;
    onApplyPart(...part);
    after?.();
  };
  const partBtn = (label: string, count: number, onClick: () => void, tone: string, attr: string) => (
    <button type="button" disabled={count === 0 || !onApplyPart} onClick={onClick} className={`px-3 py-1.5 rounded-lg text-[11px] font-black text-white disabled:opacity-40 cursor-pointer ${tone}`} {...{ [attr]: true }}>
      {label} ({toPersianDigits(count)})
    </button>
  );
  const kindOn = (id: string) => kindSel[id] ?? false;
  const pickedKinds = result.kindChanges.filter((k) => kindOn(k.id));
  const kindParts = (list: typeof pickedKinds) => list.map((k) => ({ id: k.id, patch: k.patch }));
  const fieldOn = (id: string) => fieldSel[id] ?? true;
  const pickedFields = result.fieldUpdates.filter((u) => fieldOn(u.id));

  const waiting = result.nameChanges.filter((n) => !later.has(n.id));
  const postponed = result.nameChanges.filter((n) => later.has(n.id));
  const moreBtn = (k: string, total: number) =>
    total > lim[k] ? (
      <button type="button" onClick={() => setLim((l) => ({ ...l, [k]: l[k] + 100 }))} className="mt-1 w-full py-1.5 rounded-lg bg-white border border-[#EBDBCE] text-[10.5px] font-black text-[#3A241F] cursor-pointer" data-import-more={k}>
        نمایش {toPersianDigits(Math.min(100, total - lim[k]))} مورد بیشتر ({toPersianDigits(total - lim[k])} مورد پنهان است)
      </button>
    ) : null;
  const nameOn = (n: { id: string; generic: boolean }) => nameSel[n.id] ?? n.generic;
  const pickedNames = waiting.filter(nameOn);
  const finalAdd = sect.new ? toAdd : [];
  const finalAddr = sect.addr ? pickedAddr : [];
  const finalNames = sect.names ? pickedNames : [];
  const finalFields = sect.fields ? pickedFields : [];
  const finalNumbers = sect.numbers ? pickedNumbers : [];
  const finalKinds = sect.kinds ? pickedKinds : [];
  const finalAddrPart = finalAddr.map((u) => ({ id: u.id, address: u.next, city: u.city }));
  const later1 = (id: string, on: boolean) => setLater((s0) => { const n = new Set(s0); if (on) n.add(id); else n.delete(id); return n; });

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(sampleCsv());
    a.download = 'نمونه-مشتریان.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3" onMouseDown={onClose}>
      <div dir="rtl" onMouseDown={(e) => e.stopPropagation()} className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col border border-[#EBDBCE] text-right">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F] flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            ورود دسته‌ای مشتریان از اکسل
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 text-[#8C6F66] hover:text-[#3A241F] rounded-xl cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <input
            ref={input}
            type="file"
            accept=".xlsx,.xls,.csv,.txt"
            multiple
            className="hidden"
            onChange={(e) => {
              pick(Array.from(e.target.files || []));
              e.target.value = '';
            }}
          />
          {!rows ? (
            <>
              <p className="text-xs text-[#8C6F66] leading-6">
                لیست مشتریان را از برنامهٔ حسابداری با گزینهٔ «خروجی اکسل» بگیرید و اینجا انتخاب کنید. ستون‌ها خودکار شناخته می‌شوند و پیش از ثبت می‌توانید آن‌ها را اصلاح کنید.
              </p>
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-2 py-10 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50/40 text-violet-700 text-xs font-black cursor-pointer hover:bg-violet-50"
              >
                <Upload className="w-6 h-6" />
                <span className="max-sm:sr-only">انتخاب فایل اکسل یا CSV</span>
              </button>
              {error && <div className="text-xs font-bold text-rose-600">{error}</div>}
              <button type="button" onClick={download} className="flex items-center gap-1.5 text-[11px] font-black text-violet-700 cursor-pointer">
                <Download className="w-3.5 h-3.5" />
                <span className="max-sm:sr-only">دریافت فایل نمونه</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-black text-[#3A241F] truncate" dir="ltr">
                  {fileName}
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => input.current?.click()} className="text-violet-700 font-black cursor-pointer" data-import-add>
                    {sources.length ? 'افزودن فایل دیگر به همین لیست' : 'انتخاب فایل دیگر'}
                  </button>
                  {sources.length > 0 && (
                    <button type="button" onClick={() => { setRows(null); setSources([]); setFileName(''); }} className="text-[#8C6F66] font-black cursor-pointer">
                      شروع از نو
                    </button>
                  )}
                  {sources.length > 0 && rows && (
                    <button type="button" onClick={() => void downloadStandardSheet(rows)} className="text-emerald-700 font-black cursor-pointer" data-import-standard>
                      دانلود فایل استاندارد هورمند (اکسل)
                    </button>
                  )}
                </span>
              </div>
              {sources.length > 0 && rows && (
                <div className="rounded-2xl border border-[#EBDBCE] bg-[#FAF5F1] px-3 py-2 text-[11px] font-bold text-[#5A4640] space-y-1" data-import-sources>
                  <div className="font-black text-[#3A241F]">لیست یکپارچه با ستون‌های استاندارد هورمند: {toPersianDigits(Math.max(0, rows.length - 1))} ردیف از {toPersianDigits(sources.length)} فایل</div>
                  {sources.map((x) => (
                    <div key={x.name}>
                      <span dir="ltr">{x.name}</span> · {toPersianDigits(x.count)} ردیف
                      {x.unknown.length > 0 && <span className="text-amber-700"> · ستون‌هایی که فیلدی در هورمند ندارند و وارد نمی‌شوند: {x.unknown.join('، ')}</span>}
                    </div>
                  ))}
                </div>
              )}
              <label className="flex items-center gap-2 text-xs font-bold text-[#3A241F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => {
                    setHasHeader(e.target.checked);
                    setMap(guessMapping(e.target.checked ? rows[0] : [], fields));
                  }}
                />
                ردیف اول عنوان ستون‌هاست
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fields.filter((f) => !String(f.id).startsWith('sp_')).map((f) => (
                  <div key={f.id}>
                    <label className="block text-[11px] font-black text-[#3A241F] mb-1.5">{f.label}</label>
                    <select className={sel} value={map[f.id]} onChange={(e) => setMap((m) => ({ ...m, [f.id]: Number(e.target.value) }))}>
                      <option value={-1}>— ندارد —</option>
                      {headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                {connected && (
                  <details className="sm:col-span-2 rounded-2xl border border-rose-200 bg-rose-50/40 px-3 py-2" data-import-sepidar>
                    <summary className="text-[11px] font-black text-rose-800 cursor-pointer">اطلاعات سپیدار (سقف اعتبار، نرخ تخفیف، گروه‌ها، لیست سیاه، …)؛ ستون‌های خروجی سپیدار خودکار شناخته می‌شوند</summary>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      {fields.filter((f) => String(f.id).startsWith('sp_')).map((f) => (
                        <div key={f.id}>
                          <label className="block text-[11px] font-black text-[#3A241F] mb-1.5">{f.label.replace('سپیدار · ', '')}</label>
                          <select className={sel} value={map[f.id] ?? -1} onChange={(e) => setMap((m) => ({ ...m, [f.id]: Number(e.target.value) }))}>
                            <option value={-1}>— ندارد —</option>
                            {headers.map((h, i) => (
                              <option key={i} value={i}>{h}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <div>
                  <label className="block text-[11px] font-black text-[#3A241F] mb-1.5">وضعیت مشتریان واردشده</label>
                  <select className={sel} value={status} onChange={(e) => setStatus(e.target.value as CustomerStatus)}>
                    <option value="ACTIVE">مشتری فعال</option>
                    <option value="LEAD">مشتری بالقوه</option>
                    <option value="INACTIVE">غیرفعال</option>
                  </select>
                </div>
              </div>
              <button type="button" onClick={() => setRulesMode('edit')} className="flex items-center gap-1.5 text-[11px] font-black text-violet-700 underline cursor-pointer" data-import-rules-link>قوانین ورود: چه چیزهایی و چگونه منتقل شود (تعریف و مرور)</button>
              <label className="flex items-center gap-2 text-xs font-bold text-[#3A241F] cursor-pointer">
                <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} />
                مشتریانی که شمارهٔ تلفن یا کد ملی‌شان قبلاً در سامانه هست، اضافه نشوند
              </label>
              <label className="flex items-center gap-2 text-xs font-bold text-[#3A241F] cursor-pointer" data-import-sync-address>
                <input type="checkbox" checked={syncAddr} onChange={(e) => setSyncAddr(e.target.checked)} />
                نشانی مشتریانی که از قبل در سامانه هستند هم عیناً طبق فایل (سپیدار) به‌روز شود؛ فقط نشانی عوض می‌شود، بقیهٔ اطلاعات و سابقه دست‌نخورده می‌ماند
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2" data-import-new-bar>
                <span className="text-[11.5px] font-black text-[#3A241F]">افراد تازه: {toPersianDigits(toAdd.length)} تیک‌خورده از {toPersianDigits(result.ok.length)}</span>
                {partBtn('افزودن تیک‌خورده‌ها', toAdd.length, () => applyPart('افزودن مشتری تازه', toAdd.length, [toAdd, [], [], [], []], () => setAddedRows((s0) => new Set([...s0, ...toAdd.map((c) => result.okRow.get(c.id) ?? -1)]))), 'bg-violet-600 hover:bg-violet-700', 'data-apply-new')}
              </div>
              <div className="rounded-2xl border border-[#EBDBCE] overflow-auto max-h-72" data-import-new>
                <table className="w-full text-[11px]">
                  <thead className="bg-[#FAF5F1] text-[#8C6F66]">
                    <tr>
                      {['', 'نام', 'شرکت', 'موبایل', 'تلفن', ''].map((t, k) => (
                        <th key={k} className="px-3 py-2 font-black text-right">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.ok.slice(0, lim.new).map((c) => {
                      const row = rowOfNew(c);
                      const on = !skipRows.has(row);
                      return (
                        <tr key={c.id} className={`border-t border-[#EBDBCE]/60 ${on ? '' : 'opacity-50'}`} data-import-new-row>
                          <td className="px-2 py-1.5"><input type="checkbox" aria-label="افزودن" className="w-4 h-4 accent-violet-600 cursor-pointer" checked={on} onChange={(e) => toggleRow(row, e.target.checked)} /></td>
                          <td className="px-3 py-1.5 font-bold text-[#3A241F]">{c.name}<span className="block text-[9.5px] font-bold text-[#8C6F66]">ردیف {toPersianDigits(row)} · <span className="text-violet-800" data-import-new-kind>{KIND_FA[c.kind || 'PERSON']}</span></span></td>
                          <td className="px-3 py-1.5">{c.company}</td>
                          <td className="px-3 py-1.5" dir="ltr">
                            {toPersianDigits(c.phones[0] || '')}
                          </td>
                          <td className="px-3 py-1.5" dir="ltr">
                            {toPersianDigits(c.phones[1] || '')}
                          </td>
                          <td className="px-2 py-1.5 text-left">
                            {onAddOne && (
                              <button type="button" onClick={() => { onAddOne(c); setAddedRows((s0) => new Set(s0).add(row)); }} className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[10.5px] font-black cursor-pointer" data-import-new-add>افزودن</button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {result.ok.length > lim.new && (
                      <tr><td colSpan={6} className="px-3 py-2">{moreBtn('new', result.ok.length)}</td></tr>
                    )}
                    {result.ok.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-gray-400 font-bold">
                          مشتری معتبری پیدا نشد؛ ستون «نام» را انتخاب کنید.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="text-xs font-bold text-[#3A241F] leading-6">
                {toPersianDigits(toAdd.length)} مشتری آمادهٔ افزودن است
                {dupRows.length > 0 && <span className="text-amber-700"> · {toPersianDigits(dupRows.length)} تکراری ردشد</span>}
                {result.noName > 0 && <span className="text-rose-600"> · {toPersianDigits(result.noName)} ردیف بدون نام ردشد</span>}
                {result.noMobile > 0 && <span className="text-rose-600"> · {toPersianDigits(result.noMobile)} ردیف بدون موبایل کامل ردشد (موبایل برای ثبت هر مشتری لازم است)</span>}
              </div>
              {result.addrUpdates.length > 0 && (
                <details className="rounded-2xl border border-violet-300 bg-violet-50/60 px-3 py-2" data-import-addr-updates open>
                  <summary className="cursor-pointer text-[11px] font-black text-violet-900">نشانی این مشتریان موجود طبق فایل عوض می‌شود ({toPersianDigits(result.addrUpdates.length)})</summary>
                  <div className="mt-2 flex flex-wrap gap-2 items-center">
                    {partBtn('عوض‌کردن نشانی تیک‌خورده‌ها', pickedAddr.length, () => applyPart('عوض‌کردن نشانی', pickedAddr.length, [[], addrPart, [], [], []]), 'bg-violet-600 hover:bg-violet-700', 'data-apply-addr')}
                    <button type="button" onClick={() => setAddrSel(Object.fromEntries(result.addrUpdates.map((u) => [u.id, true])))} className="px-2.5 py-1 rounded-lg bg-white border border-violet-300 text-violet-800 text-[10.5px] font-black cursor-pointer">همه را انتخاب کن</button>
                    <button type="button" onClick={() => setAddrSel(Object.fromEntries(result.addrUpdates.map((u) => [u.id, false])))} className="px-2.5 py-1 rounded-lg bg-white border border-violet-300 text-violet-800 text-[10.5px] font-black cursor-pointer">هیچ‌کدام</button>
                  </div>
                  <div className="mt-2 max-h-48 overflow-y-auto divide-y divide-violet-100 text-[11px]">
                    {result.addrUpdates.slice(0, lim.addr).map((u) => (
                      <label key={u.id} className="py-1.5 flex items-start gap-2.5 cursor-pointer" data-import-addr-row>
                        <input type="checkbox" className="mt-1 w-4 h-4 accent-violet-600" checked={addrOn(u.id)} onChange={(e) => setAddrSel((m) => ({ ...m, [u.id]: e.target.checked }))} />
                        <span className="flex-1 min-w-0">
                        <span className="font-black text-[#3A241F]">{u.name}</span>
                        <span className="block text-[#8C6F66]">قبلی: {u.old ? toPersianDigits(u.old) : 'نشانی نداشت'}</span>
                        <span className="block text-violet-900 font-bold">طبق فایل: {toPersianDigits(u.next)}</span>
                        </span>
                      </label>
                    ))}
                    {moreBtn('addr', result.addrUpdates.length)}
                  </div>
                </details>
              )}
              {numPending.length > 0 && (
                <div className="rounded-2xl border-2 border-indigo-300 bg-indigo-50/70 px-3 py-2.5" data-import-samename>
                  <div className="text-[12px] font-black text-indigo-900">این نام‌ها در هورمند هست ولی شمارهٔ فایل در هورمند نیست ({toPersianDigits(numPending.length)})</div>
                  <p className="mt-1 text-[10.5px] font-bold text-indigo-900/80 leading-5">مشتری دومی با همین نام ساخته نمی‌شود. برای هر نفر: «شماره را اضافه کن» شمارهٔ فایل را به همان شخصِ هم‌نام در هورمند می‌افزاید، یا «بیخیال» تا این ردیف وارد نشود. چند نفر را هم می‌توانید تیک بزنید و با دکمهٔ پایین یک‌جا اضافه کنید.</p>
                  <div className="mt-2 flex gap-2 text-[10.5px] font-black">
                    <button type="button" onClick={() => setNumSel(Object.fromEntries(numPending.map((n) => [n.row, true])))} className="px-2.5 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-800 cursor-pointer">همه را انتخاب کن</button>
                    <button type="button" onClick={() => setNumSel(Object.fromEntries(numPending.map((n) => [n.row, false])))} className="px-2.5 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-800 cursor-pointer">هیچ‌کدام</button>
                    {partBtn('اضافه‌کردن شمارهٔ تیک‌خورده‌ها', pickedNumbers.length, () => applyPart('اضافه‌کردن شماره به هم‌نام‌ها', pickedNumbers.length, [[], [], [], [], pickedNumbers.map((n) => ({ id: n.id, phones: n.phones }))], () => { setNumGone((g) => new Set([...g, ...pickedNumbers.map((n) => n.row)])); setAddedRows((s0) => new Set([...s0, ...pickedNumbers.map((n) => n.row)])); }), 'bg-indigo-600 hover:bg-indigo-700', 'data-apply-numbers')}
                  </div>
                  <div className="mt-2 max-h-64 overflow-y-auto space-y-1.5">
                    {numPending.slice(0, lim.num).map((n) => (
                      <div key={n.row} className={`flex items-start gap-2.5 rounded-xl border px-2.5 py-2 ${numOn(n.row) ? 'bg-white border-indigo-400' : 'bg-white/60 border-indigo-100'}`} data-import-samename-row>
                        <input type="checkbox" aria-label="انتخاب" className="mt-1.5 w-4 h-4 accent-indigo-600 cursor-pointer" checked={numOn(n.row)} onChange={(e) => setNumSel((m) => ({ ...m, [n.row]: e.target.checked }))} />
                        <span className="flex-1 min-w-0 text-[11.5px] leading-6">
                          <span className="font-black text-[#3A241F]">{n.name}</span>
                          <span className="font-bold text-[#8C6F66]"> ← شمارهٔ تازه: </span>
                          <span className="font-black text-indigo-900" dir="ltr">{n.phones.map((p) => toPersianDigits(p)).join(' ، ')}</span>
                          <span className="block text-[10px] font-bold text-[#8C6F66]">ردیف {toPersianDigits(n.row)}{n.fileName !== n.name ? ` · نام در فایل: ${n.fileName}` : ''}</span>
                        </span>
                        <span className="flex flex-col sm:flex-row gap-1 shrink-0">
                          {onAddNumber && (
                            <button type="button" onClick={() => { onAddNumber(n.id, n.phones); setNumGone((g) => new Set(g).add(n.row)); }} className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-black cursor-pointer" data-import-samename-add>شماره را اضافه کن</button>
                          )}
                          <button type="button" onClick={() => setNumGone((g) => new Set(g).add(n.row))} className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-800 text-[10.5px] font-black cursor-pointer" data-import-samename-skip>بیخیال</button>
                        </span>
                      </div>
                    ))}
                    {moreBtn('num', numPending.length)}
                  </div>
                </div>
              )}
              {result.kindChanges.length > 0 && (
                <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/70 px-3 py-2.5" data-import-kinds>
                  <div className="text-[12px] font-black text-rose-900">نوع این مشتریان موجود در فایل فرق دارد و با اجازهٔ شما عوض می‌شود ({toPersianDigits(result.kindChanges.length)})</div>
                  <p className="mt-1 text-[10.5px] font-bold text-rose-900/80 leading-5">مثلاً در هورمند «حقیقی» است ولی در فایل «حقوقی». هیچ‌کدام از پیش تیک نخورده؛ فقط آن‌هایی که تیک بزنید به نوع فایل منتقل می‌شوند (نام شرکت یا نام و نام خانوادگیِ خالی هم از روی همان نام پر می‌شود).</p>
                  <div className="mt-2 flex flex-wrap gap-2 items-center">
                    {partBtn('عوض‌کردن نوع تیک‌خورده‌ها', pickedKinds.length, () => applyPart('عوض‌کردن نوع مشتری', pickedKinds.length, [[], [], [], kindParts(pickedKinds), []]), 'bg-rose-600 hover:bg-rose-700', 'data-apply-kinds')}
                    <button type="button" onClick={() => setKindSel(Object.fromEntries(result.kindChanges.map((k) => [k.id, true])))} className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 text-[10.5px] font-black cursor-pointer">همه را انتخاب کن</button>
                    <button type="button" onClick={() => setKindSel(Object.fromEntries(result.kindChanges.map((k) => [k.id, false])))} className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 text-[10.5px] font-black cursor-pointer">هیچ‌کدام</button>
                  </div>
                  <div className="mt-2 max-h-56 overflow-y-auto space-y-1.5">
                    {result.kindChanges.slice(0, lim.kind).map((k) => (
                      <label key={k.id} className={`flex items-start gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer ${kindOn(k.id) ? 'bg-white border-rose-400' : 'bg-white/60 border-rose-100'}`} data-import-kind-row>
                        <input type="checkbox" className="mt-1.5 w-4 h-4 accent-rose-600" checked={kindOn(k.id)} onChange={(e) => setKindSel((m) => ({ ...m, [k.id]: e.target.checked }))} />
                        <span className="flex-1 min-w-0 text-[11.5px] leading-6">
                          <span className="font-black text-[#3A241F]">{k.name}</span>
                          <span className="text-[#8C6F66] font-bold"> · الان: {KIND_FA[k.from]}</span>
                          <span className="text-rose-900 font-black"> ← طبق فایل: {KIND_FA[k.to]}</span>
                          <span className="block text-[10px] font-bold text-[#8C6F66]">ردیف {toPersianDigits(k.row)}</span>
                        </span>
                      </label>
                    ))}
                    {moreBtn('kind', result.kindChanges.length)}
                  </div>
                </div>
              )}
              {result.fieldUpdates.length > 0 && (
                <div className="rounded-2xl border-2 border-teal-300 bg-teal-50/70 px-3 py-2.5" data-import-fields>
                  <div className="text-[12px] font-black text-teal-900">اطلاعات این مشتریان موجود طبق قانون «{rules.existing === 'fill' ? 'پر کردن جاهای خالی' : 'جایگزینی با فایل'}» عوض می‌شود ({toPersianDigits(result.fieldUpdates.length)})</div>
                  <p className="mt-1 text-[10.5px] font-bold text-teal-900/80 leading-5">هر نفر را که نمی‌خواهید، تیکش را بردارید؛ دست‌نخورده می‌ماند.</p>
                  <div className="mt-2 flex flex-wrap gap-2 items-center">
                    {partBtn('تکمیل اطلاعات تیک‌خورده‌ها', pickedFields.length, () => applyPart('تکمیل اطلاعات مشتریان', pickedFields.length, [[], [], [], pickedFields.map((u) => ({ id: u.id, patch: u.patch })), []]), 'bg-teal-600 hover:bg-teal-700', 'data-apply-fields')}
                    <button type="button" onClick={() => setFieldSel(Object.fromEntries(result.fieldUpdates.map((u) => [u.id, true])))} className="px-2.5 py-1 rounded-lg bg-white border border-teal-300 text-teal-800 text-[10.5px] font-black cursor-pointer">همه را انتخاب کن</button>
                    <button type="button" onClick={() => setFieldSel(Object.fromEntries(result.fieldUpdates.map((u) => [u.id, false])))} className="px-2.5 py-1 rounded-lg bg-white border border-teal-300 text-teal-800 text-[10.5px] font-black cursor-pointer">هیچ‌کدام</button>
                  </div>
                  <div className="mt-2 max-h-56 overflow-y-auto space-y-1.5">
                    {result.fieldUpdates.slice(0, lim.field).map((u) => (
                      <label key={u.id} className={`flex items-start gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer ${fieldOn(u.id) ? 'bg-white border-teal-400' : 'bg-white/60 border-teal-100'}`} data-import-field-row>
                        <input type="checkbox" className="mt-1.5 w-4 h-4 accent-teal-600" checked={fieldOn(u.id)} onChange={(e) => setFieldSel((m) => ({ ...m, [u.id]: e.target.checked }))} />
                        <span className="flex-1 min-w-0 text-[11.5px] leading-6"><span className="font-black text-[#3A241F]">{u.name}</span><span className="text-[#8C6F66] font-bold"> · {u.labels.join('، ')}</span><span className="block text-[10px] font-bold text-[#8C6F66]">ردیف {toPersianDigits(u.row)}</span></span>
                      </label>
                    ))}
                    {moreBtn('field', result.fieldUpdates.length)}
                  </div>
                </div>
              )}
              {result.nameChanges.length > 0 && (
                <div className="rounded-2xl border-2 border-sky-300 bg-sky-50/70 px-3 py-2.5" data-import-names>
                  <div className="text-[12px] font-black text-sky-900">این افراد با همین شمارهٔ موبایل در هورمند هستند، ولی نامشان فرق دارد ({toPersianDigits(result.nameChanges.length)})</div>
                  <p className="mt-1 text-[10.5px] font-bold text-sky-900/80 leading-5">مشتری تازه‌ای با این شماره‌ها ساخته نمی‌شود. برای هر نفر می‌توانید جدا تصمیم بگیرید: «عوض کن» همان لحظه نام او را عوض می‌کند، «بعداً» او را به فرصتی دیگر می‌سپارد (با واردکردن دوبارهٔ همین فایل دوباره می‌آید). یا چند نفر را تیک بزنید و با دکمهٔ پایین یک‌جا عوض کنید. نام‌هایی که چیزی نمی‌گویند (مثل «شرکت») از قبل تیک خورده‌اند.</p>
                  <div className="mt-2 flex gap-2 text-[10.5px] font-black">
                    <button type="button" onClick={() => setNameSel(Object.fromEntries(waiting.map((n) => [n.id, true])))} className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-sky-800 cursor-pointer">همه را انتخاب کن</button>
                    <button type="button" onClick={() => setNameSel(Object.fromEntries(waiting.map((n) => [n.id, false])))} className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-sky-800 cursor-pointer">هیچ‌کدام</button>
                    {partBtn('عوض‌کردن نام تیک‌خورده‌ها', pickedNames.length, () => applyPart('عوض‌کردن نام', pickedNames.length, [[], [], namePart(pickedNames), [], []]), 'bg-sky-600 hover:bg-sky-700', 'data-apply-names')}
                  </div>
                  <div className="mt-2 max-h-72 overflow-y-auto space-y-1.5">
                    {waiting.slice(0, lim.name).map((n) => (
                      <div key={n.id} className={`flex items-start gap-2.5 rounded-xl border px-2.5 py-2 ${nameOn(n) ? 'bg-white border-sky-400' : 'bg-white/60 border-sky-100'}`} data-import-name-row>
                        <input type="checkbox" aria-label="انتخاب" className="mt-1.5 w-4 h-4 accent-sky-600 cursor-pointer" checked={nameOn(n)} onChange={(e) => setNameSel((m) => ({ ...m, [n.id]: e.target.checked }))} />
                        <span className="flex-1 min-w-0 text-[11.5px] leading-6">
                          <span className="font-bold text-[#8C6F66]">در هورمند: </span><span className="font-black text-[#3A241F]">{n.old}</span>
                          <span className="mx-1.5 text-sky-700">←</span>
                          <span className="font-bold text-[#8C6F66]">در فایل: </span><span className="font-black text-sky-900">{n.next}</span>
                          <span className="block text-[10px] font-bold text-[#8C6F66]" dir="ltr">{n.phones.map((p) => toPersianDigits(p)).join(' ، ')} · ردیف {toPersianDigits(n.row)}</span>
                        </span>
                        <span className="flex flex-col sm:flex-row gap-1 shrink-0">
                          {onApplyName && (
                            <button type="button" onClick={() => onApplyName({ id: n.id, name: n.next, firstName: n.first, lastName: n.last })} className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10.5px] font-black cursor-pointer" data-import-name-apply>عوض کن</button>
                          )}
                          <button type="button" onClick={() => later1(n.id, true)} className="px-2.5 py-1.5 rounded-lg bg-white border border-sky-300 text-sky-800 text-[10.5px] font-black cursor-pointer" data-import-name-later>بعداً</button>
                        </span>
                      </div>
                    ))}
                    {moreBtn('name', waiting.length)}
                    {waiting.length === 0 && <div className="py-2 text-center text-[11px] font-bold text-sky-800">همهٔ این افراد یا انجام شدند یا به بعد سپرده شدند.</div>}
                  </div>
                  {postponed.length > 0 && (
                    <details className="mt-2 rounded-xl border border-sky-200 bg-white/70 px-2.5 py-1.5" data-import-later>
                      <summary className="cursor-pointer text-[11px] font-black text-sky-900">به بعد سپرده شد ({toPersianDigits(postponed.length)})</summary>
                      <div className="mt-1.5 space-y-1">
                        {postponed.map((n) => (
                          <div key={n.id} className="flex items-center gap-2 text-[11px]">
                            <span className="flex-1 min-w-0 truncate font-bold text-[#503730]">{n.old} ← {n.next}</span>
                            <button type="button" onClick={() => later1(n.id, false)} className="px-2 py-1 rounded-lg bg-white border border-sky-300 text-sky-800 text-[10.5px] font-black cursor-pointer">برگردان</button>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
              {dupRows.length > 0 && (
                <details className="rounded-2xl border border-amber-300 bg-amber-50/60 px-3 py-2" data-import-dups open>
                  <summary className="cursor-pointer text-[11px] font-black text-amber-900">مشتریان تکراری؛ به هورمند فرستاده نمی‌شوند ({toPersianDigits(dupRows.length)})</summary>
                  <p className="mt-1 text-[10.5px] font-bold text-amber-900/80 leading-5">این افراد از قبل در هورمند (یا در همین فایل) هستند. هیچ‌چیز از آن‌ها وارد، عوض یا پاک نمی‌شود؛ تماس‌ها، یادداشت‌ها و فرصت‌های مشتریِ موجود همان‌طور که هست می‌ماند. فهرستشان فقط برای گزارش اینجاست.</p>
                  <div className="mt-2 max-h-48 overflow-y-auto divide-y divide-amber-100 text-[11px]">
                    {dupRows.slice(0, lim.dup).map((d, k) => (
                      <div key={k} className="py-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span className="shrink-0 font-black text-amber-800">ردیف {toPersianDigits(d.row)}</span>
                        <span className="font-black text-[#3A241F]">{d.name}</span>
                        <span dir="ltr" className="font-bold text-[#503730]">{d.phones.map((p) => toPersianDigits(p)).join(' ، ')}</span>
                        {d.matched && <span className="text-[#6b5048]">← {d.matched}</span>}
                      </div>
                    ))}
                    {moreBtn('dup', dupRows.length)}
                  </div>
                  <button type="button" onClick={() => downloadCsv('مشتریان-تکراری.csv', [['ردیف', 'نام', 'شماره‌ها', 'همان مشتری در هورمند'], ...dupRows.map((d) => [d.row, d.name, d.phones.join(' - '), d.matched])])} className="mt-2 flex items-center gap-1 text-[11px] font-black text-amber-900 cursor-pointer" data-import-dups-download>
                    <Download className="w-3.5 h-3.5" />
                    <span className="max-sm:sr-only">دانلود فهرست تکراری‌ها (نام و شماره)</span>
                  </button>
                </details>
              )}
              {issueRows.length > 0 && (
                <details className="rounded-2xl border border-rose-200 bg-rose-50/50 px-3 py-2" data-import-issues open>
                  <summary className="cursor-pointer text-[11px] font-black text-rose-800">ردیف‌های ردشده و دلیل هر کدام ({toPersianDigits(issueRows.length)})</summary>
                  <div className="mt-2 max-h-48 overflow-y-auto divide-y divide-rose-100 text-[11px]">
                    {issueRows.slice(0, lim.issue).map((i, k) => (
                      <div key={k} className="py-1.5 flex gap-2">
                        <span className="shrink-0 font-black text-rose-700">ردیف {toPersianDigits(i.row)}</span>
                        <span className="shrink-0 font-bold text-[#3A241F] max-w-[40%] truncate">{i.what}</span>
                        <span className="text-[#6b5048]">{i.reason}</span>
                      </div>
                    ))}
                    {moreBtn('issue', issueRows.length)}
                  </div>
                  <button type="button" onClick={() => downloadCsv('ردیف‌های-ردشده.csv', [['ردیف', 'مشخصات', 'دلیل'], ...issueRows.map((i) => [i.row, i.what, i.reason])])} className="mt-2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black border border-rose-300 bg-white text-rose-800 cursor-pointer">
                    <Download className="w-3.5 h-3.5" />
                    <span className="max-sm:sr-only">دانلود فهرست خطاها</span>
                  </button>
                </details>
              )}
            </>
          )}
        </div>

        {rows && (
          <div className="flex flex-wrap items-center gap-1.5 px-5 pt-3 border-t border-[#EBDBCE]" data-import-sections>
            <span className="text-[10.5px] font-black text-[#8C6F66]">دکمهٔ پایین فقط این بخش‌ها را (با تیک‌خورده‌هایشان) اعمال کند:</span>
            {([
              ['new', 'افراد تازه', toAdd.length, 'violet'],
              ['addr', 'نشانی', pickedAddr.length, 'emerald'],
              ['names', 'نام', pickedNames.length, 'sky'],
              ['fields', 'تکمیل اطلاعات', pickedFields.length, 'teal'],
              ['numbers', 'شمارهٔ هم‌نام', pickedNumbers.length, 'indigo'],
              ['kinds', 'تغییر نوع مشتری', pickedKinds.length, 'rose'],
            ] as const).filter(([, , n]) => n > 0).map(([k, label, n, tone]) => (
              <label key={k} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-black cursor-pointer ${sect[k] ? `bg-${tone}-100 border-${tone}-400 text-${tone}-900` : 'bg-white border-[#EBDBCE] text-[#8C6F66]'}`} data-import-section={k}>
                <input type="checkbox" className="w-3.5 h-3.5" checked={sect[k]} onChange={(e) => setSect((x) => ({ ...x, [k]: e.target.checked }))} />
                {label} ({toPersianDigits(n)})
              </label>
            ))}
          </div>
        )}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[#EBDBCE]">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">
            انصراف
          </button>
          <button
            type="button"
            disabled={!rows || (finalAdd.length === 0 && finalAddr.length === 0 && finalNames.length === 0 && finalFields.length === 0 && finalNumbers.length === 0 && finalKinds.length === 0)}
            onClick={() => setRulesMode('confirm')}
            data-import-final
            className="px-5 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer"
          >
            {rows ? `افزودن ${toPersianDigits(finalAdd.length)} مشتری${finalKinds.length ? ` و عوض‌کردن نوع ${toPersianDigits(finalKinds.length)} مشتری` : ''}${finalAddr.length ? ` و به‌روزکردن نشانی ${toPersianDigits(finalAddr.length)} مشتری` : ''}${finalNames.length ? ` و عوض‌کردن نام ${toPersianDigits(finalNames.length)} مشتری` : ''}${finalFields.length ? ` و تکمیل اطلاعات ${toPersianDigits(finalFields.length)} مشتری` : ''}${finalNumbers.length ? ` و افزودن شماره به ${toPersianDigits(finalNumbers.length)} نفر` : ''}` : 'افزودن'}
          </button>
        </div>
      </div>
      {rulesMode && (
        <ImportRulesDialog
          mode={rulesMode}
          rules={rules}
          onChange={setRules}
          summary={{ add: finalAdd.length, renames: finalNames.length, addrUpdates: finalAddr.length, fieldUpdates: finalFields.length, duplicates: dupRows.length, rejected: issueRows.length, numberAdds: finalNumbers.length, kindChanges: finalKinds.length, mobileMust, sepidarOn: !!connected }}
          canSave={ctx.currentUser.role === 'SUPER_ADMIN'}
          onSave={() => { ctx.setSettings((s0) => ({ ...s0, importRules: rules })); ctx.showToast('قوانین ورود به‌عنوان قانون سازمان ذخیره شد.'); }}
          onCancel={() => setRulesMode(null)}
          onContinue={async () => {
            // the second question: the exact work, once more, in plain words
            const lines = [
              `${toPersianDigits(finalAdd.length)} مشتری تازه اضافه می‌شود`,
              finalFields.length ? `اطلاعات ${toPersianDigits(finalFields.length)} مشتری موجود ${rules.existing === 'fill' ? 'تکمیل' : 'عوض'} می‌شود` : '',
              finalNames.length ? `نام ${toPersianDigits(finalNames.length)} مشتری موجود عوض می‌شود` : '',
              finalNumbers.length ? `شمارهٔ ${toPersianDigits(finalNumbers.length)} نفر به همنام‌شان در هورمند افزوده می‌شود` : '',
              finalKinds.length ? `نوع ${toPersianDigits(finalKinds.length)} مشتری موجود عوض می‌شود (حقیقی، حقوقی یا فروشگاه)` : '',
              finalAddr.length ? `نشانی ${toPersianDigits(finalAddr.length)} مشتری موجود به‌روز می‌شود` : '',
              dupRows.length ? `${toPersianDigits(dupRows.length)} ردیف تکراری وارد نمی‌شود` : '',
            ].filter(Boolean);
            const ok = await askConfirm(`${lines.join('، ')}.\nاین کار با یک کلیک برگردانده نمی‌شود. مطمئن هستید که انجام شود؟`, { tone: 'warning', title: 'تأیید نهایی ورود', confirmText: 'بله، انجام شود', cancelText: 'نه، برگرد' });
            if (!ok) return;
            setRulesMode(null);
            onImport(finalAdd, finalAddrPart, namePart(finalNames), mergeParts(finalFields.map((u) => ({ id: u.id, patch: u.patch })), kindParts(finalKinds)), finalNumbers.map((n) => ({ id: n.id, phones: n.phones })));
            onClose();
          }}
        />
      )}
    </div>
  );
};
