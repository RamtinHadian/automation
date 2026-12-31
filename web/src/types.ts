export type UserRole = 'SUPER_ADMIN' | 'DEPT_ADMIN' | 'STAFF';

export interface Department {
  id: string;
  name: string;
  code: string;
  color: string;
  defaultQuotaGB: number;
  /** The manager of the unit: what the unit's people do in the automation comes to this person. */
  managerId?: string;
  /** the unit above this one in the organisation chart (internal letters climb from unit to unit) */
  parentId?: string;
}

export interface User {
  id: string;
  /** man / woman (set by the administrator): the staff exams send questions meant for women or men only to them */
  gender?: 'M' | 'F';
  fullName: string;
  email: string;
  password?: string;
  avatarUrl: string;
  avatarInitials: string;
  role: UserRole;
  departmentId: string;
  departmentName: string;
  storageQuotaGB: number;
  storageUsedGB: number;
  isActive: boolean;
  lastLogin: string;
  canSendOfficialLetters?: boolean;
  canSignOfficialLetters?: boolean;
  /** the person's sample signature (small transparent PNG); only administrators and the person receive the image, the others get hasSignature */
  signatureUrl?: string;
  hasSignature?: boolean;
  /** Access to the task-management menu (super/department admins always have it). */
  canUseTasks?: boolean;
  /** after how many days a finished task made by this person goes to the archive by itself (empty = the company's number, 0 = never) */
  taskArchiveDays?: number;
  /** Access to the customer (CRM) menu; admins always have it. */
  canUseCrm?: boolean;
  /** Warranty menu (also open to everybody who works with customers). */
  canUseWarranty?: boolean;
  /** The admin allowed this person to send SMS to customers (admins always may). */
  canSendSms?: boolean;
  /** the warehouse module (admins always have it) */
  canUseWarehouse?: boolean;
  /** Sees every customer, opportunity and follow-up of the team (otherwise only their own). Administrators always do. */
  canSeeTeamCrm?: boolean;
  /** a senior manager ticked in the console: sees the money of opportunities and sales (the managing director always does) */
  canSeeSalesMoney?: boolean;
  /** with «مشتریان همکاران»: only the customers of these colleagues are added to the person's own (empty = every colleague) */
  crmTeamIds?: string[];
  /** whose deals this person may issue an invoice on: the ones he reaches (default), only his own, or his own and invoiceTeamIds' */
  invoiceScope?: 'visible' | 'own' | 'people';
  invoiceTeamIds?: string[];
  /** customers (ids) this person may work with in addition to his own, picked by an administrator */
  crmCustomerIds?: string[];
  /** warehouses (ids) this person works with (none = every warehouse) */
  whWarehouseIds?: string[];
  /** single products picked for this person, each with what may be seen of it: the stock (qty) and the price */
  whProducts?: { id: string; qty: boolean; price: boolean }[];
  /** a sales representative («نماینده فروش»): works on his own with his own customers and only with the people named in agentContactIds (and the managing director); his only correspondence is an internal letter to the managing director */
  isAgent?: boolean;
  agentContactIds?: string[];
  /** an employee (subordinate) of a sales representative: the id of that representative; he sees only his agent, the agent's other employees and the managing director */
  agentOwnerId?: string;
  /** sees a pop-up for every incoming call of the company, not only the calls of the own extension */
  canSeeAllCalls?: boolean;
  /** the secretariat of the contracts: registers a contract (gives it its number in the register) and moves it between the later statuses */
  /** may work with contracts (write, circulate, comment); without it only the CEO and administrators see the contracts menu */
  canUseContracts?: boolean;
  /** may make a sales-return invoice and take club credit away (the top managers always may) */
  canReturnInvoice?: boolean;
  canRegisterContracts?: boolean;
  /** keeps the register of incoming letters («نامه‌های وارده»): registers them and refers them to colleagues */
  canRegisterIncoming?: boolean;
  /** sees every contract of the company (without it: only the own contracts and those he is responsible for) */
  canSeeAllContracts?: boolean;
  /** what the person may ask of the accounting program (Sepidar): view, customer, quotation, invoice, receipt */
  sepidarPerms?: string[];
  /** sub-menus the administrator switched off for this person (see lib/permissions.ts); everything else of the menus they may enter is open */
  hiddenSub?: string[];
  /** the warehouse product groups the person may see (none = every group) */
  whGroups?: string[];
  /** Access to the management statistics page (admins always have it). */
  canViewStats?: boolean;
  /** May publish on the bulletin board (admins always may). */
  canPostAnnouncements?: boolean;
  /** may run recruitment: job openings, applicants, their exam results (the CEO and administrators always may) */
  canRecruit?: boolean;
  /** Phone extension on the company phone system (for incoming-call pop-ups and click-to-call). */
  extension?: string;
  /** more extensions of the same person (a desk phone and a softphone…), besides the main one */
  extensions?: string[];
  /** Mobile number for SMS notifications (optional). */
  mobile?: string;
  /** more phone numbers of the same person, besides the main mobile */
  mobiles?: string[];
  /** The user's own letter-editor settings (fonts, sizes, positions...), restored every time the editor opens. */
  letterPrefs?: Record<string, unknown>;
  themeId?: string;
}

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface TaskChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TaskComment {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
  /** people named with «@» in the text: they are told and may open the task */
  mentions?: string[];
  /** files put on this comment (the bytes are kept with the task) */
  attachments?: CustomerFile[];
}

/** how a task repeats; the next turn is made when the current one is finished (weekdays: 0 = Saturday … 6 = Friday) */
export interface TaskRecurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  weekdays?: number[];
  monthMode?: 'day' | 'nth';
  monthDay?: number;
  /** 1..4 = the first … fourth, -1 = the last */
  nth?: number;
  nthWeekday?: number;
  endType: 'never' | 'count' | 'until';
  count?: number;
  until?: string;
  /** which turn this task is (kept by the server) */
  n?: number;
}

/** one line of the history that the server writes for every change; it can never be removed */
export interface TaskHistoryEntry {
  id: string;
  at: string;
  userId: string;
  userName: string;
  text: string;
}

/** the answer of the final approver (kept by the server) */
export interface TaskApproval {
  state: 'approved' | 'returned';
  reason?: string;
  at: string;
  byId: string;
  byName: string;
}

export type ReportItemStatus = 'DONE' | 'IN_PROGRESS' | 'BLOCKED';

export interface DailyReportItem {
  id: string;
  text: string;
  taskId?: string;
  /** Time spent, in hours. */
  hours?: number;
  status: ReportItemStatus;
}

export interface DailyReport {
  id: string;
  userId: string;
  authorName: string;
  /** Report day as yyyy-mm-dd. */
  date: string;
  summary: string;
  items: DailyReportItem[];
  blockers: string;
  tomorrow: string;
  recipientIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type CustomerStatus = 'LEAD' | 'ACTIVE' | 'INACTIVE' | 'INQUIRER';
export type DealStage = 'NEW' | 'CONTACTED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
export type ActivityType = 'NOTE' | 'CALL' | 'MEETING' | 'FOLLOWUP' | 'MISSING' | 'QUOTE';

/** A file kept on a customer's page (contract, payment slip, photo). The bytes are on the server; this is its entry in the list. */
export interface CustomerFile {
  id: string;
  name: string;
  size: number;
  type: string;
  at: string;
  byId: string;
  byName: string;
}

export interface Customer {
  id: string;
  name: string;
  /** phone-book entries that are NOT customers (supplier, colleague, agent, other); empty = a customer of the CRM */
  contactType?: 'SUPPLIER' | 'COLLEAGUE' | 'AGENT' | 'OTHER';
  /** sales representatives (user ids) the administrator showed this customer to: they see the name only, no number or address, and can press «call» */
  agentViewerIds?: string[];
  /** the page got this customer without numbers and address (shown to a representative): only the call button works */
  hiddenContact?: boolean;
  /** What Sepidar keeps about the customer (credit ceiling, discount rate, groups, black list…): only used where Hoormand is connected to Sepidar. */
  sepidarInfo?: Record<string, string>;
  /** Files kept on the customer's page. */
  attachments?: CustomerFile[];
  /** Set when the customer opened the company bot (Telegram / Bale) with his link. */
  telegramChatId?: string;
  baleChatId?: string;
  company?: string;
  /** Real person (default) or legal entity. */
  kind?: 'PERSON' | 'COMPANY' | 'SHOP';
  /** also (or only) a supplier: the same person / company can be both a customer and a supplier */
  isSupplier?: boolean;
  // --- shop («SHOP»): the shop's name is name / company; the owner is firstName / lastName
  /** What the shop sells or does (guild / line of business). */
  shopType?: string;
  /** Business licence (پروانهٔ کسب) or guild number. */
  licenseNumber?: string;
  // --- real person
  firstName?: string;
  lastName?: string;
  fatherName?: string;
  nationalCode?: string;
  idNumber?: string;
  /** ISO date (Gregorian), shown in the Persian calendar. */
  birthDate?: string;
  gender?: 'M' | 'F';
  // --- legal entity
  companyType?: string;
  /** شناسه ملی (11 digits) */
  nationalId?: string;
  economicCode?: string;
  registrationNumber?: string;
  registrationDate?: string;
  repName?: string;
  repPosition?: string;
  repMobile?: string;
  /** more representatives / contact people of the company, besides the first one above */
  reps?: { name: string; position?: string; mobile?: string }[];
  // --- address
  province?: string;
  city?: string;
  postalCode?: string;
  website?: string;
  /** marketing: title (آقا / خانم / دکتر…), role in the company, lead status, industry and «do not send e-mail» */
  prefix?: string;
  role?: string;
  leadStatus?: string;
  industry?: string;
  noEmail?: boolean;
  /** Who introduced this customer (for marketing figures). */
  referrer?: { kind: 'CUSTOMER' | 'STAFF' | 'OTHER'; id?: string; name: string; phone?: string };
  /** Every mobile and landline number, unlimited (mobiles start with 09). The main number comes first. */
  phones: string[];
  /** The one landline that is a fax machine. */
  faxNumber?: string;
  /** What the customer is looking for (product, kind, budget…). */
  interest?: string;
  email?: string;
  address?: string;
  status: CustomerStatus;
  source?: string;
  tags: string[];
  ownerId: string;
  ownerName: string;
  notes?: string;
  /** the notes paragraph by paragraph, each with its time and writer (`notes` keeps the same text joined by new lines) */
  noteLog?: NoteEntry[];
  /** virtual interactions per network (bale, eitaa, rubika, instagram, linkedin, whatsapp, whatsappBusiness, telegram) */
  social?: Record<string, SocialEntry>;
  createdAt: string;
  updatedAt: string;
}

/** A ready-made message for customers: a text ({name} = the customer's name), a link and a file kept on the server (sent as a public download link). */
export interface CustomerMsgTemplate {
  id: string;
  title: string;
  text: string;
  link?: string;
  fileId?: string;
  fileName?: string;
}

/** What a customer has on one social network: switched on, his accounts there, and how many times we were in touch. */
export interface SocialEntry {
  on: boolean;
  accounts: string[];
  count: number;
}

/** What a customer has on one social network: switched on, his accounts there, and how many times we were in touch. */
export interface SocialEntry {
  on: boolean;
  accounts: string[];
  count: number;
}

/** One paragraph of a record's notes: when it was written (date, hour, minute) and by whom. */
export interface NoteEntry {
  text: string;
  at: string;
  byId: string;
  byName: string;
  editedAt?: string;
  editedByName?: string;
  /** only while it is being typed (not locked with Enter yet) */
  draft?: boolean;
}

export interface Deal {
  id: string;
  title: string;
  /** made from a lead of this marketing campaign (id and name) */
  fromCampaignId?: string;
  fromCampaignName?: string;
  customerId: string;
  customerName: string;
  /** کد کالا: the code of the product / service this opportunity is about. */
  productCode?: string;
  /** This opportunity's lines were put in the proforma of another opportunity (its id): its amount is counted there, once; the real amount is kept in mergedAmount. */
  mergedInto?: string;
  mergedAmount?: number;
  /** How many of the product (default 1); amount = quantity x unitPrice. */
  quantity?: number;
  /** The price of one (in the same unit as amount). */
  unitPrice?: number;
  /** The prices offered for one: the cash price and the prices for paying later (45 days, one month…). The one used for the amount is in unitPrice; priceChoice says which. */
  priceOptions?: { id: string; /** '' = cash, otherwise the term («۴۵ روزه») */ term: string; unitPrice: number }[];
  /** the id of the option whose price is in unitPrice (empty when the price was typed by hand) */
  priceChoice?: string;
  /** Amount in Toman. */
  amount: number;
  stage: DealStage;
  ownerId: string;
  ownerName: string;
  /** More people in charge of the same deal (besides the main owner). */
  coOwnerIds?: string[];
  coOwnerNames?: string[];
  /** Who created the opportunity (set by the server once; older opportunities have none). */
  createdById?: string;
  createdByName?: string;
  /** True when the creator was filled in later from the main owner (the real creator was not recorded). */
  createdByGuess?: boolean;
  /** opportunities that were written together share this id (they are shown as linked) */
  groupId?: string;
  /** the place of the opportunity inside its group (1, 2, 3... in the order they were written) */
  groupSeq?: number;
  /** Expected closing day, yyyy-mm-dd. */
  expectedClose?: string;
  /** The hour and minute of the expected closing, «HH:MM» (empty = the time the opportunity was created at); a reminder comes at that moment. */
  expectedCloseTime?: string;
  notes?: string;
  /** the notes paragraph by paragraph, each with its time and writer (`notes` keeps the same text joined by new lines) */
  noteLog?: NoteEntry[];
  createdAt: string;
  updatedAt: string;
  /** the bank payment slips (photos / PDF) of a won sale; the bytes are kept with the customer's files */
  receipts?: CustomerFile[];
  closedAt?: string;
  /** Why the opportunity was lost (required when the stage is «از دست رفت»). */
  lostReason?: string;
  lostNote?: string;
  /** Proforma invoice (created when the deal reaches «پیشنهاد ارسال شد»). */
  items?: ProformaItem[];
  discountPercent?: number;
  taxPercent?: number;
  proformaNumber?: string;
  /** the discount campaign this proforma / invoice was issued under (for the campaign report) */
  campaign?: DealCampaign;
  /** an invoice issued straight to a customer (no proforma, not an opportunity of the pipeline) */
  standalone?: boolean;
  /** Which company issues the proforma («main» = the organisation itself, else the id of a ProformaIssuer). */
  proformaIssuerId?: string;
  /** CEO approval of the proforma (kept by the server when the approval setting is on). */
  proformaApproval?: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    requestedBy?: string;
    requestedByName?: string;
    requestedAt?: string;
    decidedBy?: string;
    decidedByName?: string;
    decidedAt?: string;
    note?: string;
    /** the people who approve one after the other (fixed when the proforma is sent), the place of the one whose turn it is, and what each has decided */
    chain?: string[];
    step?: number;
    /** when a workflow decides: its instance and name */
    workflowId?: string;
    workflowName?: string;
    /** only sent by the browser: «I approve this step» while the proforma stays waiting for the next person */
    decision?: 'APPROVED' | 'REJECTED';
    steps?: { id: string; name: string; status: 'APPROVED' | 'REJECTED'; at: string; note?: string }[];
  };
  /** Issue day and last valid day, yyyy-mm-dd. */
  proformaAt?: string;
  /** Hoormand's own sales invoice (official or unofficial): a frozen copy of the proforma at the moment it was issued; written by the server, never edited, only cancelled. */
  invoice?: DealInvoice;
  /** the commission of THIS sale, chosen by a manager: a percent of its amount or a fixed amount; it replaces the general rule for this sale (written by the server only) */
  commissionOverride?: { type: 'percent' | 'amount'; value: number; note?: string; byName?: string; at?: string };
  /** sales returns of the invoice (written by the server only; see server/internal/api/invoice_return.go) */
  returns?: DealReturn[];
  /** Texts typed in by hand when the proforma was made (override the defaults from settings and the customer). */
  proformaFields?: ProformaFields;
  validUntil?: string;
  terms?: string;
}

export interface NotifyRule {
  /** Off = this event (or kind) never shows or sounds. */
  enabled?: boolean;
  /** A built-in sound id, «custom:<id>» for an uploaded one, «none» for silence, or «inherit» (events only). */
  sound?: string;
  popup?: boolean;
  /** System (OS) notification while the window is behind others. */
  os?: boolean;
  /** Push to phones when the app is closed. */
  push?: boolean;
}

/** How notifications look and sound in the whole organisation (set by an admin). */
export interface NotifySettings {
  /** the colour of the incoming-call pop-up per customer status (LEAD, ACTIVE, INACTIVE, INQUIRER and the other kinds of caller): `on` switches it, `color` is a #hex */
  callColors?: Record<string, { on?: boolean; color?: string }>;
  enabled?: boolean;
  volume?: number;
  popupSeconds?: number;
  /** show the pop-ups one at a time, each with a countdown, the next one starts when the one before is closed or opened (default on) */
  popupQueue?: boolean;
  /** the pop-ups of the other notifications stay until they are closed (no timer) */
  popupFixed?: boolean;
  /** an incoming-call pop-up stays until the call ends but at most this many seconds (0 = until the call ends, no limit; default 120) */
  callPopupSeconds?: number;
  /** the default look of the pop-ups for everybody: the style («classic», «glass», «bar») and the size («auto» by importance, «sm», «md», «lg»); a person's own choice wins */
  look?: { style?: 'classic' | 'glass' | 'bar'; size?: 'auto' | 'sm' | 'md' | 'lg' };
  quiet?: { enabled: boolean; from: string; to: string };
  kinds?: Partial<Record<'file' | 'letter' | 'task' | 'alert' | 'call' | 'chat', NotifyRule>>;
  events?: Record<string, NotifyRule>;
}

export interface ProformaFields {
  title?: string;
  subject?: string;
  sellerName?: string;
  sellerAddress?: string;
  sellerPhone?: string;
  sellerEconomicCode?: string;
  buyerName?: string;
  buyerCompany?: string;
  buyerPhones?: string;
  buyerAddress?: string;
  buyerEmail?: string;
  bankInfo?: string;
  footerText?: string;
  /** Official (tax) details; printed on proformas of an official issuer. */
  sellerNationalId?: string;
  sellerRegistrationNumber?: string;
  sellerPostalCode?: string;
  buyerNationalId?: string;
  buyerEconomicCode?: string;
  buyerPostalCode?: string;
  sellerProvince?: string;
  sellerCounty?: string;
  sellerCity?: string;
  buyerProvince?: string;
  buyerCounty?: string;
  buyerCity?: string;
  /** نقدی / غیرنقدی on the official form (default cash). */
  paymentType?: 'CASH' | 'CREDIT';
  /** Untick to leave the company stamp / the signature scan off this proforma (default: shown). */
  showStamp?: boolean;
  showSignature?: boolean;
}

export interface ProformaItem {
  title: string;
  /** شناسه کالا / خدمت (required on an official proforma) */
  code?: string;
  description?: string;
  qty: number;
  unit?: string;
  /** Toman. */
  unitPrice: number;
  /** Fixed discount on this row, Toman. */
  discount?: number;
  /** the row discount was put in by itself from a running «services only» campaign (it follows quantity and price until the person types his own) */
  campaignDiscount?: boolean;
  /** the warehouse these goods leave (chosen when the product is picked from the warehouse list) */
  warehouseId?: string;
  warehouseTitle?: string;
}

export type ProformaSectionId = 'meta' | 'parties' | 'items' | 'totals' | 'terms' | 'signatures';
export type ProformaHeaderItem = 'logo' | 'company' | 'title';

/** «فاکتور برگشت از فروش»: goods taken back from an issued invoice; frozen. */
export interface DealReturn {
  id: string;
  number: string;
  at: string;
  byName?: string;
  reason: string;
  lines: { i: number; title: string; unit?: string; qty: number; unitPrice: number; amount: number }[];
  amount: number;
  invoiceNumber?: string;
  toClub?: boolean;
}

/** The invoice of a deal (made from its proforma; see server/internal/api/invoice.go). */
export interface DealInvoice {
  /** empty while the invoice waits for the number Sepidar gives it (status «pending») */
  number: string;
  kind: 'OFFICIAL' | 'UNOFFICIAL';
  status: 'issued' | 'cancelled' | 'pending' | 'awaiting';
  /** «awaiting»: the people who may approve it (any one is enough), and later who approved */
  /** when a workflow decides: its instance and name */
  workflowId?: string;
  workflowName?: string;
  approvers?: string[];
  /** the place of the approver whose turn it is, and what each has decided */
  step?: number;
  steps?: { id: string; name: string; status: string; at: string; note?: string }[];
  approvalSteps?: { id: string; name: string; status: string; at: string; note?: string }[];
  approvedByName?: string;
  approvedAt?: string;
  issuedAt: string;
  issuedById?: string;
  issuedByName?: string;
  issuerId?: string;
  proformaNumber?: string;
  items: ProformaItem[];
  discountPercent?: number;
  taxPercent?: number;
  fields?: ProformaFields;
  amount?: number;
  customerName?: string;
  note?: string;
  /** the invoice was issued as «paid» (a cash sale): the finance page does not call it unpaid */
  paid?: boolean;
  /** how it is settled in Sepidar: «CREDIT» نسیه (default) or «CASH» نقدی; the day it must be settled; the code of the warehouse the goods leave */
  settlement?: 'CREDIT' | 'CASH';
  dueDate?: string;
  stockCode?: string;
  cancelledAt?: string;
  cancelledByName?: string;
  cancelReason?: string;
  /** where the invoice went in Sepidar (written by the server when the accounting program reports it; the invoice itself never changes) */
  sepidar?: { id: number; number?: number; at?: string };
}

/** How proforma invoices look; designed by an admin with drag and drop. */
export interface ProformaTemplate {
  presetId: string;
  colors: { primary: string; accent: string; tableHead: string; tableHeadText: string; paper: string; soft: string; text: string };
  headerStyle: 'band' | 'plain' | 'boxed';
  /** Left-to-right order in the RTL header: the first item is at the right edge. */
  headerOrder: ProformaHeaderItem[];
  /** Logo for proformas only; empty = the organisation logo. */
  logoUrl?: string;
  /** Logo height in mm. */
  logoSize: number;
  showLogo: boolean;
  contact: { address: boolean; phone: boolean; economicCode: boolean; website: boolean };
  title: string;
  titleEn: string;
  sections: { id: ProformaSectionId; visible: boolean }[];
  tableStyle: 'striped' | 'lined' | 'grid';
  radius: number;
  fontSize: number;
  totalsAlign: 'start' | 'end';
  footerText: string;
  showFooterContact: boolean;
  /** Invoice number pattern: {YYYY} Jalali year, {YY} two digits, {NNNN} running number (as many N as digits). */
  numberFormat: string;
  /** The running number of the first invoice. */
  numberStart: number;
}

export interface CrmActivity {
  id: string;
  customerId: string;
  dealId?: string;
  type: ActivityType;
  text: string;
  /** «MISSING»: the product the customer asked for and the shop did not have (feeds the missing-products report). */
  itemName?: string;
  qty?: number;
  /** «QUOTE»: a price given to the customer without a proforma. productId / productCode tie it to the warehouse's product. */
  productId?: string;
  productCode?: string;
  spec?: string;
  /** The price the company gave (Toman, per unit) and the price the customer wished for. */
  price?: number;
  askedPrice?: number;
  unit?: string;
  /** Follow-ups: the day it is due, yyyy-mm-dd. */
  dueDate?: string;
  done?: boolean;
  doneAt?: string;
  /** Whose follow-up it is. */
  ownerId: string;
  ownerName: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface OrgLetterTemplate {
  /** Fonts, sizes, page size, header title, margins and the positions of signature / stamp. */
  layout: Record<string, unknown>;
  /** Standard opening text of a new letter (optional). */
  bodyHtml?: string;
  /** When true every letter starts from this template and personal editor settings are ignored. */
  locked?: boolean;
  savedBy?: string;
  savedAt?: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  creatorId: string;
  creatorName: string;
  assigneeIds: string[];
  /** more people told when the task is sent for review («در انتظار بررسی»), besides its creator */
  reviewerIds?: string[];
  /** Due date as yyyy-mm-dd. */
  dueDate?: string;
  checklist: TaskChecklistItem[];
  comments: TaskComment[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  /** finished work put away: seen only by the top admin and the people who had a part in it */
  archived?: boolean;
  /** files kept on the task (PDF, pictures…); the bytes are on the server */
  attachments?: CustomerFile[];
  /** labels, and the category or project the task belongs to */
  tags?: string[];
  project?: string;
  /** the customer file the task is about */
  customerId?: string;
  customerName?: string;
  /** when it starts, when it is due (with a time of day), and the moment the person responsible is reminded: three separate things */
  startDate?: string;
  startTime?: string;
  dueTime?: string;
  remindDate?: string;
  remindTime?: string;
  recurrence?: TaskRecurrence;
  /** the person who alone may finish the task; the others send it for approval */
  approverId?: string;
  approval?: TaskApproval;
  /** written by the server: every change, never removable */
  history?: TaskHistoryEntry[];
  /** people named in a comment (written by the server) */
  watcherIds?: string[];
  /** the task this one was repeated from / the one made after it */
  sourceTaskId?: string;
  nextTaskId?: string;
  /** the board column the card sits in (custom columns; the status is never changed by moving a card) */
  columnId?: string;
  /** how far along (0–100, set by hand) and how much it weighs in the progress of its project (1–10) */
  progress?: number;
  weight?: number;
  /** other tasks that must be finished first */
  dependsOn?: string[];
  /** where it came from: a letter, a chat message, a warranty request … */
  source?: { kind: string; id: string; title: string };
  /** made from a request form (the answers) */
  form?: { id: string; name: string; answers: { label: string; value: string }[] };
  /** who finished it (set by the server) */
  completedById?: string;
  completedByName?: string;
}

export interface LetterReferral {
  id: string;
  fromUser: User;
  toUser: User;
  date: string;
  comment: string;
}

export type FileCategory = 'doc' | 'sheet' | 'pdf' | 'word' | 'image' | 'video' | 'zip' | 'code';

export interface FileItem {
  id: string;
  name: string;
  extension: string;
  size: string;
  sizeBytes: number;
  category: FileCategory;
  lastModified: string;
  owners: {
    name: string;
    avatarUrl: string;
    initials: string;
  }[];
  isStarred?: boolean;
  isTrashed?: boolean;
  folderId?: string;
  downloadUrl?: string;
  sharedWithCount?: number;
}

export interface QuickAccessFolder {
  id: string;
  title: string;
  categoryLabel?: string;
  sharedWith: {
    name: string;
    avatarUrl: string;
    initials: string;
  }[];
  isActiveFolder?: boolean;
  lastModified?: string;
  isProjectDoc?: boolean;
}

export type TransferStatus = 'PENDING' | 'DELIVERED' | 'DOWNLOADED' | 'EXPIRED';

export interface FileTransfer {
  id: string;
  /** The system administrator removed the file from the server (the history stays). */
  fileDeletedAt?: string;
  fileDeletedByName?: string;
  fileDeletedReason?: string;
  /** The administrator marked this file «keep» (the retention period does not delete it). */
  keepForever?: boolean;
  fileId: string;
  fileName: string;
  fileSize: string;
  category: FileCategory;
  sender: User;
  recipients: User[];
  note?: string;
  letterContentHtml?: string;
  letterNumber?: string;
  pageSize?: string;
  status: TransferStatus;
  sentAt: string;
  expiresAt: string;
  downloadsCount: number;
  maxDownloads?: number;
  isEncrypted?: boolean;
  fileDataUrl?: string;
  isOfficialLetter?: boolean;
  signatureStatus?: 'PENDING_SIGNATURE' | 'SIGNED' | 'REJECTED';
  signedBy?: string;
  signedAt?: string;
  signatureComment?: string;
  signatureImageUrl?: string;
  companyStampImageUrl?: string;
  referrals?: LetterReferral[];
  isArchived?: boolean;
  /** received files: the people who put it in their own archive (each person's archive is theirs only) */
  archivedBy?: string[];
  archivedAt?: string;
  /** Set when the author edited the letter before it was signed. */
  editedAt?: string;
  signatureHeight?: number;
  signatureOffsetX?: number;
  signatureOffsetY?: number;
  // Signature image and stamp can each be moved independently of the name/title block (px)
  signatureImgOffsetX?: number;
  signatureImgOffsetY?: number;
  stampHeight?: number; // اندازهٔ مهر (اگر خالی باشد متناسب با امضا)
  logoSize?: number; // اندازهٔ لوگو در سربرگ نامه (پیکسل)
  logoOffsetX?: number;
  logoOffsetY?: number;
  orgTextOffsetX?: number;
  orgTextOffsetY?: number;
  orgTextScale?: number; // ضریب اندازهٔ نام و عنوان سازمان در سربرگ نامه
  stampOffsetX?: number;
  stampOffsetY?: number;
  /** Untick to leave the signature scan / the stamp off this letter (default: shown). */
  showSignatureImage?: boolean;
  showStampImage?: boolean;
  /** Untick to leave the title («شماره:», «تاریخ:», «پیوست:») out of the letter header while its value stays, e.g. on letterhead paper that already has the titles printed (default: shown). */
  showLetterNumber?: boolean;
  showLetterDate?: boolean;
  showLetterAttachment?: boolean;
  /** the company logo in the letterhead (false = hidden) */
  showLogo?: boolean;
  /** the organisation name and subtitle beside the logo (false = hidden) */
  showOrgName?: boolean;
  /** the subject line of the letter (false = hidden) */
  showSubject?: boolean;
  headerCenterOffsetX?: number;
  headerCenterOffsetY?: number;
  subjectOffsetX?: number;
  subjectOffsetY?: number;
  metaOffsetX?: number;
  footerNoteOffsetX?: number;
  metaOffsetY?: number;
  footerNoteOffsetY?: number;
  headerCenterFontFamily?: string;
  subjectFontFamily?: string;
  metaFontFamily?: string;
  letterFontFamily?: string;
  signerFontFamily?: string;
  signerFontSize?: number;
  customSignerName?: string;
  customSignerTitle?: string;
  bodyOffsetX?: number;
  bodyOffsetY?: number;
  /** Where the logo + organisation name box sits (px from its own place). */
  orgOffsetX?: number;
  orgOffsetY?: number;
  bodyPaddingX?: number;
  /** small layout settings of the letter: the gap between the lines of «شماره / تاریخ / پیوست» and the name under the stamp and signature */
  fx?: LetterFx;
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
  /** The ready-made letterhead (decoration, address and phone in the footer) chosen for an official letter on the «سربرگ رسمی با آرم» paper. */
  letterhead?: import('./lib/letterheads').LetterheadChoice;
  showFooterNote?: boolean;
  attachmentFileName?: string;
  attachmentFileSize?: string;
  attachmentFileDataUrl?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  description?: string;
  message?: string;
  timestamp: string;
  type: 'INFO' | 'WARNING' | 'ALERT' | 'SUCCESS' | 'TRANSFER_RECEIVED' | 'TRANSFER_DOWNLOADED' | 'QUOTA_ALERT' | 'SYSTEM';
  isRead: boolean;
  link?: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userName: string;
  userEmail: string;
  action: string | 'LOGIN' | 'LOGOUT' | 'FILE_UPLOAD' | 'FILE_DOWNLOAD' | 'FILE_TRANSFER' | 'FILE_DELETE' | 'USER_CREATE' | 'USER_UPDATE' | 'USER_DELETE' | 'DEPARTMENT_CHANGE' | 'QUOTA_UPDATE' | 'QUOTA_CHANGE' | 'PERMISSION_CHANGE' | 'ADMIN_SETTING_CHANGE' | 'SETTINGS_UPDATE' | 'SECURITY_EVENT' | 'CEO_CHANGE';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  ipAddress: string;
  /** what the server itself saw as the sender (the router's address when it rewrites the sender) */
  ipSeen?: string;
  /** 'browser' = ipAddress is the public address the person's browser reported */
  ipVia?: string;
  details: string;
}

export interface LetterNumberingSettings {
  prefix: string; // پیشوند سازمانی (مثال: "۱۰" یا "ات")
  nextNumber: number; // شماره بعدی اندیکاتور (مثال: 1001)
  incrementStep?: number; // گام افزایش خودکار پلکانی (مثال: 1 یا 5)
  year: string; // سال صدور (مثال: "1404" یا "1405")
  formatPattern: string; // a token list such as 'P_Y_N' (see lib/letterNumbering.ts); the older names like 'PREFIX_YEAR_NUM' still work
  requireAttachmentForFinancial?: boolean;
  allowUniversalReferral?: boolean;
  defaultFooterNote?: string;
  showFooterNote?: boolean;
  /** put the Persian month number (۰۱ … ۱۲) after the year; it changes by itself every month */
  includeMonth?: boolean;
  /** what stands between the parts of the number: «/» (default) or «-» */
  separator?: '/' | '-';
}

export interface CustomFont {
  id: string;
  name: string;
  fontFamily: string;
  fileName?: string;
  format?: 'truetype' | 'woff' | 'woff2' | 'opentype';
  dataUrl?: string;
  isDefault?: boolean;
  uploadedAt?: string;
  sizeBytes?: number;
}

export interface SystemSettings {
  companyName?: string; // نام رسمی شرکت / سازمان
  companySubtitle?: string; // عنوان فرعی سربرگ اداری
  /** Name printed on proforma invoices (falls back to companyName). */
  proformaCompanyName?: string;
  notifySettings?: NotifySettings;
  proformaTemplate?: ProformaTemplate;
  /** numbering, printed look and the sorts of meeting minutes */
  minutesConfig?: MinutesConfig;
  /** numbering of the contract register and the circulation steps */
  contractsConfig?: ContractsConfig;
  /** names of menus and sub-menus the administrator changed to fit the company's work: id (e.g. «files», «files.minutes») → name */
  menuLabels?: Record<string, string>;
  /** the biggest attached file (scan of a policy, signed minutes …) in megabytes; 25 when empty */
  attachmentMaxMb?: number;
  companyAddress?: string;
  companyPhone?: string;
  companyEconomicCode?: string;
  companyWebsite?: string;
  /** A proforma may be sent only after the CEO approved it (the CEO's stamp and signature are then put on it automatically). */
  proformaApprovalRequired?: boolean;
  /** a new customer or person must have a complete mobile number (default: yes); the administrator can make it optional in the console */
  requireMobile?: boolean;
  /** sign-in with an SMS code after the password: off, only administrators, or everybody (needs a mobile number in the user card and the SMS panel) */
  smsLogin?: 'off' | 'admins' | 'all';
  /** the company's default rules of the customer import (what is carried over and how) */
  importRules?: import('./lib/importRules').ImportRulesConfig;
  /** Sent files older than this many days are removed from the server (0 = keep). Files marked «keep» stay. */
  fileRetentionDays?: number;
  /** Who approves (and so stamps and signs) the official company's proformas; empty = anyone who may sign letters. */
  proformaApproverId?: string;
  /** The people who approve the official company's proformas one after the other (the order is the order of approval). */
  proformaApproverIds?: string[];
  /** after how many days a finished task goes to the archive by itself (default 7; 0 = never); a person's own number wins */
  taskArchiveDays?: number;
  /** The analog clock at the top of the page: on/off and which of the 100 designs (set by the administrator). */
  analogClock?: { enabled: boolean; design: number };
  /** Official identity of the main company (tax invoices). */
  companyNationalId?: string;
  companyRegistrationNumber?: string;
  companyPostalCode?: string;
  companyProvince?: string;
  companyCounty?: string;
  companyCity?: string;
  /** More companies / offices a proforma can be issued under (besides the main company). */
  proformaIssuers?: ProformaIssuer[];
  /** Money unit shown and typed everywhere (amounts are stored in Toman). */
  currencyUnit?: 'TOMAN' | 'RIAL';
  /** Proforma defaults. */
  proformaTerms?: string;
  proformaBankInfo?: string;
  proformaTaxPercent?: number;
  /** value-added tax is put on every new proforma by itself (default: yes); a person can still change the percent on the proforma */
  proformaVatByDefault?: boolean;
  proformaValidDays?: number;
  /** ONE approval flow for all invoices: the people who approve one after the other (the administrator issues without approval); without it nobody else issues */
  invoiceApprovalChain?: string[];
  /** the proforma can be switched off in the console (default: on); the data stays, only the making of new ones stops */
  proformaEnabled?: boolean;
  /** with Sepidar connected the number of every invoice is the one Sepidar gives it (default: yes) */
  invoiceNumberFromSepidar?: boolean;
  /** which invoices take Sepidar's number: both kinds (default) or only the official ones */
  invoiceSepidarKinds?: 'both' | 'official';
  /** The organisation's standard letter layout, set once by an admin in the letter editor. */
  letterTemplate?: OrgLetterTemplate;
  /** Per form (data-form-id): fields switched off, required fields and where Enter goes (set in the management console). */
  formConfig?: Record<string, import('./lib/formConfig').FormCfg>;
  /** Ready-made letter texts written by an admin; users pick one in the letter editor. */
  letterTextTemplates?: LetterTextTemplate[];
  /** Ready-made messages (text, link, file) the staff send to customers on the social networks. */
  customerMsgTemplates?: CustomerMsgTemplate[];
  companyLogoUrl?: string; // لوگو و آرم رسمی سازمان
  /** The floating logo bubble takes the colour of the theme (for the Hoormand logo). */
  companyLogoThemed?: boolean;
  systemTitle?: string; // نام و عنوان سامانه
  maxUploadSizeBytes: number;
  allowedFileTypes: string[];
  sessionTimeoutMinutes: number;
  enableExternalSharing: boolean;
  requireTransferPasswordByDefault: boolean;
  autoPurgeDays: number;
  defaultUserQuotaGB: number;
  ceoSignatureUrl?: string;
  ceoSignatureHeight?: number; // اندازهٔ پیش‌فرض امضای مدیرعامل روی نامه‌ها (پیکسل)
  companyStampUrl?: string;
  /** Real height of the stamp on paper, in centimetres (set in the admin console; the default size of the stamp on every letter). */
  /** Pictures behind the sign-in pages (data URLs, up to 6; one is picked at random each visit). Empty = the built-in pictures. */
  loginImages?: string[];
  /** how the sign-in pages look: «glass» (picture + frosted card, the default), «simple» (clean light page), «elegant» (soft cream page with a thin gold line), «dark» */
  loginDesign?: 'glass' | 'simple' | 'elegant' | 'dark';
  companyStampSizeCm?: number;
  /** Real width of the stamp in centimetres (for the true-size preview; letters are sized by the height). */
  companyStampWidthCm?: number;
  /** When true the stamp is always that size and cannot be resized on a letter. */
  companyStampSizeLocked?: boolean;
  ceoName?: string;
  ceoTitle?: string;
  themeId?: string;
  letterNumbering?: LetterNumberingSettings;
  /** the numbering of internal letters («مکاتبات داخلی»), defined in the console like the official letters' one */
  internalNumbering?: LetterNumberingSettings;
  /** ready-made paraphs offered when an internal letter is referred (empty / missing = the built-in list) */
  paraphTemplates?: string[];
  /** the letterhead of internal letters (null / missing = no letterhead) */
  internalLetterhead?: import('./lib/letterheads').LetterheadChoice | null;
  customFonts?: CustomFont[];
  defaultLetterFontId?: string;
  companyLogoWidth?: number;
  defaultFooterNote?: string;
  showFooterNote?: boolean;
}

export type AuditAction =
  | 'FILE_UPLOAD'
  | 'FILE_TRANSFER'
  | 'FILE_DOWNLOAD'
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'USER_DELETE'
  | 'QUOTA_CHANGE'
  | 'SETTINGS_UPDATE'
  | 'DEPT_CREATE'
  | 'DEPT_UPDATE'
  | 'DEPT_DELETE';

/** A ready-made letter text (subject + body) chosen in the letter editor. */
export interface LetterTextTemplate {
  id: string;
  title: string;
  subject: string;
  bodyHtml: string;
}

/** A company or office a proforma can be issued under. */
export interface ProformaIssuer {
  id: string;
  /** Name in the lists, e.g. «دفتر دوم». */
  label: string;
  /** OFFICIAL: a tax-style proforma with all identity codes; UNOFFICIAL: a plain proforma under another name. */
  kind: 'OFFICIAL' | 'UNOFFICIAL';
  name: string;
  subtitle?: string;
  address?: string;
  phone?: string;
  website?: string;
  economicCode?: string;
  nationalId?: string;
  registrationNumber?: string;
  postalCode?: string;
  province?: string;
  county?: string;
  city?: string;
  bankInfo?: string;
  taxPercent?: number;
  /** Put in front of the number of this company's proformas, e.g. «B-». */
  numberPrefix?: string;
  logoUrl?: string;
  stampUrl?: string;
  signatureUrl?: string;
  ceoName?: string;
  ceoTitle?: string;
  /** This company's proformas go to the CEO for approval (stamp and signature) before they can be sent. */
  approvalRequired?: boolean;
  /** The person who approves this company's proformas; empty = anyone who may sign letters. */
  approverId?: string;
  /** the people who approve this company's proformas one after the other */
  approverIds?: string[];
  /** شمارهٔ مجوز کسب‌وکار (for an individual with a business licence). */
  licenseNumber?: string;
}

// ---------- warranty («گارانتی») ----------

export type WarrantyStatus = 'ACTIVE' | 'VOID';
export type ClaimStatus = 'RECEIVED' | 'REVIEW' | 'APPROVED' | 'REJECTED' | 'RESOLVED' | 'CLOSED';
export type ClaimResolution = 'REPLACE' | 'REPAIR' | 'CREDIT' | 'OTHER';

/** One sold product with its warranty period. Never deleted, only made void. */
export interface Warranty {
  id: string;
  /** G-1405-0007, made by the server */
  warrantyNo: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  productName: string;
  productCode?: string;
  serial?: string;
  invoiceNumber?: string;
  /** Gregorian yyyy-mm-dd, shown in the Persian calendar */
  saleDate: string;
  startDate: string;
  endDate: string;
  months: number;
  /** 0 = no limit */
  maxKm?: number;
  notes?: string;
  status: WarrantyStatus;
  voidReason?: string;
  voidedAt?: string;
  voidedByName?: string;
  createdAt: string;
  createdById: string;
  createdByName: string;
}

export interface ClaimLogEntry {
  at: string;
  kind: 'create' | 'status' | 'note' | 'assign';
  byId: string;
  byName: string;
  from?: ClaimStatus;
  to?: ClaimStatus;
  note?: string;
  resolution?: ClaimResolution;
}

/** A customer's report that a warranted product failed, and what was done about it. */
export interface WarrantyClaim {
  id: string;
  /** C-1405-0003, made by the server */
  claimNo: string;
  warrantyId: string;
  warrantyNo: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  productName: string;
  productCode?: string;
  serial?: string;
  description: string;
  reportedAt: string;
  vehicle?: { model?: string; plate?: string; km?: number };
  /** IN = inside the warranty, EXPIRED = after its end date, KM = over the kilometre limit */
  coverage: 'IN' | 'EXPIRED' | 'KM';
  status: ClaimStatus;
  handlerId?: string;
  handlerName?: string;
  photos?: string[];
  resolution?: ClaimResolution;
  replacementSerial?: string;
  cost?: number;
  closedAt?: string;
  log: ClaimLogEntry[];
  createdAt: string;
  createdById: string;
  createdByName: string;
}

export interface WarrantySettings {
  defaultMonths: number;
  terms: string;
  signerName?: string;
  signerTitle?: string;
  stampImage?: string;
  signatureImage?: string;
}

// ---------- support plans («پشتیبانی») ----------
export type PlanColor = 'slate' | 'teal' | 'amber' | 'rose' | 'indigo' | 'emerald';

export interface SupportPlan {
  id: string;
  name: string;
  price: number;
  months: number;
  /** hours until the first answer, and until the problem is solved */
  responseHours: number;
  resolveHours: number;
  /** site visits included in the period (0 = none) */
  visits: number;
  features: string;
  color: PlanColor;
  active: boolean;
}

/** One customer on one plan for a period. Never deleted, only cancelled. */
export interface SupportSub {
  id: string;
  subNo: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  planId: string;
  planName: string;
  planColor: PlanColor;
  responseHours: number;
  resolveHours: number;
  visits: number;
  startDate: string;
  endDate: string;
  months: number;
  price: number;
  notes?: string;
  status: 'ACTIVE' | 'CANCELLED';
  cancelReason?: string;
  createdAt: string;
  createdById: string;
  createdByName: string;
}

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING' | 'RESOLVED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type TicketChannel = 'PHONE' | 'CHAT' | 'EMAIL' | 'VISIT' | 'OTHER' | 'PORTAL';

export interface TicketLogEntry {
  at: string;
  kind: 'create' | 'status' | 'note' | 'assign' | 'customer' | 'ai';
  /** a note the customer can read on the customer page */
  public?: boolean;
  byId: string;
  byName: string;
  from?: TicketStatus;
  to?: TicketStatus;
  note?: string;
}

export interface SupportTicket {
  id: string;
  ticketNo: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  subId?: string;
  subNo?: string;
  planName?: string;
  /** IN = covered by a running plan, EXPIRED = the chosen plan had ended, NONE = no plan */
  coverage: 'IN' | 'EXPIRED' | 'NONE';
  subject: string;
  description: string;
  priority: TicketPriority;
  channel: TicketChannel;
  status: TicketStatus;
  handlerId?: string;
  handlerName?: string;
  responseDue: string;
  resolveDue: string;
  firstResponseAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  resolution?: string;
  minutes?: number;
  visit?: boolean;
  createdAt: string;
  createdById: string;
  createdByName: string;
  log?: TicketLogEntry[];
}

export interface SupportSettings {
  portalEnabled: boolean;
  portalSmsLogin?: boolean;
  aiEnabled: boolean;
  aiModel: string;
  aiSttModel: string;
  /** text to voice: the model and the voice of the AI service, and whether it is on */
  aiTtsModel?: string;
  aiTtsVoice?: string;
  aiTtsEnabled?: boolean;
  /** why the AI service failed the last time (nothing when it works) */
  aiLastError?: { kind: string; message: string; at: string } | null;
  aiPrompt: string;
  /** the key itself never comes back from the server */
  aiKeySet: boolean;
  aiBaseUrl: string;
  /** other AI tools (service address, model; the key never comes back) and which tool answers each place */
  aiTools?: { id: string; name: string; baseUrl: string; model: string; keySet: boolean }[];
  aiRoutes?: Record<string, string>;
}

/** One person at a meeting: a colleague (userId set) or an outsider (name only). */
export interface MinutesAttendee {
  userId?: string;
  name: string;
  position?: string;
  status: 'PRESENT' | 'ABSENT' | 'EXCUSED';
}

/** A decision of a meeting, with who carries it out and by when. */
export interface MinutesDecision {
  text: string;
  owner?: string;
  ownerUserId?: string;
  /** YYYY-MM-DD */
  due?: string;
  /** HH:MM: when the reminder of the responsible person pops up on the deadline day (09:00 when empty) */
  dueTime?: string;
}

/** Meeting minutes («صورتجلسه»). */
export interface Minutes {
  id: string;
  number: string;
  title: string;
  /** the sort of meeting: board, staff, committee … (free text) */
  kind?: string;
  /** YYYY-MM-DD */
  date: string;
  startTime?: string;
  endTime?: string;
  place?: string;
  chair?: string;
  secretary?: string;
  attendees: MinutesAttendee[];
  agenda: string[];
  discussion?: string;
  decisions: MinutesDecision[];
  /** the scanned, hand-signed copies attached after the sheet was printed and signed */
  scans?: { id: string; name: string; mime: string; size: number; at: string; by: string; byId?: string }[];
  /** YYYY-MM-DD and HH:MM of the next meeting */
  nextDate?: string;
  nextTime?: string;
  nextPlace?: string;
  copies?: string;
  /** the sort of minutes (see MinutesConfig.types); empty = the general one */
  typeId?: string;
  /** the two sides of a handover (e.g. who delivers and who receives) */
  parties?: { first: MinutesParty; second: MinutesParty };
  /** the goods handed over (minutes of a delivery) */
  goods?: MinutesGoodsLine[];
  /** the values of the extra fields of the type (invoice number, order number …), by field id */
  fields?: Record<string, string>;
  /** the conditions / remarks written under the goods */
  conditions?: string;
  /** the customer and the opportunity the minutes were made from (delivery after a proforma) */
  customerId?: string;
  dealId?: string;
  /** the proforma these goods come from */
  proformaNumber?: string;
  /** FINAL = finalised: it is in the archive, locked, and cannot be deleted */
  status: 'DRAFT' | 'FINAL';
  authorId?: string;
  /** who made it (set by the server from the person who first saved it) */
  authorName?: string;
  finalizedAt?: string;
  finalizedById?: string;
  finalizedByName?: string;
  /** a correction of a finalised sheet: the number of the sheet it corrects */
  correctsNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MinutesParty {
  name: string;
  position?: string;
  phone?: string;
}

export interface MinutesGoodsLine {
  title: string;
  code?: string;
  qty: number;
  unit?: string;
  note?: string;
  /** months of warranty the product carries (from the warehouse); 0 or missing = none */
  warrantyMonths?: number;
  /** serial / batch number written for the warranty certificate */
  serial?: string;
}

/** How the number of a minutes sheet is made: tokens {PREFIX} {TYPE} {YYYY} {YY} and {NNN} (as many N as digits). */
export interface MinutesNumbering {
  pattern: string;
  prefix: string;
  start: number;
  /** each sort of minutes counts on its own */
  perType: boolean;
}

/** How the printed sheet of the minutes looks (set in the admin console). */
export interface MinutesDesign {
  presetId: string;
  primary: string;
  accent: string;
  headFill: string;
  text: string;
  headerStyle: 'classic' | 'boxed' | 'band' | 'plain';
  logoPosition: 'right' | 'left' | 'center';
  /** height of the logo in mm */
  logoSize: number;
  showLogo: boolean;
  showOrgName: boolean;
  showSubtitle: boolean;
  showNumberBox: boolean;
  fontSize: number;
  tableStyle: 'lined' | 'striped' | 'bordered';
  radius: number;
  pageBorder: boolean;
  showStatusColumn: boolean;
  showSignColumn: boolean;
  /** height of each signature box in mm */
  signHeight: number;
  footerText: string;
  showFooterContact: boolean;
}

/** One sort of minutes (general meeting, delivery of goods …): which parts it has and what it says. */
export interface MinutesType {
  id: string;
  title: string;
  /** the big title printed on the sheet */
  printTitle: string;
  /** used for {PREFIX}/{TYPE} in the number */
  prefix: string;
  /** the opening sentence; {{title}} {{date}} {{time}} {{place}} {{count}} are filled in */
  intro: string;
  closing: string;
  sections: {
    attendees: boolean;
    agenda: boolean;
    discussion: boolean;
    decisions: boolean;
    nextMeeting: boolean;
    copies: boolean;
    parties: boolean;
    goods: boolean;
  };
  partyLabels: [string, string];
  goodsColumns: { code: boolean; unit: boolean; note: boolean };
  goodsNoteLabel: string;
  conditionsLabel: string;
  /** extra fields to fill in for this sort (invoice number, order number …) */
  fields: { id: string; label: string; kind: 'text' | 'date' }[];
  defaultAgenda: string[];
  defaultConditions: string;
  /** the labels of the boxes at the foot where people sign */
  signs: string[];
  builtin?: boolean;
  active: boolean;
}

export interface MinutesConfig {
  numbering: MinutesNumbering;
  design: MinutesDesign;
  types: MinutesType[];
}

/** Extra layout settings kept with a letter (absent on older letters: they keep their old look). */
export interface LetterFx {
  /** px between the lines of the number / date / attachment block */
  metaRowGap?: number;
  /** the name and title of the signer under the signature and the stamp (instead of above them) */
  signerBelow?: boolean;
  /** the date line above the number line (the two swap places) */
  dateFirst?: boolean;
}


/** A marketing campaign («بازاریابی ← کمپین‌ها»), with the fields the well-known CRMs keep for one. Money is in Toman. */
export interface Campaign {
  id: string;
  name: string;
  type: string;
  status: 'PLANNING' | 'ACTIVE' | 'INACTIVE' | 'COMPLETE' | 'CANCELLED';
  /** 'CAMPAIGN' (default) or 'SURVEY' */
  kind?: 'CAMPAIGN' | 'SURVEY' | 'MESSAGE';
  ownerName?: string;
  startDate?: string;
  endDate?: string;
  /** expected closing day (required), the product, the expected cost and what was expected / really received */
  expectedClose?: string;
  product?: string;
  expectedCost?: number;
  expectedReceived?: number;
  actualReceived?: number;
  expectedRoi?: number;
  /** surveys: the questions, how many answered and the average satisfaction (1-5) */
  questions?: SurveyQuestion[];
  /** message campaigns: which module it works on, when and how often it sends, who gets it (conditions) and what is sent (tasks) */
  module?: 'CUSTOMERS' | 'LEADS';
  skipHolidays?: boolean;
  perDay?: number;
  frequency?: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  startHour?: string;
  conditions?: { status?: string; source?: string; city?: string; tag?: string };
  tasks?: { id: string; channel: 'SMS' | 'MESSENGER'; text: string }[];
  welcomeText?: string;
  thanksText?: string;
  collectParticipant?: boolean;
  responses?: number;
  satisfaction?: number;
  budget?: number;
  actualCost?: number;
  expectedRevenue?: number;
  actualRevenue?: number;
  expectedSales?: number;
  actualSales?: number;
  targetSize?: number;
  sent?: number;
  expectedResponse?: string;
  audience?: string;
  sponsor?: string;
  goal?: string;
  customerIds?: string[];
  /** a discount for the campaign's customers: applied by itself to their proformas and invoices between the start and end (day + time) */
  discountOn?: boolean;
  discountPercent?: number;
  discountFrom?: string;
  discountFromTime?: string;
  discountTo?: string;
  discountToTime?: string;
  /** the campaign discount is given on the service lines only (goods are not discounted) */
  discountServicesOnly?: boolean;
  /** the subscribers of the campaign, each with a discount window of their own (set from the package they bought). A customer who is listed here gets the discount only inside his own window, even while the campaign itself is running. */
  discountMembers?: CampaignDiscountMember[];
  /** show this campaign on proformas and invoices: the person who issues one can put the customer into it there */
  showOnInvoice?: boolean;
  /** the packages the campaign designer wrote (name, months, percent): the choices when a subscriber is added or an invoice is issued; none = the standard 1 / 3 / 6 / 12 months */
  discountPackages?: CampaignPackage[];
  createdById?: string;
  createdByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** The campaign a proforma / invoice was issued under: what was given as discount (Toman) and at what percent. */
export interface DealCampaign {
  id: string;
  name: string;
  percent: number;
  /** the discount this document gave in Toman (the percent part, or the service lines' discounts) */
  amount: number;
}

/** A package of a discount campaign: how long (months; 0 = until the campaign's end) and how much. */
export interface CampaignPackage {
  id: string;
  name: string;
  months: number;
  percent: number;
}

/** One subscriber of a discount campaign: his own percent and his own window (day + time), independent of the campaign's year. */
export interface CampaignDiscountMember {
  customerId: string;
  name: string;
  percent: number;
  /** the length of the package in months (only a note; the window is `from` .. `to`) */
  months?: number;
  from: string;
  fromTime?: string;
  to: string;
  toTime?: string;
}

/** One question of a survey: free text, a scale (number), several answers allowed, or one answer. */
export interface SurveyQuestion {
  id: string;
  type: 'TEXT' | 'SCALE' | 'MULTI' | 'SINGLE';
  text: string;
  options?: string[];
}

/** A contract of the company (see ContractsView and the server's contracts.go). */
export interface ContractSigner { role: string; name: string; position?: string; details?: string }
export interface ContractFlow { steps: { title: string; personId: string; personName: string; status: 'pending' | 'approved' | 'returned'; at?: string; note?: string; replaced?: string }[]; current: number; blocked?: { since: string; personId: string; personName: string; stepTitle?: string } }
export interface ContractTemplate { id: string; title: string; kind: string; body: string; byAi?: boolean; authorId?: string; authorName?: string; createdAt?: string }
export interface ContractsConfig { pattern?: string; prefix?: string; start?: number; flow?: { title: string; personId: string }[] }
export type ContractStatus = 'DRAFT' | 'REVIEW' | 'SUBMITTED' | 'REGISTERED' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
/** the payment schedule of a contract: each payment becomes a reminder of kind «payment» when the contract is registered */
export interface ContractPayment { mode: '' | 'CASH' | 'INSTALLMENT'; note?: string; time?: string; items: { id: string; title: string; amount: number; date: string; time?: string; paid?: boolean; paidAt?: string }[] }
export interface Contract {
  id: string;
  /** a termination (فسخ) that waits for its two different confirmations */
  terminationRequest?: { byId: string; byName: string; at: string; reason: string; approvals: { byId: string; byName: string; at: string }[] };
  /** the pictures / PDF of the hand-signed paper copy (kept by the server; the contract's text stays locked) */
  scans?: { id: string; name: string; mime: string; size: number; at: string; by: string; byId?: string }[];
  title: string;
  /** the sort of contract (id of CONTRACT_KINDS) */
  kind: string;
  partyName: string;
  partyContact?: string;
  /** the people who sign: their names and particulars are printed in the signature boxes */
  signers?: ContractSigner[];
  customerId?: string;
  subject?: string;
  amount?: number;
  startDate?: string;
  endDate?: string;
  ownerId?: string;
  ownerName?: string;
  body: string;
  notes?: string;
  status: ContractStatus;
  /** the number in the secretariat's register, «ق-1405-0001»: given by the secretariat, never by the writer */
  number?: string;
  registeredAt?: string;
  registeredByName?: string;
  statusNote?: string;
  statusAt?: string;
  authorId?: string;
  authorName?: string;
  createdAt?: string;
  history?: { at: string; by: string; byId?: string; action: string; note?: string }[];
  /** the circulation: who must approve, in turn */
  flow?: ContractFlow;
  /** what the last circulation decided (when it was returned) */
  flowLast?: ContractFlow;
  payment?: ContractPayment;
  /** comments are kept for good: they are never changed or removed */
  comments?: { id: string; at: string; by: string; byId: string; text: string; quote?: string }[];
}

/** Staff exams («آزمون پرسنل»): see server/internal/api/exams.go. Only the manager gets the right answers, the answers and the scores. */
export interface ExamQuestion {
  id: string;
  text: string;
  type: 'SINGLE' | 'MULTI' | 'TEXT' | 'SCALE';
  options?: { text: string; correct?: boolean }[];
  points?: number;
  /** who gets it: everybody, women only or men only (the gender is set on the user card) */
  audience?: 'ALL' | 'F' | 'M';
  category?: string;
  /** may be left unanswered */
  optional?: boolean;
  /** a private matter: the person is told that only the manager sees the answer */
  sensitive?: boolean;
}
export interface ExamGrade { min: number; code: string; label: string }
export interface Exam {
  id: string;
  title: string;
  intro?: string;
  /** how many questions each person gets (0 = all of them) */
  count: number;
  /** the questions it draws from (empty = the whole bank) */
  pool: string[];
  /** who takes it (empty = every employee) */
  targetIds: string[];
  status: 'OPEN' | 'CLOSED';
  grades: ExamGrade[];
  createdAt?: string;
  createdByName?: string;
  submittedCount?: number;
  startedCount?: number;
}
export interface ExamAttempt {
  examId: string;
  userId: string;
  userName: string;
  gender?: string;
  questions: ExamQuestion[];
  answers?: Record<string, unknown>;
  manual?: Record<string, number>;
  submitted?: boolean;
  submittedAt?: string;
  earned?: number;
  max?: number;
  pending?: number;
  percent?: number;
  grade?: string;
  gradeLabel?: string;
  managerNote?: string;
}

// ---- recruitment (استخدام) ----
export interface RecruitJob {
  id: string;
  key?: string;
  status: 'OPEN' | 'CLOSED';
  createdAt?: string;
  title: string;
  department?: string;
  location?: string;
  type?: string;
  openings?: number;
  salaryNote?: string;
  description?: string;
  requirements?: string;
  benefits?: string;
  exam: { on: boolean; count: number; minutes: number; intro?: string; pool: string[]; grades: ExamGrade[] };
}
export interface RecruitExam {
  state?: string;
  percent?: number;
  grade?: string;
  gradeLabel?: string;
  pending?: number;
  earned?: number;
  max?: number;
  submittedAt?: string;
  late?: boolean;
  questions?: ExamQuestion[];
  answers?: Record<string, unknown>;
  manual?: Record<string, number>;
}
export interface RecruitCandidate {
  id: string;
  jobId: string;
  jobTitle: string;
  form: Record<string, string>;
  status: string;
  createdAt: string;
  resume?: { name: string; mime: string; size: number };
  exam?: RecruitExam;
  rating?: number;
  interview?: { at?: string; place?: string; note?: string };
  notes?: { at: string; by: string; text: string }[];
  history?: { at: string; by: string; action: string; note?: string }[];
}
