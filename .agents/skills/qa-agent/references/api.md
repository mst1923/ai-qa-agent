# API coverage

Use Playwright `request` or `APIRequestContext` with the selected environment's approved API origin. Import documented OpenAPI contracts when available; mark inferred endpoints separately and do not invent them. Validate status, headers, schema, auth, negative input and persisted state using synthetic data. For UI/API combined cases, seed through API, act in UI and verify through API. Treat GraphQL `errors` as failures even when HTTP status is 200. No uncontrolled fuzzing, load, brute force or production scans.
