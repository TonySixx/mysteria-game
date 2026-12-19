# Registration consent, existing-account prompt and footer: UI copy and recording

This is the exact copy and behaviour for the UI team. Placeholders in `{braces}` are filled in by code. Document links open the pages described in `LEGAL-NOTES.md` §6.

## 1. What each element means legally

| Element | Legal nature | Required? |
|---|---|---|
| Checkbox "I am at least 15 years old and I accept the Terms of Service." | **Contract acceptance** (the Terms of Service are the contract, and the legal basis for most processing is Art. 6(1)(b) GDPR). It also includes the player's **age declaration** (eligibility under ToS §2). | Yes. The account cannot be created without it. |
| Sentence "Read how we handle your data in our Privacy Policy." | **Privacy notice (Art. 13 GDPR)**. The policy is information given at the time of collection, **not consent**. Nothing about it is ticked or "agreed to". | Shown, not ticked |

Why the privacy policy is not part of the checkbox: Mysteria does not rely on consent for any processing (Privacy Policy §3). Wording like "I agree to the Privacy Policy" would suggest that consent is the legal basis. It would also imply that the player could withdraw that consent and still use the account. Asking someone to "acknowledge" the policy with a tick is allowed but adds nothing legally. Showing the link next to the button where data is collected is what Art. 13 requires.

There is **no marketing consent**, because Mysteria sends no newsletters. Do not add a marketing checkbox unless a newsletter is introduced; it would then be optional, unticked and separate.

## 2. Registration form (new accounts)

Place the block below the "Confirm password" field and above the submit button.

```
[ ] I am at least 15 years old and I accept the Terms of Service.
                                              └─ link: "Terms of Service" → /legal/terms-of-service.html (new tab)

Read how we handle your data in our Privacy Policy.
                                    └─ link: "Privacy Policy" → /legal/privacy-policy.html (new tab)

[ Create account ]
```

| Item | Copy |
|---|---|
| Checkbox label | `I am at least 15 years old and I accept the Terms of Service.` ("Terms of Service" is a link) |
| Notice under the checkbox | `Read how we handle your data in our Privacy Policy.` ("Privacy Policy" is a link) |
| Submit button | `Create account` |
| Error if the box is not ticked | `Please confirm that you are at least 15 and accept the Terms of Service.` |
| Screen-reader text appended to each link | ` (opens in a new tab)` (visually hidden) |

Behaviour:

1. The checkbox is **unticked by default** and is never pre-ticked or remembered.
2. Keep the submit button **enabled**. On submit with the box unticked, show the error. Link it to the checkbox with `aria-describedby`, set `aria-invalid="true"` and move focus to the checkbox. Do not call Supabase. A disabled button gives no explanation and is harder to use with assistive technology.
3. Links open in a new tab (`target="_blank" rel="noopener"`) so that the half-filled form is not lost.
4. Clicking the label text toggles the checkbox, but clicking a link inside it does not.
5. Make the tap target of the checkbox and its label at least 44 × 44 px on touch devices (and never below 24 × 24 px, WCAG 2.2 SC 2.5.8). Make the focus ring clearly visible on the comic-style background.

## 3. Prompt for existing accounts (and for later changes to the Terms)

This is shown after login, before the main menu, when `user_metadata.legal.terms_version !== TERMS_VERSION`. It applies to the existing accounts on the first login after 2.0 ships, and to everyone after a material change to the Terms. It is a modal over the menu scene. It cannot be dismissed with Esc or by clicking outside.

| Item | Copy |
|---|---|
| Title | `Terms of Service and Privacy Policy` |
| Body (first introduction, 2.0 launch) | `Mysteria now has Terms of Service and a Privacy Policy. Please read them and accept the Terms to continue playing.` |
| Body (later Terms update) | `We have updated our Terms of Service (version {TERMS_VERSION}). Please read them and accept them to continue playing.` |
| Checkbox | `I am at least 15 years old and I accept the Terms of Service.` (same as registration) |
| Notice | `Read how we handle your data in our Privacy Policy.` |
| Primary button | `Accept and continue` |
| Secondary button | `Log out` |
| Small print | `Don't want to continue? You can log out, and you can ask us to delete your account at magicsoldier2@gmail.com.` |
| Error | `Please confirm that you are at least 15 and accept the Terms of Service.` |

Until the player accepts, do not connect to matchmaking (or let the server refuse it, see §5.4).

**Privacy Policy changes only** (Terms unchanged): do not block the player. Show a dismissible notice once: `We have updated our Privacy Policy.` with the link `Read what changed` and an `OK` button. Store `privacy_version_seen` (see §5).

## 4. Footer and other links

| Where | Links (labels exactly) |
|---|---|
| Footer of every menu screen, logged out (Login, Register) and logged in (Play, Decks, Profile, Leaderboard, Store, Community, deck builder, pack opening) | `Privacy Policy` · `Terms of Service` · `Contact` |
| In-game (3D battle) | No footer. Add a `Legal` entry to the settings or pause menu with the same three links. |
| Legal pages themselves | `Back to Mysteria`, plus links to the other document |

- `Contact` is `mailto:magicsoldier2@gmail.com?subject=Mysteria`.
- An optional fourth item `© 2026 Antonín Fiala` may follow the links.

## 5. Recording the acceptance (no database migration)

### 5.1 Where it is stored

The acceptance is stored in the Supabase auth user's metadata (`auth.users.raw_user_meta_data`, exposed as `user.user_metadata` and as the `user_metadata` claim of the access token):

```json
{
  "username": "Merlin",
  "legal": {
    "terms_version": "1.0",
    "privacy_version": "1.0",
    "age_confirmed": true,
    "accepted_at": "2027-01-15T18:22:05.123Z",
    "source": "registration"
  },
  "privacy_version_seen": "1.0"
}
```

`source` is `"registration"` or `"login_prompt"`. `accepted_at` comes from the client clock and is only indicative. For registration, the server-set `auth.users.created_at` is a reliable acceptance time, because the form cannot be submitted without the checkbox. For the login prompt, the server stamp from §5.5 gives a reliable time.

### 5.2 Version constants

Create one module, e.g. `src/legal/versions.ts`, and use it for both the pages and the checks:

```ts
export const TERMS_VERSION = '1.0';
export const PRIVACY_VERSION = '1.0';
export const LEGAL_EFFECTIVE_DATE = '[TO CONFIRM: launch date]'; // shown at the top of both pages
```

Change `TERMS_VERSION` only for changes that need re-acceptance (ToS §12). Change `PRIVACY_VERSION` for every published change to the policy.

### 5.3 Code

Registration (`supabaseService.signUp`, today `G:src/services/supabaseService.js:29-37`). Add the record to the existing `options.data`, so it is saved in the same request that creates the account:

```js
await supabase.auth.signUp({
  email,
  password,
  options: {
    data: {
      username,
      legal: {
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
        age_confirmed: true,
        accepted_at: new Date().toISOString(),
        source: 'registration',
      },
      privacy_version_seen: PRIVACY_VERSION,
    },
  },
});
```

Existing accounts and re-acceptance (login prompt):

```js
await supabase.auth.updateUser({
  data: {
    legal: {
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION,
      age_confirmed: true,
      accepted_at: new Date().toISOString(),
      source: 'login_prompt',
    },
    privacy_version_seen: PRIVACY_VERSION,
  },
});
await supabase.auth.refreshSession(); // so the access token sent to the game server carries the new claim
```

`updateUser({ data })` merges top-level keys, so `username` is kept.

### 5.4 Server-side check (recommended)

The game server already verifies the access token (`S:server.js:84`). Read `decoded.user_metadata?.legal?.terms_version`. If it is not the current version, refuse `joinGame` and `startAIGame` with the error `legal_acceptance_required`. The client then shows the prompt from §3. This way an old cached client cannot skip the prompt. Keep the server's copy of `TERMS_VERSION` in sync with the client's.

### 5.5 Limits of this approach (accepted for v1)

- Players can edit their own `user_metadata` through the Supabase API. The record therefore shows that the client flow ran, not that it cannot have been changed afterwards. This is normal for a free hobby game.
- For a tamper-proof record without a migration, the game server can also copy the acceptance, with the server time, into `app_metadata.legal` using the admin API (`supabase.auth.admin.updateUserById(id, { app_metadata: { legal: {...} } })`, service key already on the server). Only the service role can write `app_metadata`.
- The record is deleted together with the account. Once the account is gone there is no contract left to prove.

## 6. The ~160 existing accounts

1. On their first login after 2.0 ships, every existing player sees the prompt from §3 and must accept the Terms before playing (§5.4 enforces this on the server too).
2. These players were never shown a privacy notice when their data was collected. The prompt shows them the policy now, which covers active players.
3. **Recommended:** to reach players who do not come back, send one e-mail to all existing accounts at launch. Send it from magicsoldier2@gmail.com with the addresses in **BCC**, never in To/Cc, in batches that stay within Gmail's sending limits. Suggested text:

   > **Subject:** Mysteria 2.0 — our Terms of Service and Privacy Policy
   >
   > Hi, you have a Mysteria account registered with this e-mail address. Mysteria 2.0 is now live, and with it we have published Terms of Service and a Privacy Policy explaining what data the game keeps about you (your e-mail address, username and game data), why, and for how long: {privacy link}. You will be asked to accept the Terms the next time you log in. If you no longer want your account, reply to this e-mail and we will delete it. Accounts that are not used for 3 years are deleted automatically.
   >
   > Antonín Fiala, Mysteria

4. Do not import or invent an acceptance for players who have not seen the prompt. Accounts without `legal` simply have not accepted yet.
