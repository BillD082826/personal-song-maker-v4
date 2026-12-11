# Vocal clarity safeguards — prepared December 11, 2026

Prepared in the isolated `codex/vocal-clarity-review` branch from last verified deployed commit `aa7bb92`. Not deployed. No provider requests, audio generation, order changes, or delivery changes were made.

## Customer form

A live combined word count appears beside both the story and special message, including when the guided form places them on separate steps. Above 300 words, a stronger advisory asks for the most important names, memories and message, and explains that every detail may not be sung. The existing 4,000-character story and 1,000-character message limits remain; this change does not truncate input or introduce a hard word limit. Both inputs reference the accessible guidance.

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

Eight focused tests pass, including centralized v2.5 routing and non-truncating prompt limits: word counting, duration boundaries, new-draft rejection, saved-version read-only checks, invalid/missing data, Admin cancellation/unavailable checks, and customer input preservation. Server, helper, customer script and inline Admin/order script syntax checks pass; whitespace checks pass. Tests use synthetic data and no paid services. Live browser integration and listening tests are pending.

## Boundaries and remaining work

- Bill approved deployment and the latest ElevenLabs updates. All eight music-generation paths now explicitly request `music_v2_5`, centralized with cost-history model labels. MP3 output remains 48 kHz / 192 kbps. The existing fixed estimated rate is not verified billing. Current API documentation supports v2.5 prompts and composition plans; no SDK upgrade is needed because these routes use HTTP directly.
- Existing customer order SS-1796923696654 and Bill’s edits were read only. No new customer story or lyrics were copied into this repository.
- Removed silent 4,100-character prompt truncation. Oversized prompts stop with a clear error instead of silently dropping customer lyrics or instructions. Clear-vocal guidance is added without rewriting saved lyrics.
- Live Render commit and remote branch were both verified at `aa7bb92` before integration. Deployment authorized by Bill. Live account model-list check returned missing `models_read` permission; no key permissions were changed. A successful paid generation and listening comparison are still pending.
- Daily project tracking and other scheduled tasks are unchanged.


## Admin and customer defaults — follow-up requested by Bill

New Admin songs now default to 150 seconds, Any vocal, Warm and expressive, Medium tempo, and No duet, matching the public website. Admin retains optional 90/120-second choices and its preview/approval/version tools. Existing saved orders and preview settings are preserved; the legacy preview restoration fallback remains 90 seconds rather than relabeling old previews. The same guidance script now binds to both customer and Admin story/message fields, with the same 300-word advisory. The generation model and duration rules were already centralized.

Backend deployment `a9b58a7` and storefront `f4a8c11` were verified live before this follow-up. Live read-only order check returned 442 words / 150 seconds with `music_v2_5`. The Admin warning was tested and canceled; saved versions stayed at two. Public storefront typing tests verified 301-word warning, clearing at 3 words, and combined 5-word count across the two steps. No order was submitted or audio generated.


## Final duration instruction from Bill

Bill subsequently requested Admin use 150 seconds only, like the website. New Admin Create Song requests now accept only 150 seconds, and its form offers only that duration. The generic new-lyrics endpoint defaults to 150 seconds when no existing order is specified. Existing orders continue to use their stored durations for lyric fitting, regeneration and saved versions; no historical audio or order data is rewritten. The new-song duration field restores to 150; saved preview metadata is retained independently. This supersedes the earlier plan to retain shorter Admin new-song options.
