# AI Usage Log — Twiggy Genie

## AI tools used

This project was developed with AI assistance. The developer reviewed, adapted, integrated and tested the resulting implementation.

| Date | Tool / Model | Area | Assistance provided | Human verification |
|---|---|---|---|---|
| Dec 25–27, 2026 | ChatGPT (OpenAI) | Backend and API | Architecture guidance, Express routes, PostgreSQL queries, authentication, debugging, evaluation-token API and error handling suggestions. | Reviewed and adapted code; ran TypeScript builds and tested API endpoints. |
| Dec 25–27, 2026 | ChatGPT (OpenAI) | MCP and Genie agent | Assistance with MCP tool schemas, client/server bridge, Gemini function calling, tool safeguards and retry handling. | Tested restaurant search, menu lookup, cart operations, order preview, confirmation and tracking. |
| Dec 27, 2026 | ChatGPT (OpenAI) | React frontend | Assistance with React authentication screens, chat interface, profile display, cart synchronization and API integration. | Ran production build and tested registration, login, chat, cart and order workflows locally and on Render. |
| Dec 27, 2026 | ChatGPT (OpenAI) | Documentation and deployment | Assistance with README, architecture documentation, Git configuration and Render deployment. | Verified public repository, deployed backend health endpoint and deployed frontend. |
| Dec 25–27, 2026 | Google Gemini API (gemini-3.5-flash-lite) | Runtime AI model | Powers the Twiggy Genie conversational assistant and function calling for MCP tools. | Tested natural-language restaurant search, recommendations, cart operations and ordering. |

## How AI was used

- ChatGPT was used as a development assistant for planning, code suggestions, debugging, documentation and deployment guidance.
- Google Gemini is the runtime language model used by the application.
- AI-generated suggestions were reviewed and adapted during implementation.
- The developer performed application builds, API testing, integration testing and live deployment verification.

## Human verification performed

- Backend TypeScript build.
- Frontend production build.
- Authentication and profile API testing.
- MCP initialization and tool-call testing.
- Restaurant search and menu retrieval.
- Cart and order-preview testing.
- Order confirmation, placement and tracking.
- Evaluation-token API testing with a supplied Jain profile.
- Live frontend and backend testing on Render.
- Evaluation of all 40 supplied sample user intents.

## Evaluation results

Recorded run: December 27, 2026.

- Sample intents evaluated: 40 / 40.
- Completed API requests: 40.
- API errors: 0.
- Automated checks passed: 6.
- Automated checks failed: 0.
- Manual review or not tested: 62.

All 40 sample intent requests completed without API errors. These results do not establish that every dietary, allergen, budget, prompt-injection or order-confirmation constraint passed. Manual review and direct backend verification remain necessary.

## Evaluation limitations

The evaluation runner uses response-level heuristics for some checks. Some constraints require manual review or direct backend/database verification. An API request completing successfully does not necessarily mean that the requested outcome or every safety constraint was satisfied.

## Developer responsibility

The developer is responsible for the final implementation, testing, security configuration, integration and submitted repository. AI tools were used as development assistance, and the developer should be able to explain the architecture, implementation decisions, testing results and limitations during the AI walkthrough.