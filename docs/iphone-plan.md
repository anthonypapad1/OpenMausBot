# iPhone app plan

Not part of the January launch. The Mac app does the work; the phone shows what needs the person and takes their yes.

| Step | What it gives an agent | State |
| --- | --- | --- |
| 1. Corso's app | Desks as houses, chat, approvals, widgets, Share sheet, dictation | In this branch |
| 2. Today and Deals | What needs you today, each deal and its next date | In this branch |
| 3. Away from home | Encrypted connection to the Mac from anywhere | Phone side built and tested against the real Mac code. Being away from home also needs a relay we run (`SecureLinkDescriptor.relayHostPattern` names the allowed address) |
| 4. Try it on a real phone | Pair, approve and send on home Wi-Fi | Needs an Apple developer account |
| 5. Notifications | A buzz when a Desk is waiting | Needs step 4 (Apple's push keys) and the relay |
| 6. TestFlight, then the App Store | The first agents install it with a link | Needs steps 4 and 5, a privacy page and a support page |

## Until step 4 is done

- Phones stay switched off in the Mac app: `CORSO_PHONES_OFFERED` in `electron/corso-cloud.mjs`.
- No Mac here has Xcode, so the `iPhone app` workflow on GitHub is what compiles the app. It keeps pictures of the main screens.

## Must hold

- The phone sees only what the Mac's list of allowed requests lets it (`companion/src/routes.ts`). A new screen adds its read-only
  request there first.
- Nothing is sent from the phone that would not also ask on the Mac.
- These come from the project Corso is built on and must match the Mac exactly: `_openmausbot._tcp`, the `openmausbot` pairing
  link, the `openmausbot` health name and the phone credential label.
