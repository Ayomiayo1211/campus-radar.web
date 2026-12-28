# AI extraction and classification

The manual AI processing endpoint handles up to 10 oldest `DISCOVERED` intelligence items per request.

- Only server-side editor roles can invoke it.
- Each item is conditionally claimed by changing `DISCOVERED` to `PROCESSING`; concurrent requests cannot claim the same item.
- Groq receives the title, RSS summary and stored evidence excerpts. All retrieved text is explicitly treated as untrusted data.
- The response is schema-validated before extracted fields are saved.
- Missing eligibility, funding, deadlines and application links remain null. Publication dates are never treated as application deadlines.
- Every successfully classified item becomes `PENDING_REVIEW` and remains `UNVERIFIED`. This endpoint never publishes, approves, rejects or verifies an item.
- Low-confidence, low-relevance, ambiguous or incomplete items are flagged. A consolidated email is sent to active editors, senior editors and super admins.
- If AI processing fails, the item returns to `DISCOVERED` for a later retry.
- Groq quota/rate-limit failures do not trigger a paid fallback.

The endpoint is `POST /api/admin/intelligence/process`. The source registry page exposes a manual button. Scheduled processing and a dedicated review queue are separate future work.
