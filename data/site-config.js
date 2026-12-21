// Cameron's zone settings, saved Dec 17, 2026, 4:04 PM.
// Put this file in the website's "data" folder (replacing the old one), then upload the site.
// The password is stored only as a salted PBKDF2 hash.
//
// BACKEND: paste the Supabase project's URL and its PUBLISHABLE key (or legacy "anon" key) below.
// Both are safe to publish. Never put the "secret" / "service_role" key here.
// While they are empty the site runs without a server, as before. Once they are filled in, the
// login is a real email + password, Publish saves to the server, and the password hash below is
// no longer used. Setup steps: README.md, "Backend".
window.AZT_CONFIG = {
  "backend": {
    "url": "https://eeuvngrzqgtawmufluck.supabase.co",
    "key": "sb_publishable_szUPZ8okVOTFd5d6COd2Vg_8Pku-HVn"
  },
  "owner": "Cameron",
  "salt": "4a6ff1627645fdf4a814bf5b4877b5dd",
  "iterations": 200000,
  "passwordHash": "137feffee38a0506c52b8a1b385b39527ab20914764f3a999752323cf22014c0"
};
