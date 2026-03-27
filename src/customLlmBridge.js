const OpenAI = require('openai');
const { SYSTEM_PROMPT, TOOLS } = require('./agentPrompt');
const { addBooking, checkAvailableSlots } = require('./bookingStore');
const { sendWhatsAppConfirmation } = require('./notifications');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Convert from Realtime API tool format to Chat Completions format
const CHAT_TOOLS = TOOLS.map((tool) => ({
  type: 'function',
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  },
}));

function executeTool(name, args) {
  if (name === 'book_consultation') {
    const confirmationNumber = addBooking(args);
    // Send WhatsApp confirmation non-blocking
    sendWhatsAppConfirmation({ ...args, confirmationNumber })
      .catch(err => console.error('[WhatsApp] Failed to send confirmation:', err.message));
    return JSON.stringify({
      success: true,
      confirmation_number: confirmationNumber,
      message: `Consultation booked! Confirmation number: ${confirmationNumber}. A WhatsApp confirmation has been sent to ${args.phone}.`,
    });
  }
  if (name === 'check_available_slots') {
    const slots = checkAvailableSlots(args.date);
    return JSON.stringify({ available_slots: slots });
  }
  return JSON.stringify({ error: `Unknown tool: ${name}` });
}

async function handleChatCompletions(req, res) {
  const { messages = [], model } = req.body;
  const resolvedModel = model || 'gpt-4o';

  console.log(`[CustomLLM] Request — model: ${resolvedModel}, messages: ${messages.length}`);
  messages.forEach((m, i) => {
    const preview = typeof m.content === 'string' ? m.content.slice(0, 80) : '[non-text]';
    console.log(`  [${i}] ${m.role}: ${preview}`);
  });

  // Inject our system prompt with today's date so Aria can resolve relative dates ("tomorrow", "next Monday")
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Kolkata',
  });
  const systemContent = `Today's date is ${today}.\n\n${SYSTEM_PROMPT}`;

  const augmentedMessages = [
    { role: 'system', content: systemContent },
    ...messages.filter((m) => m.role !== 'system'),
  ];

  // Set SSE headers and flush immediately so ElevenLabs doesn't time out
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Track whether client dropped the connection.
  // Use res.on('close') — req.on('close') fires when the request body is
  // consumed (too early), res.on('close') fires when the client truly disconnects.
  let clientGone = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientGone = true;
      console.log('[CustomLLM] Client disconnected');
    }
  });

  // Heartbeat: send SSE comments every 500ms so ElevenLabs never sees silence
  // while we wait for OpenAI's first token. Cleared once streaming begins.
  const heartbeat = setInterval(() => {
    if (!clientGone && !res.writableEnded) res.write(': ping\n\n');
  }, 500);

  try {
    await streamCompletion(augmentedMessages, resolvedModel, res, () => clientGone, heartbeat);
    if (!clientGone && !res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } catch (err) {
    console.error('[CustomLLM] Unhandled error:', err.message);
    if (!clientGone && !res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } finally {
    clearInterval(heartbeat);
  }
}

async function streamCompletion(messages, model, res, isClientGone, heartbeat) {
  const stream = await openai.chat.completions.create({
    model,
    messages,
    tools: CHAT_TOOLS,
    tool_choice: 'auto',
    stream: true,
  });

  // Accumulate tool call fragments by index
  const toolCallAccumulator = {};
  let firstToken = true;

  for await (const chunk of stream) {
    if (isClientGone()) return;

    const choice = chunk.choices[0];
    if (!choice) continue;

    const { delta, finish_reason } = choice;

    // Accumulate streaming tool call fragments
    if (delta.tool_calls) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index;
        if (!toolCallAccumulator[idx]) {
          toolCallAccumulator[idx] = { id: '', name: '', arguments: '' };
        }
        if (tc.id) toolCallAccumulator[idx].id = tc.id;
        if (tc.function?.name) toolCallAccumulator[idx].name += tc.function.name;
        if (tc.function?.arguments) toolCallAccumulator[idx].arguments += tc.function.arguments;
      }
    }

    // Forward text delta chunks as SSE; stop heartbeat on first real token
    if (delta.content != null) {
      if (firstToken) {
        clearInterval(heartbeat);
        firstToken = false;
        console.log('[CustomLLM] First token received — heartbeat stopped');
      }
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }

    if (finish_reason === 'tool_calls') {
      const assistantToolCalls = Object.values(toolCallAccumulator).map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.arguments },
      }));

      const toolResultMessages = Object.values(toolCallAccumulator).map((tc) => {
        let result;
        try {
          const args = JSON.parse(tc.arguments);
          result = executeTool(tc.name, args);
          console.log(`[CustomLLM] Tool "${tc.name}" result:`, result);
        } catch (e) {
          result = JSON.stringify({ error: e.message });
          console.error(`[CustomLLM] Tool "${tc.name}" failed:`, e.message);
        }
        return { role: 'tool', tool_call_id: tc.id, content: result };
      });

      const followUpMessages = [
        ...messages,
        { role: 'assistant', tool_calls: assistantToolCalls },
        ...toolResultMessages,
      ];
      // Pass null for heartbeat — it's already cleared or managed by the top level
      await streamCompletion(followUpMessages, model, res, isClientGone, null);
      return;
    }

    if (finish_reason === 'stop') return;
  }
}

module.exports = { handleChatCompletions };
