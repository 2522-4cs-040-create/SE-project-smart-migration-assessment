# Intent

## Purpose
Build **Pathway**, a paid relocation suitability assessment portal. Customers describe their
profile and upload evidence. Authorized human reviewers verify that evidence, score selected
migration pathways with transparent, versioned rules, and release a report recommending up to
three distinct eligible destinations, each with reasons, limitations and official sources.

## Scope
**In scope**
- Customer self-signup, multiple independent applications, draft profiles, evidence upload, simulated payment, status timeline, released report view and print.
- Reviewer queue limited to assigned cases: evidence verification, information requests, assessment with eligibility gates and weighted scoring, report drafting, explicit approval and release.
- Business owner: aggregate dashboard, reviewer provisioning and approval rights, assignment, payment records, pathway catalog and versioned score configuration.
- Security controls: RBAC, object ownership, CSRF, rate limiting, validated private uploads, signed idempotent payment callbacks, audit log, immutable released reports.

**Out of scope**
- Filing visa applications or any submission to immigration authorities.
- Promising or estimating visa approval. Scores are suitability scores only.
- Real payment processing, unless the instructor approves a sandbox provider.
- Optional AI drafting. The endpoint exists but returns 501.

## Stakeholders
| Stakeholder | Interest |
|---|---|
| Customers | Clear, honest guidance on where their profile fits; privacy of their documents |
| Reviewers | Efficient queue; reliable evidence and scoring tools; clear approval rules |
| Business owner | Operational visibility; configurable, reproducible scoring; payment oversight |
| Instructor / assessors | Traceable requirements, tests with real evidence, secure design |
| Student team (4–5) | Clear module ownership and a maintainable codebase |

## Success criteria
1. All three roles can complete the full workflow end to end (signup → payment → assessment → approval → release). Verified by T15.
2. Unauthorized access is denied on the server (T02, T03, T08).
3. The scoring fixture gives exactly 81, and invalid weights are rejected (T09). Ranking is deterministic, limited to three distinct destinations, and explains any shortfall (T10).
4. Historical results stay reproducible after config changes (T11). Customers never see draft reports (T12).
5. The documentation artifacts are complete, and test results record real commands and outcomes.
