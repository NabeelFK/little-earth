import { TRAITS } from '../sim/catalog';
import { LOOK_LIMITS, type Look } from '../sim/types';

export const NAME_MIN = 2, NAME_MAX = 20;

/** Kept short and mirrored by the database, which has the final say. */
const BLOCKED = ['fuck', 'shit', 'cunt', 'nigg', 'fagg', 'rape', 'hitler', 'nazi', 'porn', 'whore', 'slut', 'retard', 'kike', 'chink', 'tranny', 'penis', 'vagina', 'dildo', 'pedo', 'jizz', 'cum', 'admin', 'moderator', 'littleearth'];
const WHOLE_ONLY = new Set(['cum', 'rape', 'admin', 'pedo', 'chink', 'kike']);
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

export const cleanName = (raw: string) => raw.normalize('NFKC').replace(/\s+/g, ' ').trim();

/** Returns a problem to show the visitor, or null if the name is fine. */
export function nameProblem(raw: string): string | null {
  const n = cleanName(raw);
  if (n.length < NAME_MIN) return `Use at least ${NAME_MIN} characters.`;
  if ([...n].length > NAME_MAX) return `Keep it to ${NAME_MAX} characters.`;
  // Invisible letters, such as the Hangul filler, and towers of accents.
  if (/\p{Default_Ignorable_Code_Point}|[\u0300-\u036f]{3}/u.test(n)) return 'Use letters, numbers, spaces, hyphens and apostrophes.';
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’-]*$/u.test(n)) return 'Use letters, numbers, spaces, hyphens and apostrophes.';
  if (/(.)\1{4,}/u.test(n)) return 'That has too many repeated letters.';
  if (/\d{5,}/.test(n)) return 'Leave out long numbers. This name is public.';
  if (/\b(www|http|com|net|org)\b/i.test(n.replace(/\./g, ' '))) return 'Links are not allowed in names.';
  const words = n.toLowerCase().replace(/[013457]/g, (c) => LEET[c]).split(/[^\p{L}]+/u);
  const flat = words.join('');
  for (const b of BLOCKED) if (WHOLE_ONLY.has(b) ? words.includes(b) : flat.includes(b)) return 'Pick a different name. This one is not allowed here.';
  return null;
}

export function sanitizeLook(l: Look): Look {
  const out = {} as Look;
  for (const k of Object.keys(LOOK_LIMITS) as (keyof Look)[]) { const v = Math.floor(Number(l?.[k])); out[k] = v >= 0 && v < LOOK_LIMITS[k] ? v : 0; }
  return out;
}
export const sanitizeTraits = (t: number[]) => [...new Set((Array.isArray(t) ? t : []).map((v) => Math.floor(Number(v))).filter((v) => v >= 0 && v < TRAITS.length))].slice(0, 3);
