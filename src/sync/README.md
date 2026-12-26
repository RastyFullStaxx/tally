# Signing in and syncing

Prepared, and switched off. The app imports nothing from this folder, so nothing is sent anywhere. Why it's built this way
is in [ADR 0008](../../docs/adr/0008-sign-in-and-sync.md).

- `engine.ts`: one sync, whoever stores the copy.
- `crypto.ts`: seals the notebook on the phone, and the recovery code that opens it on another.
- `supabase.ts`: signing in and storing the copy with Supabase.

## Switching it on

Steps 1 to 4 are done in Supabase's dashboard and need no code.

1. **Make a project** at supabase.com, in the Southeast Asia (Singapore) region. The free plan is enough. Save the
   database password in a password manager: the app never needs it.
2. **Make the table.** Open the SQL Editor, paste all of `supabase/migrations/0001_vaults.sql`, and run it once.
   `npm run check:vault` tries its rules on this computer first, as another account and signed out.
3. **Send codes, not links.** In the [email templates](https://supabase.com/dashboard/project/_/auth/templates), put
   `{{ .Token }}` in both "Magic link or OTP" and "Confirm sign up", and take the link out. Set the code to expire after
   600 seconds, under Authentication, Sign In / Providers, Email. Leave anonymous sign-ins off.
4. **Set up sending.** Until you connect a mail service with your own domain, under
   [SMTP](https://supabase.com/dashboard/project/_/auth/smtp), codes only reach the members of your Supabase team, two
   an hour. That's enough to try it yourself.
5. **Give the app the address.** In Vercel's project settings, and in `.env.local` for this computer:

   | Variable            | Value                                                |
   | ------------------- | ---------------------------------------------------- |
   | `VITE_SUPABASE_URL` | The project's address, `https://....supabase.co`     |
   | `VITE_SUPABASE_KEY` | The publishable key, starting with `sb_publishable_` |

   Both are public once the app is built, and that's fine: the rules in the SQL protect the rows. **Never put a key that
   starts with `sb_secret_` here**, in the repository or in Vercel.

6. **Try it on the iPhone** (below) before anyone relies on it.
7. **Build the screens**: the email, the code, the recovery code, and Account with "Sync now", "Sign out" and "Delete the
   copy". The rules they must keep are in the ADR. Then remove the "switched off" test in `tests/sync.test.ts`.

The site has a Content-Security-Policy in `vercel.json`: add the project's address to its `connect-src`.

## Using it from the app

```ts
const project = { url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_KEY }

// Signing in: two steps, so the app can be closed in between. Keep the email in localStorage until the code is in.
const auth = supabaseAuth(fetch, project)
await auth.requestCode(email)
const session = await auth.verifyCode(email, code)

// Setting up, once per account: an account without a copy gets a key and a code to show. One with a copy asks for its code.
const slots = await supabaseVault(fetch, project, session).slots()
const made = slots ? null : await newKey() // show made.code, and go on once it's written down
const key = made ? made.key : await unwrap(slots!.recovery, typedCode)

// Every sync. Pass the slots only while setting up.
const outcome = await syncOnce({
  local: currentData,
  save: (data) => change(() => data),
  remote: supabaseVault(fetch, project, session).remote(made ? { recovery: made.slot } : undefined),
  seal: (data) => seal(key, data),
  open: (body) => open(key, body),
})
```

- **Keep the key and the session.** Put the key in IndexedDB as it is: it can be used there but not read out. Save the
  session as soon as it arrives.
- **When a sync rejects with "signed-out"**, the token has probably run out: call `refresh` once, save the new session,
  and sync again. Only when `refresh` says "signed-out" too is it time to ask for the email. Do the refresh inside
  `navigator.locks.request(...)`, and read the saved session again once inside: another tab may have just done it.
- **When to sync:** when the app opens, when it comes back to the screen, when the phone is online again, and a few seconds
  after a change. One at a time.
- **Two phones set up at the same moment:** one gets "unreadable", because the other's key won. Read `slots()` again and
  ask for that code.
- **When the notebook gains a field or a category**, phones on an older build stop syncing until they're updated, and say
  so. When the sealing itself changes, raise `FORMAT` in `crypto.ts`.

## The iPhone test

With the app added to the Home Screen, on the oldest and the newest iOS you support:

1. Ask for a code, switch to Mail, come back, and type it. The app must still be on the code step.
2. Set up sync, add an entry, close the app, open it again. It must still be signed in, and sync without asking for anything.
3. Sign in on a second phone with the recovery code. Both must show the same entries.
4. Add an entry on each with Airplane Mode on, turn it off, and sync both. Both entries must be on both phones.
5. Delete the icon, install again, sign in, and type the code. Everything must come back.
6. Pause the project in the dashboard and sync. Note what the app says.

Write the iOS versions and the results into the ADR.
