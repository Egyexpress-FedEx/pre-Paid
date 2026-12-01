import type { PickupBooking } from '../../interface/pickup-list';
import type { PickupOption } from '../../service/customer-pickup.service';

const bookingOrder = new Intl.Collator('en', { numeric: true });

export interface PickupRow {
  number: string;
  created: string;
  date: string;
  time: string;
  name: string;
  address: string;
  city: string;
  cityCode: string;
  status: string;
  service: string;
  receiverNames: string[];
}

export function bookingDate(value: string | undefined): string {
  if (!value) return '';
  const date = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.slice(0, 10);
  const match =
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(\d{4})(?=\s|$)/i.exec(
      date,
    );
  if (!match) return '';
  const month =
    ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
      match[1].toLowerCase(),
    ) + 1;
  return `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}
function displayTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(value || '');
  if (!match) return value || '—';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}
export function pickupRows(
  bookings: PickupBooking[],
  cities: PickupOption[],
  services: PickupOption[],
): PickupRow[] {
  const cityNames = new Map(cities.map((city) => [city.cl_CodeID, city.cl_CodeName]));
  const serviceNames = new Map(services.map((service) => [service.cl_CodeID, service.cl_CodeName]));
  return bookings
    .map((booking) => {
      const created = bookingDate(booking.ShipBookingDate);
      return {
        booking,
        created,
        order: created + 'T' + (booking.BookingTime || '').padStart(5, '0'),
      };
    })
    .sort(
      (a, b) =>
        b.order.localeCompare(a.order) ||
        bookingOrder.compare(b.booking.BookingRefNo, a.booking.BookingRefNo),
    )
    .map(({ booking, created }) => ({
      number: booking.BookingRefNo,
      created,
      date: bookingDate(booking.PickupDate),
      time: displayTime(booking.PickupReadyTime) + ' – ' + displayTime(booking.PickupBeforeTime),
      name: booking.SendersName || booking.CustName || '—',
      address: booking.SendersAddress1 || '',
      city: cityNames.get(booking.Origin) || booking.Origin,
      cityCode: booking.Origin,
      status: booking.Status || '—',
      service: serviceNames.get(booking.ServiceType) || booking.ServiceType || '—',
      receiverNames: [booking.ReceiversName || '', booking.ReceiversContactPerson || ''].map(
        (value) => value.toLowerCase(),
      ),
    }));
}
