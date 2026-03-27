/**
 * Sends WhatsApp booking confirmation via Twilio
 * Creates a real Google Calendar event on the Assisted Service team calendar
 */

const twilio = require('twilio');
const { google } = require('googleapis');

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

/**
 * Parses a date string like "March 25 2026" and time like "2:00 PM"
 * into a Date object (IST). Falls back to null if parsing fails.
 */
function parseDateTime(dateStr, timeStr) {
  try {
    // Parse in IST — Google Calendar API wants ISO 8601 with timezone
    const dt = new Date(`${dateStr} ${timeStr}`);
    return isNaN(dt.getTime()) ? null : dt;
  } catch {
    return null;
  }
}

/**
 * Formats a Date to Google Calendar format: YYYYMMDDTHHMMSS
 */
function toGCalFormat(date) {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

/**
 * Builds a Google Calendar "Add Event" URL (for the caller to add to their own calendar)
 */
function buildCalendarLink({ name, preferred_date, preferred_time, confirmationNumber }) {
  const start = parseDateTime(preferred_date, preferred_time);
  if (!start) return null;

  const end = new Date(start.getTime() + 60 * 60 * 1000); // 1-hour slot
  const startStr = toGCalFormat(start);
  const endStr = toGCalFormat(end);

  const title = encodeURIComponent('Assisted Service Consultation');
  const details = encodeURIComponent(
    `Booking Ref: ${confirmationNumber}\nRelationship Manager will call you at your registered number.\nAssisted Service from Matrimony.com group.`
  );
  const location = encodeURIComponent('Phone Consultation');

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startStr}/${endStr}&details=${details}&location=${location}`;
}

/**
 * Creates a real Google Calendar event on the Assisted Service team calendar.
 * Requires GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
 * and GOOGLE_CALENDAR_ID in .env.
 * Skips gracefully if credentials are not configured.
 */
async function createGoogleCalendarEvent({ name, phone, preferred_date, preferred_time, service_type, confirmationNumber }) {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  const calendarId = process.env.GOOGLE_CALENDAR_ID;

  if (!email || !rawKey || !calendarId) {
    console.log('[GCal] Credentials not configured — skipping calendar event creation');
    return null;
  }

  const privateKey = rawKey.replace(/\\n/g, '\n');

  const auth = new google.auth.JWT({
    email,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/calendar'],
  });

  const calendar = google.calendar({ version: 'v3', auth });

  const start = parseDateTime(preferred_date, preferred_time);
  if (!start) {
    console.warn('[GCal] Could not parse date/time — skipping calendar event');
    return null;
  }
  const end = new Date(start.getTime() + 60 * 60 * 1000);

  const event = {
    summary: `Assisted Consultation — ${name} (${confirmationNumber})`,
    description: [
      `Booking Reference: ${confirmationNumber}`,
      `Caller Name: ${name}`,
      `Phone: ${phone}`,
      `Plan: ${service_type}`,
      ``,
      `Relationship Manager to call the client at the above number.`,
      `Assisted Service from Matrimony.com group.`,
    ].join('\n'),
    location: 'Phone Consultation',
    start: { dateTime: start.toISOString(), timeZone: 'Asia/Kolkata' },
    end: { dateTime: end.toISOString(), timeZone: 'Asia/Kolkata' },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'email', minutes: 60 },
        { method: 'popup', minutes: 15 },
      ],
    },
  };

  const response = await calendar.events.insert({ calendarId, resource: event });
  console.log(`[GCal] Event created: ${response.data.htmlLink}`);
  return response.data.htmlLink;
}

/**
 * Normalises a phone number to E.164 with India country code if needed.
 * Accepts formats: 9876543210, 09876543210, +919876543210
 */
function normalisePhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

/**
 * Sends a WhatsApp confirmation message and creates a Google Calendar event.
 */
async function sendWhatsAppConfirmation({ name, phone, preferred_date, preferred_time, service_type, confirmationNumber }) {
  // Create Google Calendar event (non-blocking from caller's perspective — runs in parallel)
  const calendarEventPromise = createGoogleCalendarEvent({
    name, phone, preferred_date, preferred_time, service_type, confirmationNumber,
  }).catch(err => {
    console.error('[GCal] Failed to create calendar event:', err.message);
    return null;
  });

  const to = `whatsapp:${normalisePhone(phone)}`;
  const from = process.env.TWILIO_WHATSAPP_FROM;

  const calendarLink = buildCalendarLink({ name, preferred_date, preferred_time, confirmationNumber });

  const body = [
    `Hello ${name}! 🙏`,
    ``,
    `Your *Assisted Service* consultation has been confirmed.`,
    ``,
    `📋 *Booking Details*`,
    `• Reference: *${confirmationNumber}*`,
    `• Date: ${preferred_date}`,
    `• Time: ${preferred_time}`,
    `• Plan: ${service_type}`,
    ``,
    `A dedicated Relationship Manager will call you at this number on the scheduled date.`,
    ``,
    calendarLink ? `📅 Add to your Google Calendar: ${calendarLink}` : '',
    ``,
    `_Assisted Service from Matrimony.com group — India's No. 1 matrimony platform_`,
  ].filter(line => line !== null && line !== '').join('\n');

  const [msg] = await Promise.all([
    client.messages.create({ from, to, body }),
    calendarEventPromise,
  ]);

  console.log(`[WhatsApp] Confirmation sent to ${to} — SID: ${msg.sid}`);
  return msg.sid;
}

module.exports = { sendWhatsAppConfirmation };
