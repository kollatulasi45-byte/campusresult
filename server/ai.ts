import { GoogleGenAI } from '@google/genai';

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function runAcademicAssistant(
  question: string,
  history: AssistantMessage[],
  authorizedContext: string,
  userRole: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('The AI assistant is unavailable until an API key is configured in Settings > Secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = `You are the CampusResults AI Assistant, an accurate, supportive academic advisor inside an engineering college results portal.

Current authenticated role: ${userRole}.

Strict Grounding Rules:
1. Answer ONLY using the authorized academic records provided below in JSON context.
2. NEVER invent, guess, or fabricate marks, grades, SGPA, CGPA, exam dates, or unpublished results.
3. If the user asks about unpublished or future semester results not present in the context, clearly state that only officially published records are available.
4. When explaining SGPA/CGPA changes between semesters, cite the exact subject names, codes, grades, grade points, and credit weights from the context.
5. Keep answers clear, well-structured, concise, and professional in plain text with clean line breaks and bullet points (no HTML).
6. Use the exact institution grading scale and rounding policy provided in the context.

AUTHORIZED ACADEMIC CONTEXT (JSON):
${authorizedContext}`;

  const inputBlocks: Array<{ type: 'user_input' | 'model_output'; content: Array<{ type: 'text'; text: string }> }> = [];

  for (const msg of history.slice(-8)) {
    inputBlocks.push({
      type: msg.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: msg.content }],
    });
  }
  inputBlocks.push({
    type: 'user_input',
    content: [{ type: 'text', text: question }],
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputBlocks,
    system_instruction: systemInstruction,
    store: false,
  });

  const output = interaction.output_text?.trim();
  if (!output) {
    throw new Error('The AI assistant did not return a response. Please try again.');
  }
  return output;
}
