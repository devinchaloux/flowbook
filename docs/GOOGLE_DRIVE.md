# Google Drive

People can open a workbook from Google Drive and save one there, and Flowbook then saves to it as they work, in any modern browser. It needs no server: the browser talks to Google directly, and workbooks never pass through anything of ours.

## One-time setup

Flowbook has to be registered with Google once. Until both values below are filled in, the app shows nothing about Google Drive.

1. [Create a Google Cloud project](https://console.cloud.google.com/projectcreate).
2. Turn on the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and the [Google Picker API](https://console.cloud.google.com/apis/library/picker.googleapis.com) in it.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), choose **Get started** and an **External** audience. Then, under **Audience**, choose **Publish app**. While it's in testing, only people listed there can sign in.
4. Under **Clients**, create a **Web application** client with the authorized JavaScript origin `https://devinchaloux.github.io`. It needs no redirect address, and Flowbook never uses the client secret.
5. In [Credentials](https://console.cloud.google.com/apis/credentials), create an **API key**. Restrict it to the Google Picker API, and to the websites `https://devinchaloux.github.io/*` and `https://docs.google.com/*` (the picker runs on the second).
6. Put the client ID and the API key in `src/files/driveConfig.ts`.

Both values are public by design: any page that uses Google sign-in shows them, and the restrictions stop them working elsewhere. The client secret is different. Never commit it.

A Google Workspace administrator can block apps like this one. If sign-in says so, they can allow it by its client ID in the Admin console, under **Security → Access and data control → API controls**.

## How it behaves

- **Access.** Flowbook asks only for `drive.file`: files it made, or that someone picked in Google's window. It can't see the rest of a Drive.
- **Signing in again.** Google's sign-in lasts about an hour, and a new one needs a click. Autosave then stops, the top bar shows **Reconnect to Drive**, and changes are kept in the browser until it's clicked.
- **Two people, one file.** Before each save, Flowbook checks that the file still holds what it last read or wrote, as it does for files on a computer. Drive can't check and save in a single step, so two saves within the same second can still cross. Drive's version history has the earlier one.
- **Folders.** If Google won't let Flowbook add a file to the chosen folder, it saves in My Drive and says so.

## Check by hand

The automated tests use a stand-in for Google, so check these once with a real account after the setup:

- [ ] Save a new workbook to My Drive, to a folder, and to a folder in a shared drive.
- [ ] Open it from Drive, including one a teammate saved, and one uploaded by hand.
- [ ] Leave it open for over an hour, make a change, then reconnect.
- [ ] Have two people change the same workbook: the second to save is warned.
- [ ] Sign in with a Lift account, in case its administrator limits apps.
