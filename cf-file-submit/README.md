# CF File Submit

A lightweight Manifest V3 Chrome extension for submitting a local solution file to Codeforces problem pages in one click.

## Install

1. Unzip `cf-file-submit.zip` to a permanent folder on your computer.
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `cf-file-submit` folder.
5. Pin **CF File Submit** to the Chrome toolbar so the popup is easy to reach for setup and permission re-grants.

> Keep the unzipped `cf-file-submit` folder where it is — Chrome loads the extension directly from that folder.

## Usage

1. **One-time setup:** Click the extension icon in the toolbar, choose **Select solution file…**, and pick your solution file (for example, `sol.cpp`).
   - Optionally choose a language override, or leave it on **Auto (from file extension)**.
2. **Make sure you are logged in to Codeforces** in the same Chrome profile.
3. **Open a Codeforces problem page** (problemset, contest, gym, or group contest). A clean **⬆ Submit file** bar appears right below the Examples section.
4. **Click ⬆ Submit file.** The extension reads your file fresh from disk, navigates to the Codeforces submit page, fills in the problem, language, and source code, and submits the real form automatically.
5. After editing and saving your file, just click **⬆ Submit file** again — no popup and no re-selecting required.

> Start by testing on a practice/problemset problem while logged in to verify your setup.

## Notes

- **Chrome restarts & permissions:** Chrome may revoke read access to the saved file handle after a restart. If that happens, clicking **⬆ Submit file** opens the popup so you can click **Allow access** once and continue.
- **No typed file paths:** Chrome extensions cannot read arbitrary file paths from disk. The File System Access API + IndexedDB handle is the supported alternative.
- **No password or cookie handling:** The extension fills and submits Codeforces' normal HTML submit form so CSRF tokens (`ftaa`/`bfaa`) stay intact.
