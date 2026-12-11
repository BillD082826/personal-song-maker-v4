# Vocal clarity safeguards — prepared December 11, 2026

Prepared in the isolated `codex/vocal-clarity-review` branch from last verified deployed commit `aa7bb92`. Not deployed. No provider requests, audio generation, order changes, or delivery changes were made.

## Customer form

One live combined word count for the story and special message. Above 300 words, a stronger advisory asks for the most important names, memories and message, and explains that every detail may not be sung. The existing 4,000-character story and 1,000-character message limits remain; this change does not truncate input or introduce a hard word limit. Both inputs reference the accessible guidance.

## New lyrics

The three fresh-lyrics workflows receive a duration-specific writing instruction. Existing saved lyrics and the manual revision workflow are never automatically shortened.

| Song duration | Approximate target | Maximum for a newly generated draft |
|---|---:|---:|
| 90 seconds | 104 sung words | 135 |
| 120 seconds | 138 sung words | 180 |
| 150 seconds | 173 sung words | 225 |

These are initial editorial heuristics that need listening tests, not provider limits or proven guarantees. Count repeated choruses in full. Exclude title and bracketed section headings. English and Spanish word tokens, apostrophes and hyphenated words are supported. Musical phrasing, syllables, pronunciation and arrangement still affect clarity.

If a newly generated draft exceeds the budget, stop before music generation and return a clear error instead of silently deleting words. A further lyric-generation attempt may use provider credits. This change does not perform automatic retries. On Admin Create Song, an order record may already exist when lyric generation fails, as in the existing failure workflow; a full database-backed recovery test remains pending.

## Admin warning

A read-only, authenticated GET checks the saved order or explicitly requested version. Before Generate Music, Try Different Music, Generate Version Audio, and Create Another Preview, a crowded draft presents a confirmation with word count, duration and guideline. Cancel sends no generation request. Continue preserves the lyrics. If the check is unavailable, the UI stops that attempt rather than guessing. This is an Admin UI advisory, not a server-side prohibition on saved lyrics.

## Validation

Six focused tests pass: word counting, duration boundaries, new-draft rejection, saved-version read-only checks, invalid/missing data, Admin cancellation/unavailable checks, and customer input preservation. Server, helper, customer script and inline Admin/order script syntax checks pass; whitespace checks pass. Tests use synthetic data and no paid services. Live browser integration and listening tests are pending.

## Boundaries and remaining work

- No model change: requests still use Music v2. A separate, explicitly approved comparison would evaluate v2.5.
- Existing customer order SS-1796923696654 and Bill’s edits were read only. No new customer story or lyrics were copied into this repository.
- Existing 4,100-character music prompt slicing was identified earlier and remains outside this draft. Avoid silently truncated prompts in a separately reviewed follow-up.
- Check the current deployment and branch head before integrating. Review and authorize deployment separately.
- Daily project tracking and other scheduled tasks are unchanged.
