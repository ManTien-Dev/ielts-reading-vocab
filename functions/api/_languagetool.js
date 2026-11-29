/**
 * Free LanguageTool Public API Grammar & Spelling Pre-Audit (Zero API Keys Required).
 * Endpoint: https://api.languagetool.org/v2/check (Free public tier: 20 req/min, 20k chars/req)
 *
 * Design guarantees:
 *   - Timeout-bounded (2.6s) + graceful silent fallback to `null` on timeout/429/network error.
 *   - IELTS-fair: accepts BOTH British & American spelling variants (never penalizes -our/-or, -ise/-ize, -re/-er).
 *   - Filters out harmless typography/whitespace/quote noise; keeps ONLY real grammar, spelling,
 *     collocation, and formal-register issues to feed objective evidence into Gemini & Groq!
 */

const LT_ENDPOINT = 'https://api.languagetool.org/v2/check';
const LT_TIMEOUT_MS = 2600;

const IGNORED_RULE_IDS = new Set([
  'WHITESPACE_RULE',
  'EN_QUOTES',
  'COMMA_PARENTHESIS_WHITESPACE',
  'UNPAIRED_BRACKETS',
  'DASH_RULE',
  'UPPERCASE_SENTENCE_START',
  'MULTIPLICATION_SIGN',
  'ELLIPSIS',
  'EXTREME_ADJECTIVES',
  'ENGLISH_WORD_REPEAT_BEGINNING_RULE',
  'SENTENCE_WHITESPACE',
  'DOUBLE_PUNCTUATION',
]);

// Common valid US/UK spelling pairs so IELTS candidates are never penalized for choosing US or UK spelling
const US_UK_EQUIVALENT_RE =
  /^(color|colour|favor|favour|labor|labour|behavior|behaviour|neighbor|neighbour|honor|honour|humor|humour|organize|organise|organized|organised|organization|organisation|realize|realise|realized|realised|recognize|recognise|analyze|analyse|center|centre|theater|theatre|meter|metre|program|programme|traveling|travelling|traveled|travelled|canceled|cancelled|defense|defence|offense|offence|license|licence|practice|practise|gray|grey|aging|ageing|catalog|catalogue|dialog|dialogue|fulfill|fulfil|enroll|enrol|skillful|skilful|artifact|artefact|jewelry|jewellery|focused|focussed|benefited|benefitted|modeled|modelled|labeled|labelled)s?$/i;

function isLikelyUsUkVariant(word, suggestions) {
  if (!word) return false;
  if (US_UK_EQUIVALENT_RE.test(word)) return true;
  const low = word.toLowerCase();
  for (const s of suggestions || []) {
    const sl = String(s || '').toLowerCase();
    if (
      (low.replace(/ize\b|ized\b|izing\b|ization\b/, (m) => m.replace('z', 's')) === sl) ||
      (low.replace(/ise\b|ised\b|ising\b|isation\b/, (m) => m.replace('s', 'z')) === sl) ||
      (low.replace(/or\b/, 'our') === sl) ||
      (low.replace(/our\b/, 'or') === sl) ||
      (low.replace(/er\b/, 're') === sl) ||
      (low.replace(/re\b/, 'er') === sl)
    ) {
      return true;
    }
  }
  return false;
}

export async function runLanguageToolPreAudit(text, opts = {}) {
  const cleanText = String(text || '').trim().slice(0, 4500);
  if (cleanText.length < 40) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), opts.timeoutMs || LT_TIMEOUT_MS) : null;

  try {
    const params = new URLSearchParams({
      text: cleanText,
      language: 'en-GB',
      disabledRules: 'WHITESPACE_RULE,EN_QUOTES,COMMA_PARENTHESIS_WHITESPACE,UNPAIRED_BRACKETS,DASH_RULE,UPPERCASE_SENTENCE_START',
    });

    const res = await fetch(opts.endpoint || LT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'TotoroIeltsGrader/2.2',
      },
      body: params.toString(),
      signal: controller ? controller.signal : undefined,
    });

    if (!res.ok) return null;
    const data = await res.json();
    const matches = Array.isArray(data?.matches) ? data.matches : [];

    const issues = [];
    let grammarCount = 0;
    let spellingCount = 0;

    for (const m of matches) {
      const ruleId = String(m?.rule?.id || '');
      const catId = String(m?.rule?.category?.id || '').toUpperCase();
      if (IGNORED_RULE_IDS.has(ruleId) || catId === 'TYPOGRAPHY' || catId === 'CASING') continue;

      const offset = Number(m?.offset || 0);
      const len = Number(m?.length || 0);
      const original = cleanText.slice(offset, offset + len).trim();
      if (!original || original.length > 80) continue;

      const suggestions = (Array.isArray(m?.replacements) ? m.replacements : [])
        .slice(0, 2)
        .map((r) => String(r?.value || '').trim())
        .filter(Boolean);

      const isSpelling = catId === 'TYPOS' || /MORFOLOGIK|HUNSPELL|SPELLING/i.test(ruleId);
      if (isSpelling && isLikelyUsUkVariant(original, suggestions)) continue;

      const ieltsCat = isSpelling || catId === 'COLLOCATIONS' || catId === 'CONFUSED_WORDS' || catId === 'STYLE' || catId === 'REDUNDANCY'
        ? 'LR'
        : 'GRA';

      if (isSpelling) spellingCount++;
      else if (ieltsCat === 'GRA') grammarCount++;

      issues.push({
        original,
        suggestion: suggestions[0] || '',
        category: ieltsCat,
        type: isSpelling ? 'spelling' : catId.toLowerCase(),
        message: String(m?.shortMessage || m?.message || '').slice(0, 140),
      });

      if (issues.length >= 12) break;
    }

    return {
      provider: 'languagetool_public',
      totalIssues: issues.length,
      grammarCount,
      spellingCount,
      issues,
    };
  } catch (_) {
    // Silent graceful degradation: never block or slow down student grading!
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
