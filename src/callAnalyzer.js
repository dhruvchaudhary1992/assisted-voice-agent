const OpenAI = require('openai');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const XI_KEY = process.env.ELEVENLABS_API_KEY;
const BASE = 'https://api.elevenlabs.io/v1/convai/conversations';

async function xiGet(url) {
  const res = await fetch(url, { headers: { 'xi-api-key': XI_KEY } });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`ElevenLabs ${res.status}: ${text}`);
  }
  return res.json();
}

async function fetchTranscripts(limit = 15) {
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  const listUrl = new URL(BASE);
  listUrl.searchParams.set('page_size', limit);
  if (agentId) listUrl.searchParams.set('agent_id', agentId);

  const list = await xiGet(listUrl.toString());
  const conversations = list.conversations || [];
  if (conversations.length === 0) return [];

  const details = await Promise.allSettled(
    conversations.map((c) => xiGet(`${BASE}/${c.conversation_id}`))
  );

  return details
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);
}

function formatTranscript(conv) {
  const date = conv.metadata?.start_time_unix_secs
    ? new Date(conv.metadata.start_time_unix_secs * 1000).toLocaleString()
    : 'unknown date';
  const duration = conv.metadata?.call_duration_secs
    ? `${conv.metadata.call_duration_secs}s`
    : 'unknown duration';
  const status = conv.analysis?.call_successful ?? 'unknown';

  const lines = (conv.transcript || [])
    .map((t) => `  ${t.role.toUpperCase()}: ${t.message}`)
    .join('\n');

  return `[${conv.conversation_id} | ${date} | ${duration} | outcome: ${status}]\n${lines}`;
}

async function analyzeTranscripts() {
  console.log('[Analyzer] Fetching transcripts from ElevenLabs...');
  const conversations = await fetchTranscripts(15);

  if (conversations.length === 0) {
    return {
      error: true,
      message:
        'No conversations found. Make sure ELEVENLABS_AGENT_ID is set in .env and there are completed calls.',
    };
  }

  console.log(`[Analyzer] Analyzing ${conversations.length} conversations with GPT-4o...`);
  const transcriptBlock = conversations.map(formatTranscript).join('\n\n');

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: `You are an expert conversation quality analyst for Assisted, a premium matchmaking service.
Analyze these call transcripts between the AI agent (Ananya/Aria) and callers.
Return a JSON object with exactly this structure:
{
  "summary": "2-3 sentence overall assessment",
  "total_conversations": <number>,
  "successful_bookings": <number>,
  "avg_duration_turns": <number>,
  "overall_score": <number 1-10>,
  "common_questions": [
    { "question": "<topic>", "count": <number> }
  ],
  "agent_strengths": ["<strength>"],
  "improvement_areas": [
    { "issue": "<short title>", "example": "<direct quote from transcript>", "suggestion": "<specific fix>" }
  ],
  "prompt_suggestions": ["<specific line or section to add/change in the system prompt>"],
  "caller_sentiment": "<positive|mixed|negative>",
  "drop_off_patterns": "<describe where calls tend to end prematurely if any>"
}`,
      },
      {
        role: 'user',
        content: `Analyze these ${conversations.length} call transcripts:\n\n${transcriptBlock}`,
      },
    ],
  });

  const result = JSON.parse(completion.choices[0].message.content);
  result.analyzed_at = new Date().toISOString();
  result.conversation_count = conversations.length;
  console.log('[Analyzer] Analysis complete. Score:', result.overall_score);
  return result;
}

module.exports = { analyzeTranscripts };
