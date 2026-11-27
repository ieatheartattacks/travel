# Travel Hub setup

Travel Hub is a mobile web app (save it to your home screen) for building trip itineraries and sharing them by email invite. It uses Firebase for Google sign-in and data, and GitHub Pages for hosting. All of this stays on the free plans at this scale, and no credit card is needed.

## 1. Create a new Firebase project
1. Go to console.firebase.google.com and choose **Add project**. Name it something like `travel-hub`.
2. You can turn Google Analytics off.

## 2. Turn on sign-in and the database
1. **Build > Authentication > Get started > Sign-in method > Google > Enable.** Pick a support email and save.
2. **Build > Firestore Database > Create database.** Choose a location near you (for example `nam5` or `us-east1`) and start in **production mode**.
3. In Firestore, open the **Rules** tab. Replace everything with the contents of `firestore.rules` from this folder and click **Publish**.

## 3. Connect the app
1. In **Project settings (gear icon) > General > Your apps**, click the web icon `</>` and register an app called `travel-hub`. Skip Firebase Hosting.
2. Copy the `firebaseConfig` values it shows you into `firebase-config.js`, replacing the `YOUR_...` placeholders.

## 4. Allow your website to sign in
In **Authentication > Settings > Authorized domains**, click **Add domain** and add `YOURNAME.github.io` (just the host, no path).

## 5. Host it on GitHub Pages
1. Create a new GitHub repository (for example `travel-hub`) and upload every file in this folder to the top level of it.
2. In the repo, go to **Settings > Pages**, set the source to your main branch and the root folder, and save.
3. After a minute the site is live at `https://YOURNAME.github.io/travel-hub/`.

## 6. Put it on your phone
Open the site in Safari (iPhone) or Chrome (Android), then **Share > Add to Home Screen**. Open the app once while you have signal and open the trip you will need, so it is saved for offline use.

## Themes
Tap **Theme** at the top of any screen to pick one of six color themes: Back to nature, Tropical beach, Sunset shore, Misty lake, Mountain heather or City at night (the last two of those are dark). Each person picks their own, it only changes their view, and it follows their Google account to other devices. This is why `firestore.rules` includes a small `users` section, so make sure you publish the full file.

## How sharing works
- Only the owner can invite. Open a trip, go to **Overview > Who has access**, type the person's Google email, choose **Can edit** or **View only**, and tap **Add person**.
- The app does not send an email by itself. Tap **Copy invite message** and send it to them in a text or email. They open the link, sign in with Google using that same email, and the trip appears.
- Removing a person or changing their role takes effect right away.
- Invitees see the owner's email and, in the underlying data, the emails of the other people on the trip. Don't invite someone whose email you wouldn't want the others to see.

## Checks to run once it is live
Use a second Google account (or ask a friend) for the first three.
1. Invite the second account as **View only**. It should see the trip and have no add or edit buttons.
2. Change that account to **Can edit**. It should be able to add a booking, and it should not see the "Who has access" panel.
3. Open the trip link from a third Google account that was never invited. It should say the trip can't be opened.
4. Remove the second account. The trip should disappear for it.
5. Pick a theme on one account and sign in on another. Each account should keep its own theme.
6. On your phone, open a trip, then switch on airplane mode and reopen the app. The trip should open, you should be able to add a packing item, and it should sync when you turn airplane mode off.

## Known limits
- iPhones can clear a home-screen web app's saved data after a few weeks without use. Open a trip while online before you travel.
- Sign-in uses a popup, with a redirect as a fallback. If sign-in misbehaves in the home screen version on iPhone, tell me and I'll adjust it.
- The Google email you invite must be the one the person signs in with. Typing a different address for the same person will not match.
