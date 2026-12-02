/** The invite link carries the code in the fragment so servers never log it. */
export const inviteUrl = (origin: string, code: string) =>
  `${origin}/join#${code}`;

const CODE = /^[A-Za-z0-9._~-]{24,200}$/;

/** Accepts a raw code or a pasted invite link. Returns '' for anything else. */
export function codeFromInput(input: string): string {
  const text = (input || '').trim();
  if (!text.includes('#')) return CODE.test(text) ? text : '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const code = decodeURIComponent(url.hash.slice(1)).trim();
    return CODE.test(code) ? code : '';
  } catch {
    return '';
  }
}
