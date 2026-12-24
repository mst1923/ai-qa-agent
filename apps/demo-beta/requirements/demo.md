# Beta fixture requirements

- BETA-REQ-1: A visitor can create a note by title and see it in the Items list.
- BETA-REQ-2: POST `/api/items` accepts a nonempty title, returns 201 and a stable ID; GET `/api/items` returns persisted items.

These requirements describe the controlled local fixture. They do not apply to an external application.
