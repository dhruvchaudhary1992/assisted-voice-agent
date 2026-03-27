/**
 * In-memory appointment store. Resets on server restart (demo only).
 */

const bookings = [];
let counter = 1000;

// Mock available time slots per day
const AVAILABLE_SLOTS = ['9:00 AM', '10:00 AM', '11:00 AM', '1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM'];

function addBooking({ name, phone, preferred_date, preferred_time, service_type }) {
  const confirmationNumber = `AS-${++counter}`;
  const booking = {
    confirmationNumber,
    name,
    phone,
    preferred_date,
    preferred_time,
    service_type: service_type || 'Assisted Basic',
    createdAt: new Date().toISOString(),
  };
  bookings.push(booking);
  console.log('[BookingStore] New booking:', booking);
  return confirmationNumber;
}

function getBookings() {
  return bookings;
}

function checkAvailableSlots(date) {
  // For demo purposes, return all slots minus any already booked on that date
  const bookedTimes = bookings
    .filter((b) => b.preferred_date === date)
    .map((b) => b.preferred_time);

  return AVAILABLE_SLOTS.filter((slot) => !bookedTimes.includes(slot));
}

module.exports = { addBooking, getBookings, checkAvailableSlots };
