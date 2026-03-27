require('dotenv').config();
// Allow Node.js fetch to work through corporate SSL proxy
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}
const express = require('express');
const path = require('path');
const { handleChatCompletions } = require('./src/customLlmBridge');
const { addBooking, getBookings, checkAvailableSlots } = require('./src/bookingStore');
const { sendWhatsAppConfirmation } = require('./src/notifications');
const { analyzeTranscripts } = require('./src/callAnalyzer');
const { streamAnalysis, fetchLatestTranscript } = require('./src/qaAnalyzer');

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ElevenLabs Custom LLM endpoint — mimics OpenAI Chat Completions API
app.post('/chat/completions', handleChatCompletions);

// Debug route to inspect in-memory bookings
app.get('/bookings', (req, res) => {
  res.json(getBookings());
});

// ElevenLabs Conversational AI webhook — book a consultation
app.post('/elevenlabs/book-consultation', (req, res) => {
  try {
    const { name, phone, preferred_date, preferred_time, service_type } = req.body;
    if (!name || !phone || !preferred_date || !preferred_time || !service_type) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const confirmationNumber = addBooking({ name, phone, preferred_date, preferred_time, service_type });
    console.log(`[ElevenLabs] Booking created: ${confirmationNumber} for ${name}`);

    // Send WhatsApp confirmation + calendar link (non-blocking)
    sendWhatsAppConfirmation({ name, phone, preferred_date, preferred_time, service_type, confirmationNumber })
      .catch(err => console.error('[WhatsApp] Failed to send confirmation:', err.message));

    res.json({
      success: true,
      confirmation_number: confirmationNumber,
      message: `Consultation confirmed! Reference: ${confirmationNumber}. A Relationship Manager will call at ${phone} on ${preferred_date} at ${preferred_time}. A WhatsApp confirmation has been sent.`,
    });
  } catch (err) {
    console.error('[ElevenLabs] Book consultation error:', err.message);
    res.status(500).json({ error: 'Failed to create booking' });
  }
});

// ElevenLabs Conversational AI webhook — check available slots
app.post('/elevenlabs/available-slots', (req, res) => {
  try {
    const { date } = req.body;
    if (!date) return res.status(400).json({ error: 'Missing date' });
    const slots = checkAvailableSlots(date);
    console.log(`[ElevenLabs] Available slots for ${date}:`, slots);
    res.json({
      date,
      available_slots: slots,
      message: slots.length > 0
        ? `Available times on ${date}: ${slots.join(', ')}.`
        : `No slots available on ${date}. Please try another date.`,
    });
  } catch (err) {
    console.error('[ElevenLabs] Available slots error:', err.message);
    res.status(500).json({ error: 'Failed to check slots' });
  }
});

// Call analysis dashboard (HTML served from public/analyze.html via static)
// API endpoint that the dashboard fetches
app.get('/api/analyze', async (req, res) => {
  try {
    const result = await analyzeTranscripts();
    res.json(result);
  } catch (err) {
    console.error('[Analyzer] Error:', err.message);
    res.status(500).json({ error: true, message: err.message });
  }
});

// Signed URL for ElevenLabs web calling (browser → agent directly)
app.get('/api/signed-url', async (req, res) => {
  try {
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${process.env.ELEVENLABS_AGENT_ID}`,
      { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY } }
    );
    const data = await resp.json();
    if (!data.signed_url) return res.status(500).json({ error: 'Failed to get signed URL' });
    res.json({ signedUrl: data.signed_url });
  } catch (err) {
    console.error('[SignedURL] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── QA Testing Agent (admin-only) ───────────────────────────────────────────

function requireAdminKey(req, res) {
  const key = req.headers['x-admin-key'] || req.body?.adminKey || req.query?.adminKey;
  if (!key || key !== process.env.TESTING_ADMIN_KEY) {
    res.status(401).json({ error: 'Unauthorized — invalid admin key' });
    return false;
  }
  return true;
}

// Load latest call transcript from ElevenLabs
app.get('/testing/latest-call', async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const result = await fetchLatestTranscript(
      process.env.ELEVENLABS_AGENT_ID,
      process.env.ELEVENLABS_API_KEY
    );
    if (!result) return res.status(404).json({ error: 'No calls found' });
    res.json(result);
  } catch (err) {
    console.error('[QA] Failed to fetch latest call:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Stream QA analysis of a pasted transcript
app.post('/testing/analyze', async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const { transcript } = req.body;
  if (!transcript || transcript.trim().length < 20) {
    return res.status(400).json({ error: 'Please provide a transcript to analyse' });
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  try {
    console.log(`[QA] Analysing transcript (${transcript.length} chars)`);
    await streamAnalysis(transcript, res);
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    console.error('[QA] Analysis error:', err.message);
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
    res.end();
  }
});

// ────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Server] Assisted Voice Agent running at http://localhost:${PORT}`);
  console.log(`[Server] ElevenLabs Custom LLM endpoint: POST http://localhost:${PORT}/chat/completions`);
  console.log(`[Server] Call analysis dashboard: http://localhost:${PORT}/analyze.html`);
  console.log(`[Server] QA testing page: http://localhost:${PORT}/testing.html`);
});
