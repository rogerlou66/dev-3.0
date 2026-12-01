# Keep the Remote dialog on local interfaces

## Context

Opening Remote requested a LAN address and then started a public tunnel in the background. A server launched with `--no-tunnel` could become publicly reachable when someone opened the dialog.

## Decision

The browser's Remote action requests access details through `getLocalRemoteAccessQR`. The distinct method name matters because the old server interpreted a QR request without options as permission to start a tunnel. The QR, access URL and sign-in link use the selected interface even when a tunnel already exists.

## Risks

A local URL requires a route to the selected interface. A browser and server on opposite sides of this change must be upgraded together to use the dialog. An older server cannot act on the new request.

## Alternatives considered

Clearing the header's automatic-start flag alone would leave tunnel creation in the QR handler. A confirmation prompt would retain a publication action in a dialog used to view connection details.
