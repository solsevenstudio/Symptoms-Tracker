# Daily Log

A private daily log. One entry a day, saved on the device first, then kept the same on every
device you sign in on.

The original page (`index.html`) is left exactly as it was. The new, syncing version lives in
`next/` and runs beside it at its own address, with its own storage, until it has been checked
against the original.

## Time tracker shell (`time/`)

A signed-in shell for a separate, private tool. The shell holds no data and no names: after
sign-in it fetches the tool and its data from the private database and runs it in a frame.

## Home page (`home/`)

A read-only page that shows a few numbers from each app. It never writes, and holds no data
or names of its own: everything is fetched from the databases after sign-in.

## Turning on sync, once

1. In Supabase, create a project for your personal apps (not the Race HQ one). Region: London.
2. SQL Editor: paste all of `supabase/schema.sql`, run it. The same file serves Follow The Bear and the time tracker.
3. Authentication, Users, Add user: your email and a password, with Auto Confirm User ticked.
4. Authentication, Sign In / Providers: turn off "Allow new users to sign up".
5. Authentication, URL Configuration: add this app's address to Redirect URLs.
6. Project Settings, API: copy the Project URL and the publishable key into `next/config.js`.

Then open the app, Data, Sync across devices, and sign in. Do the phone that holds your log first.
With `next/config.js` empty the new version works on one device only.

## Putting it on a home screen or Dock

- iPhone: open in Safari, Share, Add to Home Screen.
- Mac: open in Safari, File, Add to Dock. In Chrome, the install icon in the address bar.

## How sync settles a clash

Each day is one record. If the same day is changed on two devices, the later change wins.
Deleting marks the record as deleted but keeps its contents in the database, so it can be recovered.
