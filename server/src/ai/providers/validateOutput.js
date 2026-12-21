// Shared by providers: parse model text as JSON and validate it with the
// caller's Zod schema. The output is untrusted until this passes.
import { AiError } from './errors.js';

export function parseAndValidate(text, schema) {
  let json;
  try {
    json = JSON.parse(String(text ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new AiError('invalid_output', 'Model output was not valid JSON');
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((i) => i.path.join('.') || '(root)'))].slice(0, 5);
    throw new AiError('invalid_output', `Model output failed validation (${fields.join(', ')})`);
  }
  return result.data;
}