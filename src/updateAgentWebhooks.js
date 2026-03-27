/**
 * Updates the ElevenLabs Conversational AI agent webhook URLs
 * to the current ngrok public URL. Run this after starting ngrok.
 *
 * Usage: node src/updateAgentWebhooks.js <ngrok-public-url>
 * Example: node src/updateAgentWebhooks.js https://abc123.ngrok-free.app
 */

require('dotenv').config();

const publicUrl = process.argv[2];
if (!publicUrl) {
  console.error('Usage: node src/updateAgentWebhooks.js <ngrok-public-url>');
  process.exit(1);
}

const AGENT_ID = process.env.ELEVENLABS_AGENT_ID;
const API_KEY = process.env.ELEVENLABS_API_KEY;

if (!AGENT_ID || !API_KEY) {
  console.error('Missing ELEVENLABS_AGENT_ID or ELEVENLABS_API_KEY in .env');
  process.exit(1);
}

const payload = {
  conversation_config: {
    agent: {
      prompt: {
        tools: [
          {
            type: 'webhook',
            name: 'book_consultation',
            description: "Books an intro consultation with a Relationship Manager. Call this once you have confirmed the caller's name, phone number, preferred date, preferred time, and which plan they are interested in.",
            api_schema: {
              url: `${publicUrl}/elevenlabs/book-consultation`,
              method: 'POST',
              request_body_schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Full name of the caller' },
                  phone: { type: 'string', description: 'Callback phone number' },
                  preferred_date: { type: 'string', description: 'Preferred date, e.g. March 25 2026' },
                  preferred_time: { type: 'string', description: 'Preferred time slot, e.g. 2:00 PM' },
                  service_type: {
                    type: 'string',
                    enum: ['General Consultation', '3 Months', '6 Months', '12 Months'],
                    description: 'The plan the caller is interested in. Use "General Consultation" if no specific plan. Never use old names like "Assisted Basic", "Assisted Premium", or "Elite Concierge".',
                  },
                },
                required: ['name', 'phone', 'preferred_date', 'preferred_time', 'service_type'],
              },
            },
          },
          {
            type: 'webhook',
            name: 'check_available_slots',
            description: 'Returns available appointment time slots for a given date.',
            api_schema: {
              url: `${publicUrl}/elevenlabs/available-slots`,
              method: 'POST',
              request_body_schema: {
                type: 'object',
                properties: {
                  date: { type: 'string', description: 'The date to check, e.g. March 25 2026' },
                },
                required: ['date'],
              },
            },
          },
        ],
      },
    },
  },
};

async function updateAgent() {
  const res = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${AGENT_ID}`, {
    method: 'PATCH',
    headers: {
      'xi-api-key': API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error('[ElevenLabs] Failed to update agent webhooks:', JSON.stringify(data));
    process.exit(1);
  }

  console.log(`[ElevenLabs] Agent webhooks updated to: ${publicUrl}`);
  console.log(`  book_consultation   -> ${publicUrl}/elevenlabs/book-consultation`);
  console.log(`  check_available_slots -> ${publicUrl}/elevenlabs/available-slots`);
}

updateAgent();
