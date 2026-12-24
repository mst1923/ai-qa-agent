# Alpha fixture requirements

- ALPHA-REQ-1: A visitor can create a task by title and see it in the Items list.
- ALPHA-REQ-2: POST `/api/items` accepts a nonempty title, returns 201 and a stable ID; GET `/api/items` returns persisted items. An empty title returns 400.
- ALPHA-REQ-3: The local OIDC provider provisions a new member account, accepts a later sign-in, and supports logout. Anonymous requests to `/api/me` and `/api/admin` return 401. A member can read `/api/me` but receives 403 from `/api/admin`.
- ALPHA-REQ-4: Cards can be reordered within Backlog and moved to Done. Moves persist across reloads. Locked is not a valid destination. A button provides a keyboard alternative.

These requirements describe the controlled local fixture. They do not apply to an external application.
