# One

One — "One Goal. One Month." — is Shelley's app for picking one goal each month and showing up for it daily with a photo and a note. This is piece 1 of the real-world build: member accounts and sign-in (email + password, powered by Supabase). To run it, set the two Supabase environment variables from `.env.example` (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`) in Vercel under Project Settings > Environment Variables; without them the page still loads and simply shows a "not connected yet" note.
