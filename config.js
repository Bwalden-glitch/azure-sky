/* Azure Sky settings. No secrets live here.
   DROPBOX_APP_KEY: paste the Dropbox app's "App key" once the app exists.
   (An app key is public by design and the sign-in uses PKCE, so no app
   secret is ever needed or stored.) Leave '' to keep Dropbox switched off.
   DROPBOX_FOLDER: the folder Logic bounces into (~/Dropbox/Logic Bounces on the iMac). */
window.AZ_CONFIG = {
  DROPBOX_APP_KEY: '',
  DROPBOX_FOLDER: '/Logic Bounces',
  ARTIST: 'Azure Sky'
};
