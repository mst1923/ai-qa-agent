# Authentication

Identify the target's actual auth mode and approved provider origins. Use separate role and environment state under ignored artifact paths. The controlled alpha fixture demonstrates OIDC authorization code with PKCE, state, nonce, signed ID-token validation, registration, existing-user sign-in, member denial and logout. It is not a universal provider adapter. Never bypass MFA, CAPTCHA or third-party policies. Use `qa auth capture` only in an interactive headed session, then protect the saved storage state as a credential. Auth lifecycle tests begin unauthenticated.
