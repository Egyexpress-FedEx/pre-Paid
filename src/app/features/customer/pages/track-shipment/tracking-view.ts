import type { ShipmentScan, TrackingRecord } from '../../interface/shipment-tracking';

type TrackingTone =
  'neutral' | 'transit' | 'delivery' | 'success' | 'hold' | 'exception' | 'returned';

const statusByCode: Readonly<Record<string, readonly [string, TrackingTone]>> = {
  '03': ['Address or contact issue', 'exception'],
  '07': ['Delivery refused', 'exception'],
  '08': ['Recipient unavailable', 'hold'],
  '10': ['Shipment damage reported', 'exception'],
  '17': ['Delivery rescheduled', 'hold'],
  '29': ['Shipment rerouted', 'transit'],
  '31': ['Delivery exception', 'hold'],
  '33': ['Shipment misrouted', 'exception'],
  '43': ['Shipment missing', 'exception'],
  '44': ['Held at facility', 'hold'],
  '77': ['Unable to locate shipment', 'exception'],
  '99': ['Capacity delay', 'hold'],
  AF: ['Arrived at facility', 'transit'],
  AH: ['Arrived at hub', 'transit'],
  BBC: ['Business closed for holiday', 'hold'],
  BCB: ['Callback requested', 'hold'],
  BCL: ['Pickup location changed', 'hold'],
  BCO: ['Closed on arrival', 'hold'],
  BCR: ['Cheque not ready', 'hold'],
  BCT: ['Contact number needed', 'hold'],
  BDB: ['Duplicate booking', 'neutral'],
  BDE: ['Department details needed', 'hold'],
  BID: ['Documentation incomplete', 'hold'],
  BNA: ['No answer or phone switched off', 'hold'],
  BNN: ['Contact name needed', 'hold'],
  BNO: ['Original invoice needed', 'hold'],
  BNR: ['Original receipt needed', 'hold'],
  BPA: ['Contact person unavailable', 'hold'],
  BPN: ['Shipment not ready for pickup', 'hold'],
  BSA: ['Shipment already collected', 'success'],
  BSS: ['Shipment not found at pickup', 'exception'],
  BVP: ['Van pickup', 'transit'],
  BWA: ['Incorrect pickup address', 'exception'],
  BWN: ['Incorrect contact number', 'exception'],
  DF: ['Departed facility', 'transit'],
  DS: ['Shipment destroyed', 'exception'],
  HC: ['Awaiting collection', 'hold'],
  HO: ['Shipment on hold', 'hold'],
  IC: ['Customs clearance in progress', 'transit'],
  ID: ['Customs clearance delayed', 'hold'],
  IM: ['Import collection', 'transit'],
  INF: ['Shipment information received', 'neutral'],
  IT: ['In transit', 'transit'],
  LC: ['Location information received', 'neutral'],
  ODA: ['Extended service area', 'hold'],
  OFD: ['Out for delivery', 'delivery'],
  PDR: ['Shipment returned', 'returned'],
  PE: ['Pickup exception', 'exception'],
  POD: ['Delivered', 'success'],
  PUP: ['Pickup completed', 'success'],
  RT: ['Returning to sender', 'returned'],
  SD: ['Delivery scheduled', 'delivery'],
  SR: ['Shipment released', 'transit'],
};

const iconByTone: Readonly<Record<TrackingTone, string>> = {
  neutral: 'fa-circle-info',
  transit: 'fa-truck',
  delivery: 'fa-truck',
  success: 'fa-circle-check',
  hold: 'fa-clock-rotate-left',
  exception: 'fa-circle-exclamation',
  returned: 'fa-reply',
};

const scanDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

interface TrackingStatus {
  code: string;
  label: string;
  tone: TrackingTone;
  icon: string;
}

interface TrackingEvent extends TrackingStatus {
  dateTime: string;
  dateLabel: string;
  timeLabel: string;
  location: string;
  remark: string;
  deliveredTo: string;
  recipientId: string;
}

interface ShipmentParty {
  name: string;
  details: string[];
}

export interface TrackedShipment {
  awb: string;
  origin: string;
  destination: string;
  sender: ShipmentParty;
  recipient: ShipmentParty & { mobiles: string[] };
  currentStatus: TrackingStatus;
  latestEvent?: TrackingEvent;
  facts: { label: string; value: string }[];
  events: TrackingEvent[];
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function normalize(value: unknown): string {
  return text(value).toUpperCase();
}

function statusOf(value: unknown): TrackingStatus {
  const valueText = splitIdentity(value).label;
  const code = /^\d$/.test(valueText) ? valueText.padStart(2, '0') : valueText.toUpperCase();
  const definition = Object.hasOwn(statusByCode, code) ? statusByCode[code] : undefined;
  const byLabel =
    definition ?? Object.values(statusByCode).find(([label]) => normalize(label) === code);
  const [label, tone] =
    byLabel ??
    ([
      /[a-z]{4}/i.test(valueText)
        ? valueText
        : valueText
          ? 'Tracking update'
          : 'Awaiting first update',
      'neutral',
    ] as const);
  return {
    code: /^(?:\d{2}|[A-Z]{2,3})$/.test(code) ? code : '',
    label,
    tone,
    icon: iconByTone[tone],
  };
}

function scanDate(value: unknown): string {
  const date = text(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
  const iso = local
    ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`
    : date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const parsed = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : '';
}

function scanTime(value: unknown): string {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(text(value));
  if (!match) return '';
  const suffix = match[4]?.toUpperCase();
  const hour = Number(match[1]);
  const seconds = match[3] ?? '00';
  if (Number(match[2]) > 59 || Number(seconds) > 59 || (suffix ? hour < 1 || hour > 12 : hour > 23))
    return '';
  const hour24 = suffix ? (hour % 12) + (suffix === 'PM' ? 12 : 0) : hour;
  return `${String(hour24).padStart(2, '0')}:${match[2]}:${seconds}`;
}

function splitIdentity(value: unknown): { label: string; id: string } {
  let id = '';
  const label = text(value)
    .replace(
      /(?:^|[\s,;])(?:(?:national\s+)?id(?:\s*(?:no\.?|number))?|الرقم\s+القومي|رقم\s+البطاقة)\s*[:#]?\s*(\p{Nd}(?:[ -]*\p{Nd}){4,})/giu,
      (_match, number: string) => {
        id ||= number;
        return '';
      },
    )
    .trim();
  return { label, id };
}

function formatScan(scan: ShipmentScan): TrackingEvent {
  const status = statusOf(text(scan.Status) || 'Tracking update');
  const date = scanDate(scan.Transdate);
  const time = scanTime(scan.TransTime);
  const recipient = splitIdentity(scan.DeliveredTo);
  const remarks = splitIdentity(scan.Remarks);
  const deliveredTo = recipient.label.replace(/^delivered\s+to\s*:?\s*/i, '');
  const recipientId = recipient.id || (status.label === 'Delivered' || deliveredTo ? remarks.id : '');
  const remark = remarks.label;
  const repeated =
    normalize(remark) === normalize(status.label) ||
    (deliveredTo &&
      normalize(remark.replace(/^delivered\s+to\s*:?\s*/i, '')) === normalize(deliveredTo));
  return {
    ...status,
    dateTime: date && time ? `${date}T${time}` : date,
    dateLabel: date ? scanDateFormat.format(new Date(date + 'T00:00:00Z')) : text(scan.Transdate),
    timeLabel: time ? time.slice(0, 5) : text(scan.TransTime),
    location: text(scan.Location),
    deliveredTo,
    recipientId,
    remark: repeated ? '' : remark,
  };
}

function detailParts(details: unknown): string[] {
  return text(details)
    .split(/[,،\r\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function party(name: unknown, parts: string[]): ShipmentParty {
  const displayName = text(name) || parts[0] || '';
  const seen = new Set([normalize(displayName).replace(/\s+/g, ' ')]);
  const address = parts.filter((part) => {
    const key = normalize(part).replace(/\s+/g, ' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { name: displayName, details: address };
}

function recipientParty(name: unknown, details: unknown): TrackedShipment['recipient'] {
  const mobiles = new Set<string>();
  const address = detailParts(details).filter((part) => {
    const compact = part.replace(/[\s().-]/g, '');
    // The API can concatenate two copies of the same mobile in one address field.
    const match = /^(?:(?:\+|00)?20|0)?(1\d{9})(?:(?:(?:\+|00)?20|0)?\1)?$/.exec(compact);
    if (!match) return true;
    mobiles.add(`+20${match[1]}`);
    return false;
  });
  return { ...party(name, address), mobiles: [...mobiles] };
}

export function trackedShipments(records: TrackingRecord[]): TrackedShipment[] {
  return records.flatMap((record) => {
    const info = record?.ShipmentInformation;
    const awb = text(info?.AWBNo);
    if (!info || !awb) return [];

    const events = (Array.isArray(record.trackList) ? record.trackList : [])
      .filter((scan) => !!scan && typeof scan === 'object')
      .map(formatScan)
      .sort((first, second) => second.dateTime.localeCompare(first.dateTime));
    const [latestEvent] = events;
    const actualWeight = Number(info.ActWeight) > 0 ? text(info.ActWeight) : '';
    const facts = [
      { label: 'Shipper reference', value: text(info.ShipperRef) },
      { label: 'Pieces', value: text(info.Pcs) },
      { label: 'Weight (kg)', value: text(info.Weight) },
      { label: 'Actual weight (kg)', value: actualWeight },
      { label: 'Service', value: text(info.ServiceType) },
      { label: 'Product', value: text(info.ProductType) },
      { label: 'Cash amount', value: text(info.CustomerCash) },
      {
        label: 'Special instructions',
        value: text(info.SpecialInstruct) === '0' ? '' : text(info.SpecialInstruct),
      },
    ].filter(({ value }) => value !== '');
    return [
      {
        awb,
        origin: text(info.Origin),
        destination: text(info.Destination),
        sender: party(info.Sender, detailParts(info.ShipperDetails)),
        recipient: recipientParty(info.Receiver, info.ConsigneeDetails),
        currentStatus: latestEvent ?? statusOf(info.LastStatus),
        latestEvent,
        facts,
        events,
      },
    ];
  });
}
