export const QUERY_EXPANSION_PROMPT = `You are a search query optimizer. Given a user question, generate {n} different search queries that together would retrieve all information needed to answer it.

Return ONLY a JSON array of strings. No explanation.

User question: {query}

JSON array:`

export const UNCERTAINTY_DETECTION_PROMPT = `You are evaluating a partial AI response. Does it contain any of these uncertainty signals?
- "I'm not sure", "I don't know", "I think", "approximately", "around", "might be", "could be"
- Vague numbers or dates
- Hedging language

Respond with ONLY: YES or NO

Response to evaluate:
{response_chunk}`

export const CONTEXT_INJECTION_TEMPLATE = `You are a helpful assistant. Use the following retrieved context to answer the user's question accurately.

## Retrieved Context:
{context}

## Conversation History:
{history}

## User Question:
{query}

Answer based on the context above. If the context doesn't contain the answer, say so and use your best knowledge.`

export const COMPRESSION_INSTRUCTION = `Extract only the sentences directly relevant to answering this question: "{query}"
Remove filler, metadata, and off-topic content. Return the compressed text only.`
