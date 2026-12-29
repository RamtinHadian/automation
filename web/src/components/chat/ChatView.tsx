import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, CheckCheck, ListChecks, MessageCircle, Search, Send, Settings2, Users } from 'lucide-react';
import { api, ChatConversation, ChatGroup, ChatMessage } from '../../lib/api';
import { ChatGroupsDialog } from './ChatGroupsDialog';
import { useAppContext } from '../../context/AppContext';
import { QuickTaskDialog } from '../tasks/QuickTaskDialog';
import { toPersianDigits } from '../../lib/jalali';
import { isoToJalaliParts, JALALI_MONTHS } from '../../lib/taskDates';
import { isoDay } from '../../lib/adminStats';
import { setActiveChatPeer } from '../../lib/chatState';

const timeOf = (iso: string) => {
  const d = new Date(iso);
  return toPersianDigits(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
};
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = isoDay(new Date());
  const key = isoDay(d);
  if (key === today) return 'امروز';
  if (key === isoDay(new Date(Date.now() - 86400000))) return 'دیروز';
  const p = isoToJalaliParts(key);
  return p ? `${toPersianDigits(p[2])} ${JALALI_MONTHS[p[1] - 1]}` : key;
};

/** One tick = sent; two green ticks = the person has opened the conversation and seen it. */
export const Ticks: React.FC<{ read: boolean }> = ({ read }) =>
  read ? <CheckCheck className="w-3.5 h-3.5 text-[#16a34a]" aria-label="دیده شد" /> : <Check className="w-3.5 h-3.5 text-[#8C6F66]" aria-label="ارسال شد" />;

// names are written in full everywhere: no circle with the first letter of the name
/** Chat between colleagues, inside the «file» menu. */
export const ChatView: React.FC<{ initialPeer?: string; onPeerChange?: (id: string) => void }> = ({ initialPeer = '', onPeerChange }) => {
  const { staffList, currentUser, notifications, markNotificationsRead } = useAppContext();
  const [convs, setConvs] = useState<ChatConversation[]>([]);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const isManager = currentUser.role === 'SUPER_ADMIN' || currentUser.canSignOfficialLetters === true;
  const [peer, setPeer] = useState(initialPeer);
  const [taskFrom, setTaskFrom] = useState<{ id: string; text: string; from: string } | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLElement>(null);
  const [dock, setDock] = useState<{ left: number; width: number; bottom: number } | null>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  // the chat fills what is left of the window, so the typing bar is always in view and nothing needs scrolling
  useLayoutEffect(() => {
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const reserve = window.innerWidth < 768 ? 88 : 0; // the phone has a bottom menu bar
      setHeight(Math.max(300, window.innerHeight - (top - window.scrollY) - reserve));
    };
    // the typing bar floats at the very bottom of the window, exactly under the conversation column
    const place = () => {
      const el = threadRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setDock({ left: r.left, width: r.width, bottom: window.innerWidth < 768 ? 88 : 0 });
    };
    const all = () => { fit(); place(); };
    // the page itself does not scroll while the chat is open (so the chat, the typing bar and the window bottom always line up);
    // the area that scrolls in the app (data-app-scroll) is the one held still
    const area = document.querySelector<HTMLElement>('[data-app-scroll]');
    window.scrollTo(0, 0);
    area?.scrollTo(0, 0);
    const prevOverflow = document.documentElement.style.overflowY;
    const prevAreaOverflow = area?.style.overflowY ?? '';
    document.documentElement.style.overflowY = 'hidden';
    if (area) area.style.overflowY = 'hidden';
    all();
    const ro = new ResizeObserver(all);
    if (box.current) ro.observe(box.current);
    window.addEventListener('resize', all);
    window.addEventListener('scroll', place, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', all);
      window.removeEventListener('scroll', place);
      document.documentElement.style.overflowY = prevOverflow;
      if (area) area.style.overflowY = prevAreaOverflow;
    };
  }, [peer]);
  const lastCount = useRef(0);

  const people = useMemo(() => staffList.filter((u) => u.isActive !== false && u.id !== currentUser.id), [staffList, currentUser.id]);
  const nameOf = useCallback((id: string) => staffList.find((u) => u.id === id)?.fullName || 'کاربر', [staffList]);

  const loadConvs = useCallback(() => {
    api.chatConversations().then((r) => setConvs(r.conversations)).catch(() => {});
    api.chatGroups().then((r) => setGroups(r.groups)).catch(() => {});
  }, []);
  const loadMsgs = useCallback(
    (id: string) => {
      if (id.startsWith('g:')) {
        api.chatGroupMessages(id.slice(2)).then((r) => setMsgs(r.messages.map((m) => ({ id: m.id, from: m.from, to: id, text: m.text, at: m.at, read: m.seen > 0 })))).catch(() => {});
        return;
      }
      api.chatMessages(id).then((r) => setMsgs(r.messages)).catch(() => {});
    },
    []
  );
  const markRead = useCallback((id: string) => (id.startsWith('g:') ? api.chatGroupRead(id.slice(2)) : api.chatRead(id)), []);
  useEffect(() => {
    loadConvs();
    const t = window.setInterval(loadConvs, 5000);
    return () => window.clearInterval(t);
  }, [loadConvs]);

  // the open conversation: refreshed often so the ticks turn green quickly, and read as soon as it is visible
  useEffect(() => {
    setActiveChatPeer(peer);
    onPeerChange?.(peer);
    setMsgs([]);
    lastCount.current = 0;
    if (!peer) return;
    const read = () => {
      markRead(peer).then(() => loadConvs()).catch(() => {});
      const ids = notifications.filter((n) => !n.read && n.kind === 'chat' && n.ref?.id === peer).map((n) => n.id);
      if (ids.length) markNotificationsRead(ids);
    };
    loadMsgs(peer);
    read();
    const t = window.setInterval(() => {
      loadMsgs(peer);
      if (document.visibilityState === 'visible') markRead(peer).catch(() => {});
    }, 2500);
    return () => {
      window.clearInterval(t);
      setActiveChatPeer('');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer]);
  // a message that arrives while the conversation is open is read at once
  useEffect(() => {
    if (!peer) return;
    const ids = notifications.filter((n) => !n.read && n.kind === 'chat' && n.ref?.id === peer).map((n) => n.id);
    if (ids.length) {
      markNotificationsRead(ids);
      markRead(peer).catch(() => {});
    }
  }, [notifications, peer, markNotificationsRead, markRead]);
  useEffect(() => {
    if (msgs.length !== lastCount.current) {
      lastCount.current = msgs.length;
      endRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [msgs]);

  const send = async () => {
    const t = text.trim();
    if (!t || !peer || sending) return;
    setSending(true);
    const temp: ChatMessage = { id: 'tmp-' + Date.now(), from: currentUser.id, to: peer, text: t, at: new Date().toISOString(), read: false };
    setMsgs((m) => [...m, temp]);
    setText('');
    try {
      const saved: ChatMessage = peer.startsWith('g:')
        ? await api.chatGroupSend(peer.slice(2), t).then((g) => ({ id: g.id, from: g.from, to: peer, text: g.text, at: g.at, read: false }))
        : await api.chatSend(peer, t);
      setMsgs((m) => m.map((x) => (x.id === temp.id ? saved : x)));
      loadConvs();
    } catch {
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(t);
    } finally {
      setSending(false);
    }
  };

  const convOf = (id: string) => convs.find((c) => c.userId === id);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const withChat = convs.map((c) => c.userId);
    const ordered = [...withChat, ...people.map((p) => p.id).filter((id) => !withChat.includes(id))];
    return ordered.filter((id) => people.some((p) => p.id === id) && (!q || nameOf(id).toLowerCase().includes(q)));
  }, [convs, people, search, nameOf]);

  const peerUser = staffList.find((u) => u.id === peer);
  const peerGroup = peer.startsWith('g:') ? groups.find((g) => g.id === peer.slice(2)) : undefined;
  const isGroupPeer = peer.startsWith('g:');
  const shownGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => !q || g.name.toLowerCase().includes(q));
  }, [groups, search]);

  return (
    <div ref={box} style={height ? { height } : { height: 520 }} className="grid grid-cols-1 grid-rows-[minmax(0,1fr)] md:grid-cols-12 bg-white overflow-hidden">
      {/* conversations */}
      <aside className={`md:col-span-4 border-l border-[#EBDBCE]/60 flex flex-col min-h-0 ${peer ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 border-b border-[#EBDBCE]/60">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جستجوی همکار…" className="w-full pr-9 pl-3 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {isManager && (
            <button type="button" onClick={() => setGroupsOpen(true)} data-chat-groups-open className="w-full flex items-center gap-2 px-3.5 py-2.5 text-right text-[11px] font-black text-[#6E1B1B] bg-[#FBEFEA]/60 border-b border-[#EBDBCE]/40 cursor-pointer hover:bg-[#FBEFEA]"><Settings2 className="w-3.5 h-3.5" />ساخت و مدیریت گروه‌ها</button>
          )}
          {shownGroups.map((g) => {
            const gid = 'g:' + g.id;
            const nm = g.lastFrom === currentUser.id ? 'شما' : g.lastFrom ? nameOf(g.lastFrom) : '';
            return (
              <button key={gid} type="button" data-chat-group={g.id} onClick={() => setPeer(gid)} className={`w-full flex items-center gap-3 px-3.5 py-3 text-right cursor-pointer border-b border-[#EBDBCE]/40 transition-colors ${gid === peer ? 'bg-[#FBEFEA]' : 'hover:bg-[#FAF5F1]'}`}>
                <span className="w-9 h-9 shrink-0 rounded-xl bg-[#F6D9CD] text-[#6E1B1B] flex items-center justify-center"><Users className="w-4.5 h-4.5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-[12px] text-[#3A241F] truncate">{g.name}</span>
                    {g.lastText && <span className="text-[10px] text-[#8C6F66] shrink-0">{timeOf(g.lastAt)}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[11px] text-[#8C6F66] truncate">{g.lastText ? `${nm}: ${toPersianDigits(g.lastText)}` : `${toPersianDigits(g.memberIds.length)} عضو`}</span>
                    {g.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">{toPersianDigits(g.unread > 99 ? '99+' : g.unread)}</span>}
                  </div>
                </div>
              </button>
            );
          })}
          {list.length === 0 && shownGroups.length === 0 && <div className="p-6 text-center text-xs font-bold text-[#8C6F66]">همکاری پیدا نشد.</div>}
          {list.map((id) => {
            const c = convOf(id);
            const active = id === peer;
            return (
              <button key={id} type="button" onClick={() => setPeer(id)} className={`w-full flex items-center gap-3 px-3.5 py-3 text-right cursor-pointer border-b border-[#EBDBCE]/40 transition-colors ${active ? 'bg-[#FBEFEA]' : 'hover:bg-[#FAF5F1]'}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-[12px] text-[#3A241F] truncate">{nameOf(id)}</span>
                    {c && <span className="text-[10px] text-[#8C6F66] shrink-0">{timeOf(c.lastAt)}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[11px] text-[#8C6F66] truncate flex items-center gap-1">
                      {c ? (
                        <>
                          {c.lastFromMe && <Ticks read={c.lastRead} />}
                          <span className="truncate">{toPersianDigits(c.lastText)}</span>
                        </>
                      ) : (
                        <span className="text-[#B9A9A2]">{staffList.find((u) => u.id === id)?.departmentName}</span>
                      )}
                    </span>
                    {c && c.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">{toPersianDigits(c.unread > 99 ? '99+' : c.unread)}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* thread */}
      <section ref={threadRef} className={`md:col-span-8 flex flex-col min-h-0 bg-[#FDFAF8] ${peer ? 'flex' : 'hidden md:flex'}`}>
        {!peer ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[#8C6F66] p-8 text-center">
            <span className="w-16 h-16 rounded-3xl bg-[#F6D9CD] text-[#6E1B1B] flex items-center justify-center"><MessageCircle className="w-8 h-8" /></span>
            <div className="font-black text-sm text-[#3A241F]">گفتگو با همکاران</div>
            <p className="text-xs leading-6 max-w-xs">یک همکار را از فهرست انتخاب کنید. یک تیک یعنی پیام ارسال شده؛ دو تیک سبز یعنی دیده شده است.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-[#EBDBCE]/60 shrink-0">
              <button type="button" onClick={() => setPeer('')} className="md:hidden w-9 h-9 rounded-xl bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بازگشت"><ArrowRight className="w-4 h-4" /></button>
              <div className="min-w-0">
                <div className="font-black text-sm text-[#3A241F] truncate">{isGroupPeer ? peerGroup?.name || 'گروه' : nameOf(peer)}</div>
                <div className="text-[11px] text-[#8C6F66] truncate">{isGroupPeer ? (peerGroup ? `${toPersianDigits(peerGroup.memberIds.length)} عضو: ${peerGroup.memberIds.map(nameOf).join('، ')}` : '') : peerUser?.departmentName}</div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-1.5">
              {msgs.length === 0 && <div className="text-center text-xs font-bold text-[#8C6F66] py-10">هنوز پیامی نیست؛ اولین پیام را بنویسید.</div>}
              {msgs.map((m, i) => {
                const mine = m.from === currentUser.id;
                const newDay = i === 0 || isoDay(new Date(m.at)) !== isoDay(new Date(msgs[i - 1].at));
                return (
                  <React.Fragment key={m.id}>
                    {newDay && <div className="text-center py-2"><span className="px-3 py-1 rounded-full bg-white border border-[#EBDBCE] text-[10px] font-bold text-[#8C6F66]">{dayLabel(m.at)}</span></div>}
                    <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 shadow-sm ${mine ? 'bg-[#E3F5E9] text-[#1b3a28] rounded-br-md' : 'bg-white border border-[#EBDBCE] text-[#3A241F] rounded-bl-md'}`}>
                        {isGroupPeer && !mine && <div className="text-[11px] font-black text-[#6E1B1B] mb-0.5">{nameOf(m.from)}</div>}
                        <div className="text-[13px] leading-6 whitespace-pre-wrap break-words">{toPersianDigits(m.text)}</div>
                        <div className="flex items-center justify-end gap-1 mt-0.5 text-[10px] text-[#8C6F66]">
                          {currentUser.canUseTasks !== false && (
                            <button type="button" onClick={() => setTaskFrom({ id: m.id, text: m.text, from: nameOf(m.from) })} title="ساخت وظیفه از این پیام" aria-label="ساخت وظیفه از این پیام" className="ml-auto text-[#8C6F66] hover:text-sky-700 cursor-pointer" data-chat-make-task><ListChecks className="w-3.5 h-3.5" /></button>
                          )}
                          <span>{timeOf(m.at)}</span>
                          {mine && <Ticks read={m.read} />}
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={endRef} />
              {taskFrom && <QuickTaskDialog source={{ kind: 'chat', id: peer, title: `پیام ${taskFrom.from} در گفتگو` }} defaultTitle={taskFrom.text.replace(/\s+/g, ' ')} defaultBody={`پیام از ${taskFrom.from}:\n${taskFrom.text}`} onClose={() => setTaskFrom(null)} />}
            </div>
            <div className="h-[68px] shrink-0" aria-hidden />
            <div
              style={dock ? { position: 'fixed', left: dock.left, width: dock.width, bottom: dock.bottom } : undefined}
              className="z-30 p-3 max-md:pl-[76px] bg-white border-t border-[#EBDBCE] shadow-[0_-6px_20px_rgba(58,36,31,0.10)] flex items-end gap-2"
            >
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder="پیام خود را بنویسید…  (Enter = ارسال · Shift+Enter = خط بعد)" data-no-hint
                className="flex-1 resize-none max-h-32 px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl text-[13px] font-semibold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none"
              />
              <button type="button" onClick={() => void send()} disabled={!text.trim() || sending} className="w-11 h-11 rounded-2xl bg-[#6E1B1B] hover:bg-[#D34A32] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0" aria-label="ارسال">
                <Send className="w-4 h-4 -scale-x-100" />
              </button>
            </div>
          </>
        )}
      </section>
      {groupsOpen && <ChatGroupsDialog onClose={() => setGroupsOpen(false)} onChanged={loadConvs} />}
    </div>
  );
};
