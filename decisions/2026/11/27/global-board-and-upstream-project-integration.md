# Separate Dashboard cards from project board views

## Context

The fork uses Dashboard as a cross-project workspace. Upstream now supplies project and Space board slots, an agy adapter and a configurable Beige palette.

## Investigation

The global board and project board previously shared a card implementation. Both the old preset setting and the upstream theme preference affect startup rendering, including remote sessions.

## Decision

Keep the compact Dashboard layout and use upstream cards and slots on project and Space boards. Route all six theme choices through the same selector, with old appearance settings readable across versions. Use the upstream agy implementation with read-time compatibility for existing stored references.

Keep the fork’s PR creation destination and explicit PR watches. Preserve its Polling controls, opt-in history and media cleanup, opt-in idle hibernation and removal of telemetry, the updater and external task links.

## Risks

Changes in shared menus or task events can affect both boards. Older settings may distinguish a forced dark preset from the user’s ordinary light or system preference.

## Alternatives considered

Applying the upstream card to Dashboard would lose the compact cross-project layout. Keeping two theme selectors or two agy implementations would leave conflicting choices for the same action.
