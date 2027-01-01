# Testing

## Testsuiten

| Suite | Opdracht | Dekking |
| --- | --- | --- |
| Unit | `npm test` | crypto/rotatie, paden/whitelist, RBAC, queue-recovery, backup-manifest, file-editor, node-dedup |
| Integratie | `npm run test:integration` | health-endpoints, auth/CSRF, RBAC/audit, queue-herstel, backup-validatie |
| Agent | `npm test --prefix agent` (of `cd agent && npm test`) | protocol, config, redact, logger, git-helpers, bestands-editor, updater + toepassing, end-to-end WebSocket |
| Smoke | `npm run smoke` | start de server kort op en checkt `/health/live` en `/health/ready` |
| Alles | `npm run check` | lint + unit + integratie + smoke |

## Uitvoeren

```bash
npm run check              # volledige pipeline zoals in CI
npm test                   # alleen units (snel)
npm run test:integration   # integratie (vereist geldige .env, geen draaiende poort)
npm run smoke              health-endpoints tegen een verse server
```

De integratietests gebruiken `NODE_ENV=test` en eigen test-credentials; ze raken
een draaiende productiedatabase niet aan.

## CI

`.github/workflows/ci.yml` draait op elke push/PR: lint → unit → integratie →
agent-dependencies → agent-tests (Node 20).
